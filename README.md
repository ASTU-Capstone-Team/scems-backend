# SCEMS Backend (`scems-backend`)

REST API for the **ASTU Student Clearance and Exit Management System (SCEMS)**.

## Tech Stack

- **Runtime:** Node.js (22+) + TypeScript (ESM)
- **Framework:** Express 5
- **Database:** PostgreSQL hosted on **Neon** + **Prisma ORM**
- **Authentication:** Better Auth (`/api/auth/*`)
- **API Docs:** Swagger UI / OpenAPI 3.0 (`/api/docs`, controlled by `ENABLE_API_DOCS`)
- **CI:** GitHub Actions (`.github/workflows/ci.yml`)

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables (`.env` is gitignored — never commit real secrets):
   ```bash
   cp .env.example .env
   ```
   Fill in your **Neon** connection strings:
   - `DATABASE_URL` — pooled connection string with `sslmode=require` (runtime)
   - `DIRECT_URL` — direct non-pooled connection string with `sslmode=require` (migrations)
   - `BETTER_AUTH_SECRET` — random 32+ character secret
   - `FRONTEND_URL` / `CORS_ORIGINS` — frontend origin(s)
3. Generate Prisma client:
   ```bash
   npm run db:generate
   ```
   _(Database models, migrations, and seed data will be redesigned from scratch in Phase 1 before running `db:migrate` / `db:seed`.)_
4. Start development server:
   ```bash
   npm run dev
   ```
5. Open Swagger docs at `http://localhost:5000/api/docs`, Better Auth docs at `http://localhost:5000/api/auth/reference`, API metadata at `http://localhost:5000/api/v1`, and health check at `http://localhost:5000/health`.

## Useful Scripts

| Script                 | Purpose                                  |
| ---------------------- | ---------------------------------------- |
| `npm run dev`          | Start dev server with watch mode (`tsx`) |
| `npm run typecheck`    | Run TypeScript type checks               |
| `npm run lint`         | Run ESLint                               |
| `npm run format:check` | Check Prettier formatting                |
| `npm run build`        | Compile TypeScript to `dist/`            |
| `npm test`             | Run unit & integration tests             |
| `npm run db:studio`    | Open Prisma Studio                       |
