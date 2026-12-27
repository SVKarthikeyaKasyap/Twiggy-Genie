# Twiggy Genie — Technical Architecture

## A. System Architecture

```mermaid
flowchart LR
    User[Web User] --> FE[React + Vite Frontend]
    FE -->|Google Sign-In ID Token / Eval Bearer| API[Express Commerce API]
    FE -->|POST /api/genie/chat/stream SSE| Agent[Genie AI Agent]
    Agent -->|@google/genai Interactions API| Gemini[Google Gemini API]
    Agent -->|Official MCP Streamable HTTP Client| MCP[/mcp Remote MCP Server]
    Ext[External MCP Clients: Claude / Inspector] -->|Authorization: Bearer Token| MCP
    MCP --> Services[Commerce Services & GuardrailService]
    API --> Services
    Services --> Sim[Persisted Order Lifecycle Simulator]
    Services --> DB[(Cloud SQL PostgreSQL + Drizzle ORM)]
    Sim --> DB
```

Both ordering paths—**Genie AI chat** and **external MCP assistants**—converge on the exact same `/mcp` Streamable HTTP endpoint and deterministic Commerce service layer.

---

## B. Database Data Model (17 Normalized Tables)

```mermaid
erDiagram
    users ||--|| user_profiles : has
    users ||--o{ addresses : saves
    users ||--o{ api_tokens : owns
    users ||--o{ user_allergens : excludes
    allergens ||--o{ user_allergens : references
    allergens ||--o{ dish_allergens : tags
    restaurants ||--o{ dishes : serves
    dishes ||--o{ dish_allergens : contains
    users ||--|| carts : has
    carts ||--o{ cart_items : holds
    dishes ||--o{ cart_items : references
    users ||--o{ orders : places
    orders ||--o{ order_items : snapshots
    orders ||--o{ order_events : logs
    carts ||--o{ order_confirmations : freezes
    users ||--o{ conversations : starts
    conversations ||--o{ conversation_messages : contains
```

Monetary amounts are stored as **integer paise** (`price_paise`, `subtotal_paise`, `delivery_fee_paise`, `tax_paise`, `total_paise`) and rendered in Indian Rupees (`₹`).

---

## C. Authentication Flow

1. **Browser Users (Primary)**: Google Sign-In via Firebase Authentication popup -> short-lived ID token sent via `Authorization: Bearer <idToken>` -> server verifies cryptographically via `firebase-admin` -> atomic upsert into `users`, `user_profiles`, and `carts`.
2. **Evaluation & External MCP Clients**: `POST /api/eval/token` creates a brand-new isolated database user, persists diet/allergen/city/budget preferences, issues an opaque `tg_...` token, saves **only its SHA-256 hash** in `api_tokens`, and returns `{ "token": "tg_..." }` once.

User identity is NEVER accepted from LLM arguments or request bodies.

---

## D. MCP Architecture (`/mcp`)

- Uses `@modelcontextprotocol/sdk` `McpServer` + `StreamableHTTPServerTransport` in stateless JSON-response mode.
- Every HTTP request authenticates its `Bearer` token independently and instantiates an isolated `McpServer` bound to that `AuthenticatedUserContext`.
- Exposes exactly eight tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

---

## E. Genie AI Agent Architecture

1. Connects to `/mcp` using `Client` + `StreamableHTTPClientTransport` and the caller's Bearer token.
2. Discovers tool schemas dynamically via `listTools()` and maps them to Gemini `function` declarations.
3. Calls Gemini via `@google/genai` `ai.interactions.create()`.
4. Wraps catalog responses inside explicit untrusted-data boundaries before returning results to Gemini.
5. Enforces a server-controlled state machine (`IDLE -> DISCOVERING -> CART_READY -> PREVIEW_SHOWN / HIGH_VALUE_CONFIRM -> ORDERED`) preventing `place_order` from executing in the same turn as `preview_order` or without an explicit affirmative user message.
6. Streams SSE events (`tool_call_started`, `tool_call_completed`, `cart_updated`, `order_preview_created`, `order_placed`, `message_delta`, `message_completed`).

---

## F. Security Architecture

- **GuardrailService**: Enforced on search, menu display, cart add/update, preview, and inside the order placement transaction.
- **Diet Enforcement**: `veg` blocks `egg` and `nonveg`; `eggetarian` blocks `nonveg`; `jain` requires both `jain_friendly = true` and `jain_verified = true` on `veg` dishes.
- **Allergen Normalization**: Maps plurals/synonyms (`peanuts` -> `peanut`, `milk` -> `dairy`, `prawns` -> `shellfish`) and blocks unverified allergen rows whenever the user has allergen exclusions.
- **Prompt Injection Defense**: Restaurant/dish descriptions are tagged untrusted inside tool responses and system instructions; delivery address and user identity live solely in PostgreSQL.
- **Confirmation-ID Security**: Cryptographically random `cfm_...` IDs stored with user ID, cart ID, SHA-256 cart snapshot hash, total paise, 5-minute TTL, and atomic compare-and-swap status (`PENDING -> USED`). Replays, altered carts, expired tokens, and cross-user IDs are rejected transactionally.

---

## G. Order Lifecycle State Machine

```text
PLACED ──▶ ACCEPTED ──▶ PREPARING ──▶ OUT_FOR_DELIVERY ──▶ DELIVERED
  │           │
  └─────┬─────┘
        ▼
    CANCELLED
```

- Cancellation is strictly allowed **only** in `PLACED` and `ACCEPTED`.
- Transitions use persisted `next_transition_at` timestamps and append immutable rows to `order_events`, remaining reliable across Cloud Run restarts.

---

## H. Technical Trade-Offs

- **Drizzle ORM + PostgreSQL (Cloud SQL)** over Prisma/MongoDB: Native AI Studio Cloud SQL integration uses structured `SQL_*` parameters and Unix sockets; Drizzle gives zero-runtime-overhead typed SQL transactions and explicit foreign keys.
- **Stateless Per-Request MCP Server**: Eliminates in-memory session state leakage across concurrent users and scales horizontally on Cloud Run.
- **Persisted-Timestamp Order Simulator**: Avoids unreliable `setInterval` workers on scale-to-zero containers.
- **Single-Deployment Monolith**: Serves Vite frontend, `/api/*`, and `/mcp` from one Express process, avoiding Redis/Kubernetes complexity while keeping modules cleanly separated.
