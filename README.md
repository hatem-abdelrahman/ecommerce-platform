# E-Commerce Platform

Full-stack, production-oriented e-commerce platform built as a modular monolith with **NestJS**, **PostgreSQL**, **Prisma**, and **Next.js**.

## Tech Stack

- **Backend:** NestJS 11, TypeScript, Prisma ORM v6, PostgreSQL 16, Stripe SDK, Argon2id, JWT
- **Frontend:** Next.js 16 (App Router), TypeScript, Tailwind CSS
- **Infrastructure:** Docker, Docker Compose, GitHub Actions CI

## Key Engineering Highlights

- **Authentication & RBAC:** Argon2id password hashing, 15m JWT access tokens, 7d HTTP-only refresh cookies with rotation & family-wide reuse revocation, single-use hashed email verification & password reset tokens, and per-endpoint throttling.
- **Catalog & Shopping:** Product/variant/image models with integer `priceCents`, soft deletion, server-computed cart totals, and automatic guest-to-DB cart merge on login.
- **Concurrency-Safe Inventory & Checkout:** Atomic conditional SQL stock updates (`WHERE stock >= qty`) sorted deterministically by `variantId` to prevent deadlocks, `InventoryMovement` audit logs, required `Idempotency-Key` with SHA-256 payload verification, and immutable order/address snapshots.
- **Payments & Order Lifecycle:** Stripe `PaymentIntent` integration (with local `DEV_MOCK` simulator when `STRIPE_SECRET_KEY` is unset), raw-body webhook signature verification, idempotent `WebhookEvent` deduplication, explicit order state transitions, customer cancellation with automatic refund + stock restoration, and `AdminAuditLog`.
- **Production Hardening:** Helmet, CORS, strict DTO validation, 1MB payload limits, structured JSON HTTP logging with `X-Request-Id`, OpenAPI/Swagger (`/api/docs`), multi-stage Dockerfiles, and DB backup/restore scripts.

## Project Structure

```text
.
├── .github/workflows/ci.yml   # Lint, unit, E2E, and build CI pipeline
├── backend/                   # NestJS modular monolith API & Prisma schema
├── frontend/                  # Next.js storefront & admin dashboard
├── scripts/                   # PostgreSQL backup and restore scripts
├── docker-compose.yml         # Local PostgreSQL 16 (port 5433)
└── docker-compose.prod.yml    # Full-stack production container stack
```

## Local Development

### 1. Start PostgreSQL

```bash
docker compose up -d
```

### 2. Configure & Start Backend

```bash
cd backend
cp .env.example .env
npm install
npx prisma migrate dev
npx prisma db seed
npm run start:dev
```

- Health check: `GET http://localhost:3001/api/v1/health`
- Swagger API Docs (non-production): `http://localhost:3001/api/docs`

### 3. Start Frontend

```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

Open `http://localhost:3000`.

### Seeded Accounts

- **Admin:** `admin@store.com` / `Admin123!`
- **Customer:** `alice@store.com` / `Customer123!`

## Testing

```bash
# Backend unit tests, E2E tests, lint, and build
cd backend
npm test
npm run test:e2e
npm run lint
npm run build

# Frontend lint and build
cd ../frontend
npm run lint
npm run build
```

## Database Backups & Production Docker

```bash
# Create compressed PostgreSQL backup in ./backups/
sh scripts/backup-db.sh

# Restore from a dump file
sh scripts/restore-db.sh ./backups/ecommerce_YYYYMMDD_HHMMSS.dump

# Build & run production stack
docker compose -f docker-compose.prod.yml up --build -d
```
