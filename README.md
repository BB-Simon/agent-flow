# Agent Flow — Backend

NestJS API for **Agent Flow**, a SaaS platform for visually building, running, and
debugging multi-agent AI workflows on a drag-and-drop canvas. This service owns
all persistence, auth, billing, and the execution engine that actually runs a
workflow; the canvas/UI lives in `../frontend`.

See `../agent-flow-spec.md` for the full product spec and `../CLAUDE.md` for
architecture notes and the build order this project followed
(`../agent-flow-phased-prompts.md`).

## Tech stack

- **NestJS** (modular, DI-based Node.js framework)
- **PostgreSQL** via **Prisma ORM 7** (driver-adapter setup, see below)
- **Redis + BullMQ** — the `execution` job queue that runs workflows asynchronously
- **Socket.IO** (`@nestjs/websockets`) — live run events to the frontend
- **Passport.js** — JWT (access + refresh) and Google OAuth strategies
- **Stripe SDK** — subscriptions, Checkout, Customer Portal, billing webhooks
- **OpenAI SDK** — agent completions, streaming, and tool-calling

## Modules (`src/modules`)

All modules below are fully implemented (see `../agent-flow-phased-prompts.md`
Prompts 1–14 for the order they were built in).

| Module | Responsibility |
|---|---|
| `auth` | Signup/login (bcrypt), JWT access+refresh cookies, email verification, password reset, Google OAuth, rate limiting |
| `users` | Team/role management (`team.*`), API key management (`api-key.*`) |
| `workflows` | CRUD for saved workflow graphs (`graphJson`), graph validation, versioning (`WorkflowVersion`) |
| `execution` | The graph runner: BullMQ processor, topological/cyclic evaluation, RouterNode/AggregatorNode, max-iteration guard, HumanReviewNode pause/resume, run history + export |
| `agents` | OpenAI integration — streaming completions, tool-calling loop, built-in tools (web search, calculator, HTTP, date/time), custom webhook tools |
| `billing` | Stripe Checkout/Portal sessions, webhook sync (`checkout.session.completed`, `invoice.paid`, `customer.subscription.*`), plan limits |
| `usage` | Live per-team usage (tokens/runs/workflows vs plan limit) + daily `UsageRecord` rollup cron |
| `notifications` | In-app notifications (run completed/failed, human review needed, payment failed) + transactional email |
| `websocket` | `ExecutionGateway` — Socket.IO gateway clients join a `run:{runId}` room on to receive live `RunEvent`s |

`src/prisma` holds the shared `PrismaModule`/`PrismaService`. `src/common` holds
cross-cutting guards (`JwtAuthGuard`, `RolesGuard`, `SubscriptionGuard`,
`ApiKeyGuard`), decorators (`CurrentUser`, `Roles`, `PlanLimit`), and utilities.

## Data model

Core entities (see `prisma/schema.prisma`): `User`, `Team`, `Subscription`,
`Workflow`, `WorkflowVersion`, `Run`, `RunEvent`, `UsageRecord`,
`TokenUsageLog`, `ApiKey`, `CustomTool`, `TeamInvite`, `Notification`. Enums:
`Role` (OWNER/ADMIN/MEMBER), `Plan` (FREE/PRO/TEAM).

Everything is team-scoped (billing, workflows, usage hang off `Team`, not
`User`) — signup auto-creates a personal team. A `Workflow.graphJson` holds the
React Flow graph as-is; each execution creates one `Run` with many child
`RunEvent` rows (`node.started`/`node.token`/`node.tool_call`/`node.completed`/
`node.error`) — that event log is the single source of truth for both live
WebSocket streaming and the frontend's replay viewer.

## Setup

```bash
npm install

# start local Postgres (container: agent-flow-postgres, port 5442) and Redis
docker compose up -d

# apply schema (runs migrations, generates the Prisma client)
npx prisma migrate dev

npm run start:dev   # http://localhost:5000
```

Copy `.env.example` to `.env` first. Required for local dev:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Points at the Dockerized Postgres from `docker-compose.yml` |
| `PORT` | API port (default `5000`) |
| `FRONTEND_URL` | Used for CORS, Socket.IO CORS, and Stripe Checkout success/cancel redirects — must match the running frontend's origin |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | Generate with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_CALLBACK_URL` | Google OAuth login (optional — email/password works without it) |
| `OPENAI_API_KEY` | Required for any AgentNode execution to actually call a model |
| `REDIS_HOST` / `REDIS_PORT` | BullMQ + WebSocket pub/sub |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` / `STRIPE_PRICE_ID_PRO` / `STRIPE_PRICE_ID_TEAM` | Billing — omit and Checkout will 400 with a clear "not configured" error rather than crashing |
| `RESEND_API_KEY` / `EMAIL_FROM` | Transactional email — when `RESEND_API_KEY` is blank, emails are logged instead of sent, so auth/invite flows work without it in dev |

## Common commands

```bash
npm run start:dev                     # run with hot reload
npm run build                         # compile to dist/
npm run lint                          # eslint --fix
npm run test                          # unit tests (jest)
npm run test -- <pattern>             # run a single test file/suite
npm run test:e2e                      # e2e tests
npx prisma studio                     # browse the DB
npx prisma migrate dev --name <name>  # create + apply a new migration
npx prisma generate                   # regenerate the client after schema changes
```

## Notes on Prisma setup

This project uses Prisma 7's driver-adapter architecture: `prisma/schema.prisma`
has no `url` in the `datasource` block — connection config lives in
`prisma.config.ts` for the CLI, and is passed explicitly via `@prisma/adapter-pg`
in `PrismaService`. The generated client outputs to `generated/prisma`
(gitignored) — rerun `npx prisma generate` after pulling schema changes.

## Execution engine, in brief

A workflow run is enqueued as a BullMQ job rather than run inline in the API
request. A worker topologically walks the graph; for each ready node it builds
the agent's message context, calls OpenAI with streaming + any attached tool
schemas, and emits `node.*` events — written to `RunEvent` **and** pushed live
over the `ExecutionGateway` to any client subscribed to that `runId`. Loops
(agent-to-agent handoff) are allowed but bounded by a per-run max-iteration
guard. A `HumanReviewNode` pauses the BullMQ job (`Run.status = waiting_human`)
until `POST /runs/:id/resume` feeds a decision back in and re-enqueues it.
