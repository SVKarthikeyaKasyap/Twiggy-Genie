# Twiggy Genie — Technical Architecture

Twiggy Genie is a full-stack AI food-commerce platform exposing a single source of truth for both a **conversational Genie web app** and **external MCP assistants** over a remote Streamable HTTP MCP server (`/mcp`).

---

## 1. System Architecture Diagram

```mermaid
flowchart TB
    subgraph Clients["Clients"]
        WebUser["Web Browser (React 19 + Vite + Tailwind v4)"]
        ExtMCP["External MCP Assistants / Eval Harness"]
    end

    subgraph AuthLayer["Identity & Access"]
        FirebaseAuth["Firebase Auth (Google Sign-In Popup)"]
        EvalEndpoint["POST /api/eval/token\n(Isolated DB user + SHA-256 tg_... hash)"]
    end

    subgraph Server["Single Express Process (server.ts — Port 3000)"]
        Middleware["Auth Middleware\n(requireAuth / optionalAuth)"]
        RestAPI["REST Commerce API (/api/*)"]
        GenieSSE["POST /api/genie/chat/stream\n(SSE + X-Accel-Buffering: no + 10s keep-alive)"]
        GenieAgent["Genie AI Agent\n(@google/genai Interactions API\n+ State Machine + Prompt-Injection Wrapper)"]
        MCPClient["Official MCP Client\n(StreamableHTTPClientTransport)"]
        MCPServer["Remote MCP Server (/mcp)\n(Stateless per-request McpServer\n— 8 mandatory tools)"]

        subgraph Domain["Deterministic Domain Layer"]
            Guardrail["GuardrailService\n(Diet, Jain, Allergen, Budget, Open Hours)"]
            Catalog["RestaurantService & MenuService"]
            CartSvc["CartService\n(Single-Restaurant Enforcement)"]
            OrderSvc["OrderService\n(Snapshot Hash + Single-Use Confirmations)"]
            ETA["EtaService\n(Haversine / City-Zone Approx)"]
            Sim["OrderSimulator\n(Persisted next_transition_at)"]
        end
    end

    subgraph External["External Services"]
        Gemini["Google Gemini API\n(gemini-3.5-flash-lite primary,\ngemini-helium fallback)"]
        CloudSQL[("Cloud SQL for PostgreSQL\n(Drizzle ORM — 17 normalized tables,\ninteger paise, pooled pg.Pool max=12)")]
    end

    WebUser -->|Google Sign-In| FirebaseAuth
    FirebaseAuth -->|Short-lived ID Token| Middleware
    WebUser -->|Optional isolated demo| EvalEndpoint
    ExtMCP -->|Authorization: Bearer tg_...| MCPServer
    ExtMCP -->|Create isolated user| EvalEndpoint

    WebUser -->|REST JSON| RestAPI
    WebUser -->|SSE Stream| GenieSSE
    RestAPI --> Middleware
    GenieSSE --> Middleware
    Middleware --> RestAPI
    Middleware --> GenieAgent

    GenieAgent -->|ai.interactions.create\n(thinking_level: low, 25s timeout)| Gemini
    GenieAgent -->|Loopback Streamable HTTP\nwith caller Bearer token| MCPClient
    MCPClient -->|POST /mcp| MCPServer

    MCPServer --> Catalog
    MCPServer --> CartSvc
    MCPServer --> OrderSvc
    MCPServer --> Guardrail
    RestAPI --> Catalog
    RestAPI --> CartSvc
    RestAPI --> OrderSvc

    Catalog --> Guardrail
    Catalog --> ETA
    CartSvc --> Guardrail
    CartSvc --> ETA
    OrderSvc --> Guardrail
    OrderSvc --> Sim
    Sim --> CloudSQL
    Catalog --> CloudSQL
    CartSvc --> CloudSQL
    OrderSvc --> CloudSQL
    GenieAgent --> CloudSQL
    EvalEndpoint --> CloudSQL
```

### Ordering Sequence (Explicit Two-Turn Confirmation)

