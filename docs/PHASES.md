# Historical development phase checklist

This checklist records the original Firebase-target roadmap and is **not an accurate status report for the current local SQLite runtime**. Use [ARCHITECTURE.md](./ARCHITECTURE.md) for active system behavior. Firebase-specific setup, deployment, and verification steps below are historical and must not be followed to run the current application.

## Phase 1 — Foundation (this implementation)

- [x] Next.js App Router + TypeScript + Tailwind + shadcn
- [x] Firebase client config via env
- [x] Firestore rules/indexes + Storage rules + Functions skeleton
- [x] Login (Firebase Auth email/password)
- [x] Auth context + admin access (Firestore `users` role)
- [x] App shell, sidebar with 7 modules
- [x] Dashboard from Firestore (empty-safe, no fake KPIs)
- [x] Dashboard widget add / edit / remove
- [ ] Firebase project credentials filled in `.env.local` (operator)
- [ ] Super Admin user created in Console + `users/{uid}` doc (operator)

## Phase 2 — Clients & employees (Completed & Verified)

- [x] Client CRUD, deactivate/reactivate with reason & audit logs
- [x] Scalable to 80+ client companies (cursor-based pagination, no artificial cap)
- [x] Employee CRUD, unique code, auto-generation, deactivate & archive
- [x] Transfer with assignment history preservation (never overwrite historical client)
- [x] Excel import with SheetJS preview/validate/duplicate detection/confirm
- [x] Excel export for filtered and all employee lists
- [x] Restricted field access & Firestore security rules
- [x] Comprehensive automated test suite passed (18 tests)

## Phase 3 — Salary & attendance

- [ ] Salary structures, effective dates, revision history
- [ ] Attendance grid, bulk upload, Excel import/export
- [ ] Configurable attendance-to-payroll treatments
- [ ] Confirm treatments with client

## Phase 4 — Payroll engine

- [ ] Cloud Functions calculation (paise)
- [ ] Preview, validation, approval, finalize, lock
- [ ] Batched Cloud Tasks, idempotency
- [ ] Adjustments after finalization

## Phase 5 — Payslips & reports

- [ ] PDF from finalized snapshots
- [ ] Configurable templates
- [ ] Excel/PDF/CSV reports

## Phase 6 — Settings, audit, security

- [ ] All statutory configs + history
- [ ] RBAC + custom claims
- [ ] Session cookies (Admin SDK)
- [ ] App Check enforcement
- [ ] Audit coverage

## Phase 7 — Testing & deployment

- [ ] Vitest payroll/attendance/permissions
- [ ] Playwright e2e
- [ ] Load tests 100 / 1,000 / 2,500 / 5,000
- [ ] Backup restore test
- [ ] App Hosting production deploy

**Production readiness is not claimed until Phase 7 security, payroll correctness, and load tests pass.**
