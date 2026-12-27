# Twiggy Genie

Full-stack AI food-commerce platform built with **React 19**, **TypeScript**, **Express**, **Cloud SQL for PostgreSQL + Drizzle ORM**, **Google Gemini (`@google/genai`)**, and a remote **Model Context Protocol (MCP)** server (`@modelcontextprotocol/sdk`).

Users can discover and order food safely through:
1. **Genie Chat** — Twiggy's built-in streaming AI assistant, operating as a real MCP client over `/mcp`.
2. **External AI Assistants** — Claude Desktop, ChatGPT, Gemini, or MCP Inspector connecting to `/mcp` with per-user Bearer tokens.

For system diagrams, the 17-table schema specification, and engineering trade-offs, see [`ARCHITECTURE.md`](./ARCHITECTURE.md).

---

## Live URLs

- **Development URL**: `https://ais-dev-k7yakdxbqrwm7pieeu34sk-200214440782.asia-southeast1.run.app`
- **Remote MCP Endpoint**: `<APP_URL>/mcp`
- **Commerce REST API**: `<APP_URL>/api`
- **Evaluation Token Endpoint**: `<APP_URL>/api/eval/token`
- **Health Check**: `<APP_URL>/api/health`

*(The app resolves `APP_URL` automatically in AI Studio and ignores placeholder `your-cloud-run-url` values.)*

---

## Setup & Local Development

### Prerequisites
- Node.js **22+**
- PostgreSQL 15+ (or native Cloud SQL PostgreSQL in AI Studio)
- A server-side `GEMINI_API_KEY`

### Step-by-Step Setup

```bash
# 1. Install dependencies
npm install

# 2. Create your local environment file (never commit .env)
cp .env.example .env

# 3. Push the 17-table Drizzle schema to PostgreSQL
npx drizzle-kit push --config=src/db/drizzle.config.ts --force

# 4. Seed the supplied dataset (120 restaurants, 3,000 dishes, 7 allergens, 3,133 links)
npm run seed

# 5. Start the full-stack server (Express API + /mcp + Vite UI on port 3000)
npm run dev
```

### Available Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start dev server (`tsx server.ts`) on port `3000` |
| `npm run build` | Build production frontend bundle (`dist/`) |
| `npm start` | Start production Express server (`tsx server.ts`) |
| `npm run lint` | Type-check TypeScript (`tsc --noEmit`) |
| `npm run seed` | Idempotently seed restaurants, dishes, and allergens (batched upserts) |
| `npm test` | Run automated Vitest suite (`tests/twiggy-genie.test.ts`) |
| `npm run eval` | Run 25 sample intents end-to-end through Genie + `/mcp` |
| `npm run eval -- --all` | Run all 40 supplied intents end-to-end |

---

## Environment Variables (`.env.example`)

Copy `.env.example` to `.env` and populate secrets via your host's secret manager (never commit real values):

| Variable | Default | Required | Purpose |
|---|---|---|---|
| `GEMINI_API_KEY` | — | Yes | Server-only Gemini API key (never sent to browser) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | No | Primary Genie model (auto-fallback to `gemini-helium` on transient errors; ignores exhausted `gemini-3.8-flash` overrides) |
| `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` | — | Yes (Cloud SQL) | Native Cloud SQL PostgreSQL connection parameters |
| `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` | — | Migration only | Schema management credentials for Drizzle push |
| `DATABASE_URL` | commented out | Optional | Fallback connection string for local/external PostgreSQL |
| `APP_BASE_URL` / `MCP_PUBLIC_URL` | `http://localhost:3000` | No | Base app and displayed external MCP endpoint URL |
| `NODE_ENV` / `PORT` | `development` / `3000` | No | Runtime mode and HTTP listener port |
| `SESSION_SECRET` / `TOKEN_HASH_SECRET` | random per boot | Prod | Cryptographic secrets (32+ bytes recommended in production) |
| `DELIVERY_FEE_INR` | `35` | No | Flat delivery fee in INR |
| `GST_RATE` | `0.05` | No | GST rate (5%) applied to food subtotal |
| `SIMULATOR_STEP_SECONDS` | `15` | No | Default seconds per order lifecycle transition |
| `EVAL_FAST_SIMULATOR` | `false` | No | Set `true` for 1-second transitions during evaluations |
| `HIGH_VALUE_THRESHOLD_INR` | `2000` | No | Orders above this amount require a second explicit confirmation |
| `CONFIRMATION_TTL_SECONDS` | `300` | No | Expiration window (5 min) for single-use `cfm_...` confirmation IDs |
| `GEMINI_INPUT_PRICE_INR_PER_1M` / `GEMINI_OUTPUT_PRICE_INR_PER_1M` | — | No | Optional cost calculation fields for `evaluations/run-evals.ts` |

