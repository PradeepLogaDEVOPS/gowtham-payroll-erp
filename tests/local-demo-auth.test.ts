import { describe, expect, it } from 'vitest';
import {
  signInWithEmailAndPassword,
  getAuth,
  LOCAL_DEMO_CREDENTIALS,
} from '../lib/local/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  query,
  where,
  runTransaction,
} from '../lib/local/firestore';

describe('Local Demo Admin Authentication & Store', () => {
  it('has configured demo credentials matching requirement', () => {
    expect(LOCAL_DEMO_CREDENTIALS.email).toBe('admin@gowtham.local');
    expect(LOCAL_DEMO_CREDENTIALS.password).toBe('Gowtham@123');
  });

  it('authenticates demo admin with correct credentials', async () => {
    const auth = getAuth();
    const cred = await signInWithEmailAndPassword(
      auth,
      'admin@gowtham.local',
      'Gowtham@123'
    );

    expect(cred.user).toBeDefined();
    expect(cred.user.email).toBe('admin@gowtham.local');
    expect(cred.user.uid).toBe('admin-local');

    const db = getFirestore();
    const userDocSnap = await getDoc(doc(db, 'users', cred.user.uid));
    expect(userDocSnap.exists()).toBe(true);

    const userData = userDocSnap.data();
    expect(userData?.role).toBe('superAdmin');
    expect(userData?.isActive).toBe(true);
  });

  it('rejects incorrect password', async () => {
    const auth = getAuth();
    await expect(
      signInWithEmailAndPassword(auth, 'admin@gowtham.local', 'WrongPassword!123')
    ).rejects.toThrow('Incorrect email or password.');
  });

  it('rejects incorrect email', async () => {
    const auth = getAuth();
    await expect(
      signInWithEmailAndPassword(auth, 'hacker@unknown.local', 'Gowtham@123')
    ).rejects.toThrow('Incorrect email or password.');
  });

  it('verifies local database starts with a fresh empty state for manual data entry', async () => {
    const db = getFirestore();
    const clientsSnap = await getDocs(collection(db, 'clientCompanies'));
    expect(clientsSnap.empty).toBe(true);
    expect(clientsSnap.size).toBe(0);

    const empSnap = await getDocs(collection(db, 'employees'));
    expect(empSnap.empty).toBe(true);
    expect(empSnap.size).toBe(0);

    const attSnap = await getDocs(collection(db, 'dailyAttendance'));
    expect(attSnap.empty).toBe(true);
    expect(attSnap.size).toBe(0);

    const payrollSnap = await getDocs(collection(db, 'payrollRuns'));
    expect(payrollSnap.empty).toBe(true);
    expect(payrollSnap.size).toBe(0);
  });

  it('supports adding and querying new documents in local store', async () => {
    const db = getFirestore();
    const testDoc = {
      name: '[DEMO] Test New Client',
      code: 'DEMO-NEW-99',
      status: 'active',
      activeEmployeeCount: 0,
    };

    const docRef = await addDoc(collection(db, 'clientCompanies'), testDoc);
    expect(docRef.id).toBeDefined();

    const fetched = await getDoc(doc(db, 'clientCompanies', docRef.id));
    expect(fetched.exists()).toBe(true);
    expect(fetched.data()?.name).toBe('[DEMO] Test New Client');
  });

  it('supports atomic transactions in local store', async () => {
    const db = getFirestore();
    const counterRef = doc(db, '_counters', 'testCounter');

    const nextVal = await runTransaction(db, async (tx) => {
      const snap = await tx.get(counterRef);
      const current = snap.exists() ? (snap.data()?.value as number) : 0;
      const next = current + 1;
      tx.set(counterRef, { value: next }, { merge: true });
      return next;
    });

    expect(nextVal).toBe(1);
  });
});
