# Twiggy Genie

Full-stack AI food-ordering commerce platform built with **React**, **TypeScript**, **Express**, **Cloud SQL PostgreSQL + Drizzle ORM**, **Google Gemini (`@google/genai`)**, and a remote **Model Context Protocol (MCP)** server (`@modelcontextprotocol/sdk`).

Users can order food safely through:
1. **Genie** — Twiggy's built-in streaming AI assistant, acting as a true MCP client.
2. **External AI assistants** — Claude Desktop, ChatGPT, Gemini, or MCP Inspector connecting to `/mcp` using per-user Bearer tokens.

---

## Live Deployment

- **Application URL**: Configured by deployment host (`APP_BASE_URL`)
- **Commerce API**: `<APP_BASE_URL>/api`
- **Remote MCP Endpoint**: `<APP_BASE_URL>/mcp`
- **Health Endpoint**: `<APP_BASE_URL>/api/health`

*(Replace `<APP_BASE_URL>` with your verified public Cloud Run URL after publishing.)*

---

## Technology Stack

| Layer | Technology | Why |
|---|---|---|
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Framer Motion | Responsive dark-editorial UI with live cart and streaming SSE tool traces |
| Backend | Node.js 22+, Express, TypeScript (`tsx`), Zod | Modular REST Commerce API, strict validation, and Streamable HTTP MCP transport |
| Database | Cloud SQL for PostgreSQL + Drizzle ORM | Relational integrity, foreign keys, indexes, and transactional order placement |
| Auth | Firebase Google Sign-In + Opaque SHA-256 hashed Bearer tokens (`tg_...`) | Seamless browser SSO alongside isolated `POST /api/eval/token` evaluation tokens |
| MCP | `@modelcontextprotocol/sdk` (Streamable HTTP) | Standards-compliant remote `/mcp` endpoint with per-request user isolation |
| AI Agent | `@google/genai` (Interactions API, `gemini-helium`) | Server-side Gemini function calling discovering and invoking actual `/mcp` tools |
| Testing & Eval | Vitest + `evaluations/run-evals.ts` | Automated guardrail/security tests and real end-to-end intent evaluation |

---

## Local Setup

```bash
# 1. Install dependencies (Node.js >= 22)
npm install

# 2. Configure environment variables (copy placeholders and fill in secrets locally)
cp .env.example .env

# 3. Push Drizzle PostgreSQL schema
npx drizzle-kit push --config=src/db/drizzle.config.ts --force

# 4. Seed the supplied dataset (120 restaurants, 3,000 dishes)
npm run seed

# 5. Start full-stack server (API + /mcp + Vite frontend on port 3000)
npm run dev
```

### Other Commands

- `npm run build` — Build production frontend bundle (`dist/`)
- `npm start` — Run Express server serving API, `/mcp`, and `dist/`
- `npm run lint` — Type-check TypeScript (`tsc --noEmit`)
- `npm test` — Run automated Vitest suite
- `npm run eval` — Run 25 sample intents end-to-end through Genie + `/mcp`
- `npm run eval -- --all` — Run all 40 supplied intents

---

## Environment Variables

See `.env.example` for all required and optional keys:

- `GEMINI_API_KEY` — Server-only Gemini API key
- `GEMINI_MODEL` — Default `gemini-helium`
- `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` — Cloud SQL PostgreSQL connection parameters
- `DATABASE_URL` — Optional fallback for external/local PostgreSQL
- `APP_BASE_URL`, `MCP_PUBLIC_URL`, `PORT`, `NODE_ENV`
- `SESSION_SECRET`, `TOKEN_HASH_SECRET`
- `DELIVERY_FEE_INR` (`35`), `GST_RATE` (`0.05`), `HIGH_VALUE_THRESHOLD_INR` (`2000`), `CONFIRMATION_TTL_SECONDS` (`300`), `SIMULATOR_STEP_SECONDS` (`15`), `EVAL_FAST_SIMULATOR` (`false`)

---

## Authentication & Mandatory Evaluation Token Endpoint

### Browser Authentication
Primary login uses **Google Sign-In** (Firebase Authentication popup). First-time sign-in atomically creates a PostgreSQL `users` record, default `user_profiles` row, and empty `carts` row.

Users can also manage personal MCP tokens under **Profile & MCP** to connect external assistants.

