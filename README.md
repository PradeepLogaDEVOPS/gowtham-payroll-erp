# Qelanto Payroll ERP — Gowtham Enterprises

Multi-client facility management and manpower payroll ERP. Firebase is the backend (Auth, Firestore, Functions, Storage, App Check, App Hosting). Timezone: **Asia/Kolkata**.

This is **Phase 1**. Payroll calculations, Excel migration, and production capacity claims are not complete. See `docs/ARCHITECTURE.md`, `docs/PHASES.md`, and `docs/BUSINESS_RULES.md`.

## Stack

Next.js App Router, React, TypeScript, Tailwind CSS, shadcn/ui, TanStack Table, React Hook Form, Zod, Firebase.

## Setup

1. Copy `.env.example` to `.env.local` and paste Firebase web app keys.
2. In Firebase Console: enable Email/Password Auth and Firestore (`asia-south1`).
3. Create an Auth user, then a Firestore document `users/{uid}`:

```json
{
  "uid": "<auth uid>",
  "email": "admin@gowthamenterprises.com",
  "displayName": "Super Admin",
  "role": "superAdmin",
  "assignedClientIds": [],
  "isActive": true,
  "mfaEnabled": false
}
```

4. Deploy rules: `firebase deploy --only firestore:rules,firestore:indexes,storage`
5. `npm install` and `npm run dev`
6. Open `/login`

Do not put Admin SDK credentials in the Next.js app.

## Scripts

- `npm run dev` — local app
- `npm run build` — production build
- `npm test` — Vitest
- `npm run test:e2e` — Playwright (after `npx playwright install`)

## Excel source files

Place operational Excel workbooks in a secure folder and share them before Phase 3–4. They are not in this repo yet. Import jobs will store originals in private Cloud Storage.