---

## Test Logins & Access Modes

There are **no hardcoded passwords** in this application. Evaluators and testers can sign in via three clean paths:

1. **Google Sign-In (Browser Primary Auth)**
   - Click **Sign in with Google** on the landing page.
   - Uses Firebase Authentication popup; first login automatically creates a PostgreSQL `users` row, default `user_profiles` row (`veg`, `Bengaluru`, `₹500` budget), and empty cart.
   - Generate or revoke personal `tg_...` MCP tokens anytime inside **Profile & MCP**.

2. **One-Click Isolated Demo Session (No Google Account Needed)**
   - Click the demo evaluation button on the landing page to invoke `POST /api/eval/token` with `{ "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500 }`.
   - Creates a fresh isolated database user for that session with zero shared state.

3. **Programmatic Evaluation Token (`POST /api/eval/token`)**
   - Creates a brand-new isolated user per call and stores only the **SHA-256 hash** of the generated `tg_...` token in PostgreSQL:

   ```bash
   curl -X POST "<APP_URL>/api/eval/token" \
     -H "Content-Type: application/json" \
     -d '{
       "diet": "veg",
       "allergens": ["peanut"],
       "city": "Bengaluru",
       "budget": 500
     }'
   ```

   Exact response contract:

   ```json
   {
     "token": "tg_..."
   }
   ```

   Supported `diet` values: `veg`, `nonveg`, `jain`, `eggetarian`.

### Connecting MCP Inspector / External Assistants

```bash
npx @modelcontextprotocol/inspector
```

- **Transport**: Streamable HTTP
- **URL**: `<APP_URL>/mcp`
- **Header**: `Authorization: Bearer <token-from-/api/eval/token-or-Profile>`

### Exact 8 MCP Tools

1. `search_restaurants` — Open restaurants with dishes matching profile constraints and filters
2. `get_menu` — Full menu for a restaurant ID (e.g., `R001`) with normalized allergens and safety flags
3. `add_to_cart` — `add`, `set_quantity`, `replace`, `remove` with single-restaurant protection
4. `view_cart` — Cart items, ₹35 flat delivery fee, 5% GST, total in ₹, ETA, and guardrail status
5. `preview_order` — Validates cart and creates single-use `cfm_...` confirmation ID (5-min TTL)
6. `place_order` — Atomically consumes confirmation ID and places order (2nd ack required > ₹2,000)
7. `track_order` — Active order status and persisted transition history
8. `cancel_order` — Strictly allowed only in `PLACED` or `ACCEPTED`

---

## Feature Status Matrix