### Evaluation Endpoint (Independent of Google Sign-In)

```bash
curl -X POST "<APP_BASE_URL>/api/eval/token" \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanuts"],
    "city": "Hyderabad",
    "budget": 500
  }'
```

Exact response contract:

```json
{
  "token": "tg_..."
}
```

Use the returned token as `Authorization: Bearer <token>` against `/mcp` and protected `/api/*` endpoints. Only the SHA-256 hash is stored in PostgreSQL.

---

## MCP Integration (`/mcp`)

- **Transport**: Streamable HTTP (stateless per-request server instances — zero cross-user context leakage)
- **Authentication**: `Authorization: Bearer <USER_TOKEN>`

### Exact 8 MCP Tools

1. `search_restaurants` — Search open restaurants with qualifying dishes under user profile constraints
2. `get_menu` — Load full menu for a restaurant ID (e.g., `R001`) with safety flags & normalized allergens
3. `add_to_cart` — Supports `add`, `set_quantity`, `replace`, `remove` with single-restaurant protection
4. `view_cart` — Retrieve active cart with transparent ₹35 delivery + 5% GST breakdown and ETA
5. `preview_order` — Validate cart & generate single-use `confirmation_id` (5-min TTL)
6. `place_order` — Atomically consume confirmation ID and place order (requires extra confirmation above ₹2,000)
7. `track_order` — Track active order and persisted lifecycle events
8. `cancel_order` — Cancel only during `PLACED` or `ACCEPTED`

### Testing with MCP Inspector

```bash
npx @modelcontextprotocol/inspector
```

Connect using **Streamable HTTP**, URL `<APP_BASE_URL>/mcp`, and header `Authorization: Bearer <RETURNED_TOKEN>`.

---

## Feature Status Matrix

| Feature | Status | Verification |
|---|---|---|
| Authentication | Implemented | Google Sign-In + `POST /api/eval/token` |
| Restaurant search | Implemented | PostgreSQL search + closed-store filtering |
| Menu | Implemented | Full menu with profile safety validation |
| Cart | Implemented | Persistent single-restaurant cart + replace prompt |
| MCP tools | Implemented | All 8 exact tools at `/mcp` via Streamable HTTP |
| Genie agent | Implemented | Gemini Interactions API acting as real MCP client |
| Allergens | Implemented | Normalized codes + unverified blocklist |
| Dietary restrictions | Implemented | Veg, eggetarian, Jain-verified, nonveg |
| Order confirmation | Implemented | 5-min single-use snapshot-hashed `cfm_...` IDs |
| Order tracking | Implemented | Persisted-timestamp lifecycle + SSE stream |
| Evaluation runner | Implemented | `evaluations/run-evals.ts` (25 / `--all` 40 intents) |
| Deployment | Ready to Publish | Build & type-check verified; publish via AI Studio |

---

## Security Verification Commands

```bash
git status
gitleaks detect --source . --redact
```

Never commit `.env` files, API keys, service account JSONs, database credentials, or real tokens.

---

## AI Usage Log

- **Model**: `gemini-helium` via official `@google/genai` SDK (Interactions API, server-side only).
- **AI Responsibilities**: Natural-language intent parsing, multi-turn conversation phrasing, tool selection over MCP schemas, clarification prompts.
- **Deterministic Backend Responsibilities**: Dietary/Jain/allergen enforcement (`GuardrailService`), pricing (₹35 flat + 5% GST), ETA computation, single-restaurant cart rules, prompt-injection trust boundaries, confirmation-ID TTL/ownership/single-use/snapshot checks, atomic order placement, cancellation eligibility (`PLACED` / `ACCEPTED`), and lifecycle simulation.
- **Human-Reviewed Architectural Decisions**: Cloud SQL PostgreSQL with Drizzle ORM, Google Sign-In + independent `POST /api/eval/token`, stateless per-request MCP server isolation.

---

## Known Limitations

- Delivery travel time uses Haversine distance when coordinates exist and explicitly labeled city-zone approximation when user delivery coordinates are absent (no live GPS traffic feed).
- Dataset allergen metadata comes strictly from `data/raw/dishes.json`; no ingredient lists are fabricated.
- Cloud Run GitHub publishing requires running `git init`/push commands locally with your own GitHub credentials.
