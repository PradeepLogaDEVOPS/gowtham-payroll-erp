import { describe, it, expect, beforeEach } from 'vitest';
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
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
} from '../lib/local/firestore';
import { localStore } from '../lib/local/store';

describe('Local Database Reset & Manual CRUD Verification', () => {
  beforeEach(() => {
    localStore.resetStore();
  });

  it('1. Fresh State: Confirms all business collections are completely empty (0 records)', async () => {
    const db = getFirestore();

    const [clients, employees, attendance, corrections, payrollRuns, auditLogs] = await Promise.all([
      getDocs(collection(db, 'clientCompanies')),
      getDocs(collection(db, 'employees')),
      getDocs(collection(db, 'dailyAttendance')),
      getDocs(collection(db, 'attendanceCorrections')),
      getDocs(collection(db, 'payrollRuns')),
      getDocs(collection(db, 'auditLogs')),
    ]);

    expect(clients.size).toBe(0);
    expect(employees.size).toBe(0);
    expect(attendance.size).toBe(0);
    expect(corrections.size).toBe(0);
    expect(payrollRuns.size).toBe(0);
    expect(auditLogs.size).toBe(0);
  });

  it('2. Admin Account: Confirms Admin login credentials remain intact and functional', async () => {
    const auth = getAuth();
    expect(LOCAL_DEMO_CREDENTIALS.email).toBe('admin@gowtham.local');
    expect(LOCAL_DEMO_CREDENTIALS.password).toBe('Gowtham@123');

    const cred = await signInWithEmailAndPassword(
      auth,
      'admin@gowtham.local',
      'Gowtham@123'
    );
    expect(cred.user).toBeDefined();
    expect(cred.user.email).toBe('admin@gowtham.local');
    expect(cred.user.uid).toBe('admin-local');

    const db = getFirestore();
    const adminDoc = await getDoc(doc(db, 'users', 'admin-local'));
    expect(adminDoc.exists()).toBe(true);
    expect(adminDoc.data()?.role).toBe('superAdmin');
  });

  it('3. Manual CRUD: Confirms manual creation, editing, and deletion of business records', async () => {
    const db = getFirestore();

    // CREATE CLIENT
    const clientRef = await addDoc(collection(db, 'clientCompanies'), {
      name: 'Custom Precision Engineering',
      code: 'CPE-01',
      status: 'active',
      activeEmployeeCount: 0,
      contactPerson: 'K. Raman',
      phone: '9840112233',
    });
    expect(clientRef.id).toBeDefined();

    let fetchedClient = await getDoc(doc(db, 'clientCompanies', clientRef.id));
    expect(fetchedClient.exists()).toBe(true);
    expect(fetchedClient.data()?.name).toBe('Custom Precision Engineering');

    // CREATE EMPLOYEE
    const empRef = await addDoc(collection(db, 'employees'), {
      name: 'R. Rajesh',
      employeeCode: 'EMP-00001',
      currentClientId: clientRef.id,
      currentClientName: 'Custom Precision Engineering',
      status: 'active',
      department: 'Production',
      designation: 'Machinist',
    });
    expect(empRef.id).toBeDefined();

    // CREATE ATTENDANCE
    const attId = `att_${empRef.id}_20261101`;
    await setDoc(doc(db, 'dailyAttendance', attId), {
      employeeId: empRef.id,
      employeeCode: 'EMP-00001',
      employeeName: 'R. Rajesh',
      companyId: clientRef.id,
      companyName: 'Custom Precision Engineering',
      attendanceDate: '2026-11-01',
      attendanceStatus: 'P',
      inTime: '09:00',
      outTime: '18:00',
      workingHours: 9,
      otHours: 0,
    });

    const fetchedAtt = await getDoc(doc(db, 'dailyAttendance', attId));
    expect(fetchedAtt.exists()).toBe(true);
    expect(fetchedAtt.data()?.attendanceStatus).toBe('P');

    // UPDATE / EDIT ATTENDANCE
    await updateDoc(doc(db, 'dailyAttendance', attId), {
      attendanceStatus: 'HD',
      outTime: '13:30',
      workingHours: 4.5,
      remarks: 'Half day approved',
    });

    const updatedAtt = await getDoc(doc(db, 'dailyAttendance', attId));
    expect(updatedAtt.data()?.attendanceStatus).toBe('HD');
    expect(updatedAtt.data()?.workingHours).toBe(4.5);

    // DELETE ATTENDANCE & EMPLOYEE & CLIENT
    await deleteDoc(doc(db, 'dailyAttendance', attId));
    await deleteDoc(doc(db, 'employees', empRef.id));
    await deleteDoc(doc(db, 'clientCompanies', clientRef.id));

    expect((await getDoc(doc(db, 'dailyAttendance', attId))).exists()).toBe(false);
    expect((await getDoc(doc(db, 'employees', empRef.id))).exists()).toBe(false);
    expect((await getDoc(doc(db, 'clientCompanies', clientRef.id))).exists()).toBe(false);
  });

  it('4. Reinitialization Persistence: Confirms database does not re-seed sample records on reload', async () => {
    // Resetting or reloading the store must leave business collections empty
    localStore.resetStore();

    const db = getFirestore();
    const clientsSnap = await getDocs(collection(db, 'clientCompanies'));
    const empSnap = await getDocs(collection(db, 'employees'));
    const attSnap = await getDocs(collection(db, 'dailyAttendance'));

    expect(clientsSnap.empty).toBe(true);
    expect(empSnap.empty).toBe(true);
    expect(attSnap.empty).toBe(true);
  });
});
