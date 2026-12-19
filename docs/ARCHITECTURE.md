# Qelanto Payroll ERP — Architecture

This document describes the **active local application runtime**. The older Firebase target design is not the current backend and must not be used to configure or run the app.

## Runtime overview

```
Browser
  └── Next.js App Router (React, TypeScript)
       ├── Authenticated pages and shared ERP shell
       └── Same-origin /api/v1 route handlers
            └── lib/db repositories and @libsql/client
                 └── data/gowtham_erp.sqlite
```

The app runs locally and uses SQLite through `@libsql/client`. It does not need or connect to Firebase or Supabase for its active application flows. Keep database configuration and data on the local installation; do not introduce a hosted backend as part of routine maintenance.

## Application structure

- `app/(app)/` contains authenticated dashboard and ERP module pages.
- `app/api/v1/` contains same-origin API handlers.
- `components/layout/` and `components/shared/` contain the shared shell and UI.
- `lib/db/schema.ts` defines the SQLite schema.
- `lib/db/repositories/` contains SQLite-backed data access.
- `lib/hooks/` contains client-side data and authentication hooks.
- `data/gowtham_erp.sqlite` is the default local database file.

## Data and persistence

Client and employee master-data APIs use SQLite. The dashboard reads its aggregate statistics from the local API, and local authentication uses the application session cookie.

Not every module has completed the persistence migration: some attendance, salary, and payroll code still uses browser-local storage compatibility paths. Preserve their current business logic while aligning their persistence with the existing local database; do not silently treat browser-local state as server-backed or as a substitute for SQLite.

Money fields in the SQLite schema use integer paise where defined. The schema and repository implementations—not the historical Firebase planning documents—are authoritative for the database structure and existing API behavior.

## Navigation and data loading

- Use client-side App Router navigation; normal in-app navigation should not trigger a full document reload.
- Reuse the authenticated shell and route prefetching where already configured.
- Keep list requests paginated and search debounced.
- Use bounded in-memory caches only for data that is safe to reuse, and invalidate them after mutations.
- Show actionable errors when a local API request fails; do not convert failures into empty successful results.
- Avoid adding loading effects that conceal slow requests. Diagnose and optimize the request or rendering path.

## Authentication and safety

- The local API and middleware use the app's local session mechanism.
- Preserve user accounts, access checks, API routes, and existing schema unless a change is explicitly required.
- Back up the SQLite file before destructive data work.
- Delete only records confidently identified as test/demo data, after considering related rows and foreign keys. Records with uncertain business status require operator approval.
- Never run broad cleanup scripts against an existing installation.

## Legacy planning files

Firebase rules, configuration files, SDK wrappers, and the historical cloud architecture/phase notes may remain in the repository for compatibility or reference. They are not instructions to enable a remote service or to redirect current application traffic.

Business and statutory payroll rules remain subject to the confirmations listed in [BUSINESS_RULES.md](./BUSINESS_RULES.md). Do not invent payroll formulas or claim production readiness without the corresponding validation.
