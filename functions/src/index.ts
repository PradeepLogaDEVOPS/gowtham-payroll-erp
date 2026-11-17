import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { setGlobalOptions } from 'firebase-functions/v2';

initializeApp();
setGlobalOptions({ region: 'asia-south1', timeoutSeconds: 60, memory: '256MiB' });

const db = getFirestore();

/**
 * Health check. Payroll calculation, payslips, imports, and audit writes
 * will be added in later phases — never in the Next.js client.
 */
export const health = onCall(async () => {
  return { ok: true, service: 'qelanto-payroll-functions', tz: 'Asia/Kolkata' };
});

/**
 * Creates the first Super Admin Firestore profile. Fails if any user already exists.
 * The Auth user must already exist; pass their uid. Call only during initial setup.
 */
export const bootstrapSuperAdmin = onCall(async (request) => {
  const uid = request.data?.uid as string | undefined;
  const email = request.data?.email as string | undefined;
  const displayName = (request.data?.displayName as string | undefined) || 'Super Admin';

  if (!uid || !email) {
    throw new HttpsError('invalid-argument', 'uid and email are required');
  }

  const existing = await db.collection('users').limit(1).get();
  if (!existing.empty) {
    throw new HttpsError('failed-precondition', 'Users already exist. Bootstrap is disabled.');
  }

  await db.doc(`users/${uid}`).set({
    uid,
    email,
    displayName,
    role: 'superAdmin',
    assignedClientIds: [],
    isActive: true,
    mfaEnabled: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    createdBy: uid,
    updatedBy: uid,
  });

  return { ok: true };
});
