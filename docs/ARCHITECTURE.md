# Qelanto Payroll ERP — Architecture

**Product:** Multi-client facility management and manpower payroll ERP  
**Operator:** Gowtham Enterprises  
**Builder:** Qelanto Technologies  
**Timezone:** Asia/Kolkata (IST)  
**Capacity target:** 1,000+ employees initially; architected for 5,000 after load testing

This document is the source of truth for system design. Payroll formulas are **not invented here**. Statutory rates and attendance-to-pay mapping are configurable placeholders until source Excel files are inspected and the client confirms rules.

---

## 1. Architecture summary

```
┌─────────────────────────────────────────────────────────────┐
│  Next.js App Router (Firebase App Hosting)                  │
│  React + TypeScript + Tailwind + shadcn/ui                  │
│  Firebase Auth (client) · Firestore (client reads)          │
│  Role-aware UI (never the only security layer)              │
└───────────────────────────┬─────────────────────────────────┘
                            │ HTTPS / callable / task queues
┌───────────────────────────▼─────────────────────────────────┐
│  Cloud Functions Gen 2 (Admin SDK, Asia/Kolkata)            │
│  • Payroll engine (paise / decimal-safe)                    │
│  • Import/export jobs                                       │
│  • Audit writes                                             │
│  • Payslip PDF generation                                   │
│  • Idempotent batched payroll via Cloud Tasks               │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────┐
│  Cloud Firestore  ·  Cloud Storage (private)                │
│  App Check  ·  Security Rules  ·  scheduled backups         │
└─────────────────────────────────────────────────────────────┘
```

### Principles

- Firebase is the only backend and data plane. No PostgreSQL, MySQL, Prisma, Supabase, or Express API.
- Final payroll, statutory calculations, payslips, and audit writes run in Cloud Functions with the Admin SDK.
- Money is stored as **integer paise**. UI never computes net salary as the system of record.
- Historical assignments, salary revisions, and finalized payroll are **immutable snapshots**. Corrections after lock use adjustment/reversal documents.
- Attendance is stored as **employee-month documents**, never a full client sheet in one document.
- Large lists are paginated. Reporting uses denormalized read models (`dashboardStats`, client employee counts).
- Frontend role checks hide UI only. Rules + Functions enforce access.

---

## 2. Folder structure

```
payroll-erp/
├── app/
│   ├── (app)/                    # Authenticated shell (sidebar + header)
│   │   ├── layout.tsx
│   │   ├── dashboard/
│   │   ├── clients/
│   │   ├── employees/
│   │   ├── attendance/
│   │   ├── salary/
│   │   ├── payroll/
│   │   ├── reports/
│   │   └── settings/
│   ├── login/
│   ├── api/health/
│   ├── layout.tsx
│   ├── page.tsx                  # Redirects to /dashboard
│   └── globals.css
├── components/
│   ├── layout/                   # Sidebar, Header
│   ├── dashboard/                # Widgets
│   ├── shared/                   # Empty states, page header, confirm dialog
│   └── ui/                       # shadcn/ui primitives
├── lib/
│   ├── firebase/                 # Client SDK, converters
│   ├── hooks/                    # Auth
│   ├── types/                    # Domain types (schema)
│   ├── auth/                     # Role helpers (UI only)
│   └── utils.ts
├── functions/                    # Cloud Functions Gen 2
│   └── src/
├── docs/                         # Architecture, phases, business rules
├── tests/                        # Vitest unit tests
├── e2e/                          # Playwright
├── firestore.rules
├── firestore.indexes.json
├── storage.rules
├── firebase.json
├── apphosting.yaml
└── .env.example
```

---

## 3. Firebase setup requirements

Create a Firebase project (suggested ID: `qelanto-gowtham-payroll`). Enable:

| Product | Requirement |
|---|---|
| Authentication | Email/password. MFA later for privileged accounts. |
| Firestore | Production mode, location `asia-south1` (Mumbai). |
| Storage | Private bucket; no public object ACLs. |
| Cloud Functions | Gen 2, region `asia-south1`, timezone `Asia/Kolkata` for schedules. |
| App Check | reCAPTCHA v3 (web) before production. |
| App Hosting | Next.js backend. |
| Cloud Tasks | Queue `payroll-process` for batched runs. |

### Environment variables (client)

Copy `.env.example` to `.env.local`. Never put Admin SDK keys in Next.js public env.

### First Super Admin

1. Create the Auth user in Firebase Console (email/password).
2. Create `users/{uid}` in Firestore with `role: "superAdmin"` and `isActive: true`.
3. Optionally run the bootstrap callable **only when no users exist** (Phase 6 hardens this).

The login page **does not** auto-promote the first sign-in to admin.

### Deploy (later phases)

```bash
firebase login
firebase use <project-id>
firebase deploy --only firestore:rules,firestore:indexes,storage
firebase deploy --only functions
```

---