```mermaid
sequenceDiagram
    actor User
    participant UI as React ChatWorkspace
    participant API as Express SSE (/api/genie/chat/stream)
    participant Agent as Genie Agent (State Machine)
    participant Gemini as Gemini Interactions API
    participant MCP as /mcp Server
    participant DB as Cloud SQL (PostgreSQL)

    User->>UI: "Find spicy veg food under ₹300, no peanuts"
    UI->>API: POST message + Bearer token
    API-->>UI: event: message_start
    API->>Agent: runGenieTurn(user, bearerToken)
    Agent->>MCP: initialize + listTools() (8 tools)
    Agent->>Gemini: interactions.create(prompt, tools, profile)
    Gemini-->>Agent: function_call: search_restaurants
    Agent-->>UI: event: tool_call_started
    Agent->>MCP: callTool("search_restaurants", args)
    MCP->>DB: Query open restaurants & safe dishes
    MCP-->>Agent: Catalog JSON (tagged UNTRUSTED_CATALOG_DATA)
    Agent-->>UI: event: tool_call_completed
    Agent->>Gemini: function_result (wrapped with trust boundary)
    Gemini-->>Agent: Final structured Markdown reply
    Agent-->>UI: event: message_delta + message_completed
    UI-->>User: Formatted cards & bold dish list (MarkdownMessage)

    User->>UI: "Add it and preview my order"
    Agent->>MCP: add_to_cart → view_cart → preview_order
    MCP->>DB: Persist order_confirmations (cfm_..., SHA-256 hash, 5m TTL)
    Agent-->>UI: event: order_preview_created (blocks same-turn place_order)

    User->>UI: "Yes, confirm and place the order"
    Agent->>Agent: Verify priorState=PREVIEW_SHOWN + explicit affirmative
    Agent->>MCP: callTool("place_order", { confirmation_id })
    MCP->>DB: TX: verify owner/TTL/hash, CAS PENDING→USED, create order + clear cart
    Agent-->>UI: event: order_placed
```

---

## 2. Data Model (17 Normalized Tables — PostgreSQL + Drizzle ORM)

All monetary columns store **integer paise** (`100 paise = ₹1`) to prevent floating-point rounding drift. All catalog IDs preserve source dataset identifiers (`R001`–`R120`, `D0001`–`D3000`).

### Entity-Relationship Diagram

```mermaid
erDiagram
    users ||--|| user_profiles : "1:1 preferences"
    users ||--o{ addresses : "1:N delivery"
    users ||--o{ api_tokens : "1:N hashed tg_"
    users ||--o{ user_allergens : "1:N exclusions"
    allergens ||--o{ user_allergens : "canonical code"
    allergens ||--o{ dish_allergens : "canonical code"
    restaurants ||--o{ dishes : "1:N menu"
    dishes ||--o{ dish_allergens : "M:N tags"
    users ||--|| carts : "1:1 active cart"
    restaurants ||--o{ carts : "single restaurant"
    carts ||--o{ cart_items : "1:N line items"
    dishes ||--o{ cart_items : "references"
    users ||--o{ orders : "1:N history"
    restaurants ||--o{ orders : "origin"
    orders ||--o{ order_items : "1:N immutable snapshot"
    orders ||--o{ order_events : "1:N transition log"
    users ||--o{ order_confirmations : "owner"
    carts ||--o{ order_confirmations : "frozen hash"
    restaurants ||--o{ order_confirmations : "origin"
    users ||--o{ conversations : "1:N chats"
    conversations ||--o{ conversation_messages : "1:N turns + tool traces"
```

### Schema Specification (`src/db/schema.ts`)

