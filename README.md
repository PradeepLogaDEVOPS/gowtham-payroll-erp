# Qelanto Payroll ERP — Gowtham Enterprises

Local ERP for multi-client facility management and manpower payroll. The active application uses a local SQLite database through `@libsql/client`; it does not require Firebase, Supabase, or cloud credentials. Timezone: **Asia/Kolkata**.

The implementation is still in progress. Some attendance, salary, and payroll flows retain browser-local storage compatibility and are not yet fully consolidated onto SQLite. Payroll rules and production readiness must be verified before business use. See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md), [docs/PHASES.md](./docs/PHASES.md), and [docs/BUSINESS_RULES.md](./docs/BUSINESS_RULES.md).

## Stack

Next.js App Router, React, TypeScript, Tailwind CSS, shadcn/ui, TanStack Table, React Hook Form, Zod, and SQLite via `@libsql/client`.

## Run locally

1. Install dependencies with `npm install`.
2. Start the app with `npm run dev`.
3. Open `http://localhost:3000`.

The database file is `data/gowtham_erp.sqlite`. For a new installation, `npm run db:init` creates the local schema and seeds a local administrator account. It skips demo records unless the explicit `--seed-demo` option is passed. Back up the database before initialization or other operations that may modify an existing installation. Change any seeded account credentials before using the app with real data.

## Scripts

- `npm run dev` — start the local app
- `npm run build` — create a production build
- `npm test` — run Vitest
- `npm run test:e2e` — run Playwright tests (after installing the Playwright browser)

## Data safety

Do not use the broad cleanup script on an existing database. Identify records and foreign-key dependencies, make a verified backup, and obtain approval for records that cannot confidently be classified as test data before removing them.
