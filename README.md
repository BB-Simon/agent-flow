# Agent Flow — Backend

NestJS backend for Agent Flow. See `../agent-flow-spec.md` and `../CLAUDE.md` for full architecture and product context.

## Modules

`auth`, `users`, `workflows`, `execution`, `agents`, `billing`, `usage`, `websocket` under `src/modules` — currently scaffolded but empty; business logic is added feature-by-feature. `src/prisma` holds the shared `PrismaModule`/`PrismaService` used to access the database.

## Setup

```bash
npm install

# start local Postgres (container: agent-flow-postgres, port 5442)
docker compose up -d

# apply schema (creates .env-configured DB if needed, runs migrations, generates client)
npx prisma migrate dev

npm run start:dev
```

`.env` holds `DATABASE_URL`, pointing at the Dockerized Postgres instance defined in `docker-compose.yml`. Copy `.env.example` to `.env` if it doesn't already exist.

## Common commands

```bash
npm run start:dev        # run with hot reload
npm run build             # compile to dist/
npm run lint               # eslint
npm run test                # unit tests (jest)
npm run test:e2e            # e2e tests
npx prisma studio           # browse the DB
npx prisma migrate dev --name <name>   # create + apply a new migration
npx prisma generate         # regenerate the client after schema changes
```

## Notes on Prisma setup

This project uses Prisma 7's driver-adapter architecture: `prisma/schema.prisma` has no `url` in the `datasource` block (connection config lives in `prisma.config.ts` for the CLI, and is passed explicitly via `@prisma/adapter-pg` in `PrismaService`). The generated client outputs to `generated/prisma` (gitignored) — run `npx prisma generate` after pulling schema changes.