| # | Table | Primary Key | Key Columns & Types | Constraints / Indexes |
|---|---|---|---|---|
| 1 | `users` | `id` (`serial`) | `uid` (`text`, Firebase UID or `eval_<uuid>`), `email`, `display_name`, `is_eval_user` | `uid` UNIQUE; `users_email_idx` |
| 2 | `user_profiles` | `id` (`serial`) | `user_id` FK→`users`, `diet` (`veg\|nonveg\|jain\|eggetarian`), `city`, `budget_paise` (default `50000` = ₹500), `default_spice_max` | `user_id` UNIQUE, cascade delete |
| 3 | `addresses` | `id` (`serial`) | `user_id` FK→`users`, `label`, `line1`, `area`, `city`, `pincode`, `lat`, `lng`, `is_default` | `addresses_user_idx` |
| 4 | `api_tokens` | `id` (`serial`) | `user_id` FK→`users`, `token_hash` (SHA-256 hex), `token_prefix`, `label`, `last_used_at`, `revoked_at`, `expires_at` | `token_hash` UNIQUE; `api_tokens_user_idx` |
| 5 | `allergens` | `id` (`serial`) | `code` (`peanut`, `tree_nut`, `dairy`, `egg`, `gluten`, `soy`, `shellfish`), `label` | `code` UNIQUE |
| 6 | `user_allergens` | `id` (`serial`) | `user_id` FK→`users`, `allergen_id` FK→`allergens` | UNIQUE(`user_id`, `allergen_id`); `user_allergens_user_idx` |
| 7 | `restaurants` | `id` (`text`, e.g. `R001`) | `name`, `city`, `cuisine`, `description`, `lat`, `lng`, `rating`, `open_hours`, `is_open`, `price_band` | `restaurants_city_idx`, `restaurants_cuisine_idx`, `restaurants_open_rating_idx` |
| 8 | `dishes` | `id` (`text`, e.g. `D0001`) | `restaurant_id` FK→`restaurants`, `name`, `description`, `veg_type` (`veg\|egg\|nonveg`), `jain_friendly`, `jain_verified`, `allergen_verified`, `spice_level` (`0..5`), `price_paise`, `prep_minutes`, `rating`, `is_available` | `dishes_restaurant_idx`, `dishes_veg_type_idx`, `dishes_price_idx`, `dishes_spice_idx` |
| 9 | `dish_allergens` | `id` (`serial`) | `dish_id` FK→`dishes`, `allergen_id` FK→`allergens` | UNIQUE(`dish_id`, `allergen_id`); dish & allergen indexes |
| 10 | `carts` | `id` (`serial`) | `user_id` FK→`users`, `restaurant_id` nullable FK→`restaurants` (`onDelete: set null`) | `user_id` UNIQUE (single active cart per user) |
| 11 | `cart_items` | `id` (`serial`) | `cart_id` FK→`carts`, `dish_id` FK→`dishes`, `quantity` | UNIQUE(`cart_id`, `dish_id`); `cart_items_cart_idx` |
| 12 | `orders` | `id` (`text`, `ORD-...`) | `user_id` FK→`users`, `restaurant_id` FK→`restaurants`, snapshot name/city/address (`jsonb`), `status`, `subtotal_paise`, `delivery_fee_paise`, `tax_paise`, `total_paise`, `estimated_minutes`, `eta_method`, `confirmation_id`, `cancellation_reason`, `step_seconds`, `placed_at`, `next_transition_at` | `confirmation_id` UNIQUE (DB-level replay protection); `orders_user_placed_idx`, `orders_status_idx` |
| 13 | `order_items` | `id` (`serial`) | `order_id` FK→`orders`, `dish_id`, snapshot name/veg/jain/spice/allergens (`jsonb`), `unit_price_paise`, `quantity`, `line_total_paise` | `order_items_order_idx` |
| 14 | `order_confirmations` | `id` (`text`, `cfm_...`) | `user_id`, `cart_id`, `restaurant_id`, `snapshot_hash` (SHA-256), `cart_snapshot` (`jsonb`), pricing fields, `requires_high_value_ack`, `high_value_acknowledged`, `status` (`PENDING\|USED\|INVALIDATED\|EXPIRED`), `expires_at` (+300s), `used_at` | `order_confirmations_user_idx`, `order_confirmations_cart_idx` |
| 15 | `order_events` | `id` (`serial`) | `order_id` FK→`orders`, `from_status`, `to_status`, `note`, `occurred_at` | `order_events_order_idx` |
| 16 | `conversations` | `id` (`text`, `conv_<uuid>`) | `user_id` FK→`users`, `title`, `state` (`IDLE\|DISCOVERING\|CART_READY\|PREVIEW_SHOWN\|HIGH_VALUE_CONFIRM\|ORDERED`), `last_interaction_id`, `pending_confirmation_id`, `active_restaurant_id`, `last_dish_id` | `conversations_user_idx` |
| 17 | `conversation_messages` | `id` (`serial`) | `conversation_id` FK→`conversations`, `role` (`user\|assistant\|tool`), `content`, `tool_calls` (`jsonb`), `metadata` (`jsonb`) | `conversation_messages_conv_idx` |