## 4. Database schema

All money fields: **paise (integer)**. Timestamps: Firestore `Timestamp`. Soft-delete via `status` / `archivedAt`. IDs are stable (never reuse).

### `users/{uid}`

| Field | Type | Notes |
|---|---|---|
| email, displayName | string | |
| role | enum | `superAdmin` \| `admin` \| `clientManager` \| `hrStaff` \| `payrollStaff` \| `viewer` |
| assignedClientIds | string[] | Empty = none; admins ignore this and see all |
| isActive | boolean | |
| mfaEnabled | boolean | |
| createdAt, updatedAt, createdBy | | |

### `clientCompanies/{clientId}`

Client code unique via `clientCodes/{code}` pointer. Fields: name, code, contactPerson, phone, email, address, contractStartDate, contractEndDate, billing details, status (`active` \| `inactive`), denormalized `activeEmployeeCount`, `employeeCount`.

### `employees/{employeeId}`

Stable ID. Unique `employeeCode` via `employeeCodes/{code}`. Current assignment denormalized: `currentClientId`, `currentClientName`. Sensitive fields (PAN, UAN, ESI, bank) are restricted by rules to payroll/admin roles.

### `employeeAssignments/{assignmentId}`

ID: `{employeeId}_{startDate}`. `clientId`, `startDate`, `endDate` (null = current). **Never overwrite** when transferring; end-date previous row, insert new.

### `salaryStructures/{structureId}`

Named structure, optional `clientId`, component definitions, `effectiveFrom`, `effectiveTo`, status.

### `employeeSalaryHistory/{id}`

Effective-dated assignment of a structure (or overrides) to an employee. Previous rows end-dated, never mutated after payroll use.

### `attendanceMonths/{id}`

ID: `{clientId}_{employeeId}_{yyyy-MM}`. Map `days: { "01": "P", ... }`. Totals: presentDays, absentDays, woDays, holidayDays, halfDays, payableDays (payableDays computed by **configured** treatment, not assumed). One employee-month per document (~31 codes).

### `payrollRuns/{runId}`

Period `yyyy-MM`, `clientId` or `ALL`, status (`draft` \| `processing` \| `validationRequired` \| `readyForReview` \| `finalized` \| `locked` \| `cancelled`), totals in paise, checkpoint fields for batched processing, `idempotencyKey`. Finalized/locked runs are immutable.

### `payrollEntries/{id}`

ID: `{runId}_{employeeId}`. Snapshot of inputs + calculation breakdown + net paise. Unique per employee+period via `payrollEntryKeys/{employeeId}_{yyyy-MM}` while active.

### `payrollAdjustments/{id}`

Post-finalization corrections; links to original entry; full audit.

### `payslips/{id}`

Generated from **finalized** entry snapshot only. Storage path private. Regeneration increments `generation` and writes audit.

### `payrollConfigurations/{id}` · `statutoryConfigurations/{id}`

Effective-dated PF/ESI/PT/TDS/LWF/rounding/attendance-treatment. History via new docs, not in-place overwrite of active rates.

### `attendanceCodeTreatments/{code}`

Maps P/A/WO/PH/NH/CO/HD → payable fraction and paid/unpaid. **CLIENT CONFIRMATION REQUIRED.**

### `dashboardLayouts/{uid}`

Widget list (type, title, order, size). User-customizable.

### `dashboardStats/current`

Read model: totals, period payroll rollup, attendance summary. Updated by Functions.

### `auditLogs/{id}`

Append-only. Client writes denied. Fields: userId, userEmail, action, module, recordId, clientId, timestamp, previousValue, newValue, reason.

### `importJobs/{id}` · `exportJobs/{id}`

Excel job status, validation errors, Storage paths of source backups.

Composite indexes: see `firestore.indexes.json`.

---

## 5. Security model (Phase 1 baseline → Phase 6 complete)

- Auth required for all app routes except `/login` and `/api/health`.
- Firestore: authenticated + `users/{uid}.isActive`. Admin roles for writes. Sensitive employee fields only `superAdmin`/`admin`/`payrollStaff`.
- `auditLogs` write: false (Admin SDK only).
- Storage: auth + path conventions (`payslips/{clientId}/{period}/{employeeId}.pdf`).
- App Check enforced in production.
- Client isolation: `clientManager` limited to `assignedClientIds`.

---

## 6. Payroll engine (Phase 4 — not implemented yet)

Trusted Functions only. Batches of employees with checkpoints. Idempotent retries. Duplicate period+employee rejected. Rounding from configuration. Unknown statutory formulas stay as **configurable placeholders** until Excel + client confirmation.

---

## 7. Unknown business rules (do not invent)

See `docs/BUSINESS_RULES.md`. No source Excel files are in this repository yet. Attendance codes, PF wage ceiling, ESI bands, PT slabs (state), TDS, LWF, overtime, and payable-day mapping must be confirmed before production payroll.
