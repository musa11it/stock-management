# Stock Manager

Internal stock, purchasing, sales and money management for a trading business (built for a
plumbing, building and kitchen tools supplier). Works on phones and computers.

## What it does

- **Dashboard and reports** - sales, profit, purchases, money owed both ways, stock value,
  best sellers, vendors and every movement; today, this week, month, year or all time.
- **Sales** - sell in any unit (piece, metre, box, roll...), take full or part payment, print receipts.
- **Purchasing** - vendors, requisitions, purchase orders, goods receipts, returns, payments to vendors.
- **Stock** - per warehouse, weighted-average cost, batches and expiry, damage and loss, transfers, counts.
- **Production** - assemble items from materials, using saved assembly lists.
- **Expenses, users, roles, permissions and an audit log.**

## Stack

`backend/`: Node.js, TypeScript, Express, Prisma, PostgreSQL, JWT, Zod.
`frontend/`: React, TypeScript, Vite, Tailwind CSS, TanStack Query, React Hook Form, Recharts.

## Run it locally

Needs Node.js 20+ and PostgreSQL 14+ (`docker compose up -d` starts one).

```bash
cd backend
npm install
cp .env.example .env        # set DATABASE_URL and the two JWT secrets
npx prisma migrate deploy
npm run seed                # roles, units, main store, three accounts
npm run dev                 # http://localhost:4000

cd ../frontend
npm install
npm run dev                 # http://localhost:5173
```

Set `SEED_DEMO=true` before seeding an empty database to get sample products, vendors,
purchases and sales.

Local accounts: `admin@example.com / Admin@12345`, `manager@example.com / Manager@12345`,
`staff@example.com / Staff@12345`. On a hosted server nothing has a default password: each
account is created only when its `SEED_*_PASSWORD` is set.

## Tests

Tests write to the database, so point them at a throwaway one:

```bash
cd backend
DATABASE_URL="postgresql://.../stock_manager_test" npx prisma migrate deploy
DATABASE_URL="postgresql://.../stock_manager_test" npm run seed
DATABASE_URL="postgresql://.../stock_manager_test" npm test
```

## Deploy (Vercel + Neon)

Two Vercel projects from this repository.

| Project | Root directory | Environment variables |
|---|---|---|
| API | `backend` | `DATABASE_URL` (Neon), `JWT_SECRET`, `JWT_REFRESH_SECRET`, `CORS_ORIGIN` (frontend URL), `SEED_*_PASSWORD` for a new database, optional `SEED_DEMO=true` (leave `NODE_ENV` unset: it would skip the build tools) |
| Web | `frontend` | `VITE_API_URL=https://<api-domain>/api/v1`; optional `VITE_APP_NAME`, `VITE_CURRENCY` (default `RWF`) |

The API's `vercel-build` script applies migrations and runs the seed on every deploy; both
are safe to repeat.

## Branding

`VITE_APP_NAME` and `VITE_CURRENCY` set the name and currency. Icons are in `frontend/public/`.

## How stock stays accurate

Every change goes through `applyStockMovement` inside a database transaction
(`backend/src/services/inventory.service.ts`), which refuses to go below zero and writes a
permanent `StockMovement` row with the quantity, cost, user and reason. Reports are
calculated from those rows.

All API routes are under `/api/v1`; see `backend/src/routes/`.