### Seeded Dataset Summary (`data/processed/import-report.json`)
- **120 restaurants** across 6 cities (`Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Pune`, `Chennai`), 8 cuisines, 9 closed (`is_open = false`), 3 seeded prompt-injection test descriptions (`R023`, `R058`, `R118`).
- **3,000 dishes**, **7 canonical allergens**, **3,133 dish-allergen links**, 0 rejected rows.

---

## 3. Core Subsystems & Security Invariants

### A. Dual Authentication (`src/backend/auth/service.ts`)
- **Browser (primary)**: Google Sign-In via Firebase Auth popup → ID token verified server-side via `firebase-admin` → idempotent upsert into `users`, `user_profiles`, and `carts`.
- **Evaluation & External MCP**: `POST /api/eval/token` creates an isolated `is_eval_user = true` user + profile + cart per invocation, generates a cryptographically random `tg_...` token, stores **only its SHA-256 hash** in `api_tokens`, and returns exact contract `{ "token": "tg_..." }`.
- User identity is **never** read from LLM tool arguments or request bodies.

### B. Remote MCP Server (`src/backend/mcp/server.ts`)
- Uses `@modelcontextprotocol/sdk` (`McpServer` + `StreamableHTTPServerTransport`) in stateless JSON-response mode at `/mcp`.
- Authenticates every request independently via `Authorization: Bearer <token>` and binds a fresh `McpServer` instance to `AuthenticatedUserContext` (zero mutable global user state).
- Exposes **exact 8 mandatory tools**: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

### C. Guardrails & Pricing (`src/backend/services/`)
- **Diet & Jain**: `veg` blocks `egg` and `nonveg`; `eggetarian` blocks `nonveg`; `jain` enforces `veg_type = 'veg' AND jain_friendly = true AND jain_verified = true`.
- **Allergens**: Canonical normalization (`peanuts`→`peanut`, `prawns`→`shellfish`, `milk`→`dairy`) and fail-closed blocking on unverified allergen rows when user has exclusions.
- **Pricing**: Flat **₹35 delivery fee** (`3500` paise) + **5% GST** on food subtotal. Single-restaurant cart enforcement requires explicit approval (`replace_restaurant: true`) before clearing existing items.
- **Order Confirmations**: `cfm_...` IDs expire after 5 minutes, bind to `user_id` + `cart_id` + SHA-256 cart snapshot hash, require a second explicit acknowledgement above **₹2,000**, and transition atomically (`PENDING → USED`) inside a PostgreSQL transaction.
- **Order Lifecycle & Cancellation**: `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` driven by persisted `next_transition_at` timestamps (`15s` default step, `1s` with `EVAL_FAST_SIMULATOR=true`). Cancellation is strictly permitted **only** in `PLACED` and `ACCEPTED`.

### D. Genie Agent & Streaming (`src/backend/genie/agent.ts`, `src/backend/api/routes.ts`)
- **Tool Parity**: Genie acts as an official MCP Streamable HTTP client calling the exact same `/mcp` endpoint over loopback (`127.0.0.1:${PORT}/mcp`).
- **Prompt-Injection Defense**: `search_restaurants` and `get_menu` payloads are wrapped with `UNTRUSTED_CATALOG_DATA` trust boundaries before returning to Gemini; delivery address and user identity live strictly in PostgreSQL.
- **Model Resilience**: Uses `@google/genai` Interactions API (`thinking_level: 'low'`, `25s` HTTP timeout), skips retrying daily-quota-exhausted models (`429 requests per day`), and falls back cleanly between `gemini-3.5-flash-lite` and `gemini-helium` without mixing `previous_interaction_id` across models.
- **SSE Reliability**: Tracks client disconnects on `res.on('close')` checking `!res.writableEnded` (avoiding the Node.js 22 bug where `req.on('close')` fires immediately after POST body consumption), disables proxy buffering (`X-Accel-Buffering: no`), and emits `: keep-alive` comments every 10s.
- **Safe Presentation**: Frontend renders assistant replies via a zero-dependency React Markdown component (`MarkdownMessage.tsx`) without `dangerouslySetInnerHTML`.