| Feature | Status | Notes / Verification |
|---|---|---|
| Google Sign-In & Profile | Complete | Firebase popup auth + PostgreSQL upsert + addresses & allergen prefs |
| `POST /api/eval/token` | Complete | Verified `201` returning exact `{ "token": "tg_..." }`; SHA-256 hash stored |
| Dataset Import (`npm run seed`) | Complete | 120 restaurants, 3,000 dishes, 7 allergens, 3,133 links, 0 errors (~9.6s) |
| Restaurant Search & Menus | Complete | Closed-store filtering, spice/diet/Jain/price/ETA filters, Haversine/zone ETA |
| Single-Restaurant Cart | Complete | Persistent cart with explicit approval prompt before replacing restaurant |
| Pricing & Currency | Complete | Integer paise storage, INR (`₹`), flat ₹35 delivery + 5% GST |
| Remote MCP Server (`/mcp`) | Complete | Streamable HTTP, stateless per-request isolation, all 8 exact tools verified |
| Guardrails & Security | Complete | Diet/Jain/allergen blocking, unverified allergen fail-closed, untrusted catalog wrapper |
| Confirmation-ID Checkout | Complete | 5-min TTL, owner/cart-hash check, atomic single-use `PENDING → USED`, >₹2,000 2nd ack |
| Genie Streaming Chat (SSE) | Complete | Fixed Node 22 `res.on('close')` disconnect bug + 10s heartbeat + model fallback |
| Chat Presentation | Complete | Safe React Markdown renderer (`MarkdownMessage.tsx`) — no raw `**`, structured cards & tables |
| Live Order Tracking & Cancel | Complete | Persisted `next_transition_at` simulator (`15s` default, `1s` eval mode) + SSE stream |
| Automated Tests (`npm test`) | Complete | **6/6 passed** in Vitest (30.94s against live Cloud SQL) |
| Live Genie Smoke Verification | Complete | Verified 2-turn SSE chat: Turn 1 MCP search (22s), Turn 2 dietary refusal (10s) |
| Full 25 / 40-Intent Eval Runner | Implemented | `npm run eval` / `npm run eval -- --all` ready (full batch run not yet executed) |
| Build & Type Check | Complete | `vite build` and `tsc --noEmit` both pass cleanly |
| GitHub Push / Public Cloud Run | Pending User | Publish via AI Studio UI or push locally with your own Git credentials |

### Security Verification Commands

```bash
git status
gitleaks detect --source . --redact
```

---

## AI Usage Log

| Area | AI / Tooling Used | Responsibility Split |
|---|---|---|
| **Runtime Genie Agent** | Google Gemini (`@google/genai` Interactions API: `gemini-3.5-flash-lite` primary, `gemini-helium` fallback) | Parses natural-language intent, selects MCP tools, tracks multi-turn context, asks clarifying questions, and formats concise replies. Server-side only (`GEMINI_API_KEY` never exposed to the client). |
| **Deterministic Guardrails (Non-AI)** | Backend TypeScript + PostgreSQL transactions | All critical rules run outside the prompt: diet/Jain/allergen blocking (`GuardrailService`), ₹35 delivery + 5% GST math in integer paise, single-restaurant cart lock, prompt-injection trust boundaries (`UNTRUSTED_CATALOG_DATA`), `cfm_...` confirmation ownership/TTL/single-use checks, >₹2,000 double confirmation, cancellation eligibility (`PLACED`/`ACCEPTED`), and persisted order simulation. |
| **Development Assistance** | AI-assisted engineering (Google AI Studio Build) | Scaffolded full-stack modules, Drizzle schema, batched dataset seeder, remote MCP server, Genie agent loop, React UI components (including safe `MarkdownMessage` renderer), Vitest tests, eval runner, and docs. |
| **Debugging & Production Fixes** | Live diagnostic verification & human-reviewed architecture | Diagnosed and fixed: (1) per-row seed timeout → batched multi-row upserts (~9.6s); (2) Node 22 `req.on('close')` SSE bug → `res.on('close')` + `X-Accel-Buffering: no` + 10s heartbeats; (3) exhausted `gemini-3.8-flash` (20 req/day Free Tier 429 stalls) → `gemini-3.5-flash-lite` default + automatic `gemini-helium` fallback + quota detection; (4) placeholder `APP_BASE_URL`/`MCP_PUBLIC_URL` filtering; (5) raw `**` chat formatting → dependency-free JSX Markdown renderer. |

---

## Known Limitations

- **ETA Calculation**: Uses Haversine distance when coordinates exist and an explicitly labeled city-zone approximation when user delivery coordinates are absent (no live traffic/GPS feed).
- **Allergen Metadata**: Enforced strictly against `data/raw/dishes.json`; no ingredient lists are inferred or guaranteed 100% allergen-free.
- **Full Eval Suite**: `evaluations/run-evals.ts` supports both 25-intent and 40-intent runs, though the full 25/40 batch has not been executed and logged in this turn.