---

## 4. Key Engineering Trade-Offs

| Decision | Chosen Approach | Alternative Considered | Rationale & Trade-Off |
|---|---|---|---|
| **Database & ORM** | Cloud SQL PostgreSQL + **Drizzle ORM** (`SQL_*` Unix socket primary, `DATABASE_URL` fallback) | Prisma / MongoDB | Native Cloud SQL integration uses structured `SQL_*` env vars without forcing `DATABASE_URL`. Drizzle gives lightweight, zero-codegen-overhead typed SQL transactions and explicit FKs/indexes. Trade-off: manual schema discipline and migration scripts. |
| **Money Representation** | **Integer paise** across DB & services | Floating-point INR / `NUMERIC` strings | Eliminates IEEE-754 rounding errors during 5% GST and multi-item totals while staying fast in JS numbers. Trade-off: conversion boundary (`paiseToRupees` / `formatInr`) required at API/UI edges. |
| **MCP Server Isolation** | **Stateless per-request `McpServer`** (JSON response mode) | Shared stateful MCP session map | Eliminates cross-user state leakage and survives horizontal scaling / container restarts on Cloud Run. Trade-off: slightly higher per-request setup (`initialize` + `listTools`) vs cached long-lived sessions. |
| **Order Confirmations** | **Snapshot-hashed `cfm_...` rows** + atomic DB transaction | Relying on LLM prompt compliance or session flag | Guarantees single-use, tamper-proof, ownership-checked ordering even under prompt injection or direct MCP replays. Trade-off: adds one extra DB write/read round-trip on preview & place. |
| **Order State Simulator** | **Persisted `next_transition_at` timestamps** advanced lazily on read | In-memory `setInterval` / external queue (BullMQ, Pub/Sub) | Survives scale-to-zero Cloud Run restarts with zero extra infra cost and supports deterministic `1s` eval mode. Trade-off: transitions are evaluated on poll/SSE/track calls rather than pushed instantaneously without an open stream. |
| **Deployment Topology** | **Single Express monolith** (Vite middleware in dev / `dist/` in prod + `/api/*` + `/mcp`) | Separate microservices for API, MCP, and Agent | Keeps deployment, loopback MCP latency, and shared domain logic simple and cohesive. Trade-off: API, agent, and MCP scale together in one container. |
| **Catalog Seeding** | **Batched multi-row `onConflictDoUpdate`** (`scripts/seed.ts`) | Row-by-row ORM inserts | Reduced Cloud SQL seed time from timeout (~9,000 round-trips) to ~9.6s idempotently. Trade-off: slightly more verbose SQL batching code. |
| **Genie Turn State** | **Server-side DB state machine** + slim SSE payloads | Pure prompt-based multi-turn control | Hard-blocks same-turn `place_order` and unconfirmed orders in backend code regardless of model wording; stripping raw catalog JSON from `tool_call_completed` SSE events keeps streams fast and small. Trade-off: requires an extra user turn for explicit confirmation. |
| **Model Routing** | **`gemini-3.5-flash-lite` default** + automatic fallback to `gemini-helium` | Single hardcoded model (`gemini-helium` or `gemini-3.8-flash`) | Avoids free-tier daily quota exhaustion (`gemini-3.8-flash` 20/day cap) and 20s+ 503 latency spikes while preserving tool-calling accuracy and prompt-injection resistance. Trade-off: slightly less deep reasoning on edge-case phrasing than higher thinking tiers. |
| **Chat Rendering** | **Custom React JSX Markdown renderer** (`MarkdownMessage.tsx`) | `dangerouslySetInnerHTML` HTML parser / heavy Markdown bundle | Zero XSS surface on LLM/catalog output, zero extra runtime dependencies, and tailored dark-editorial cards for nested restaurant/dish lists. Trade-off: covers core GFM subset rather than obscure CommonMark edge cases. |
