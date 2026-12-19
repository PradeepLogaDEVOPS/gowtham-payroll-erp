'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  collection,
  getDocs,
  doc,
  setDoc,
  deleteDoc,
  addDoc,
  serverTimestamp,
  getFirestore,
  runTransaction,
} from '@/lib/local/firestore';
import { localStore } from '@/lib/local/store';
import type {
  DailyAttendanceRecord,
  AttendanceCorrection,
  AttendanceCode,
  UserRole,
} from '@/lib/types/domain';
import type { AttendanceCorrectionInput, ParsedAttendanceImportRow } from '@/lib/validations/attendance';
import { calculateAttendanceHours, calculateWorkingHours } from '@/lib/attendance/calculations';
import { canEditAttendance } from '@/lib/auth/roles';
import { invalidateDashboardStatsCache } from '@/lib/dashboard/cache';

const db = getFirestore();

interface AttendanceCacheEntry {
  records: DailyAttendanceRecord[];
  corrections: AttendanceCorrection[];
  timestamp: number;
}

const attendanceCache = new Map<string, AttendanceCacheEntry>();
const inFlightAttendanceRequests = new Map<
  string,
  Promise<{ records: DailyAttendanceRecord[]; corrections: AttendanceCorrection[] }>
>();
const CACHE_TTL_MS = 60000; // 60s cache (invalidated on mutations)

interface UseAttendanceReturn {
  dailyRecords: DailyAttendanceRecord[];
  corrections: AttendanceCorrection[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  saveDailyRecord: (
    record: Omit<DailyAttendanceRecord, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
    userEmail?: string,
    userRole?: UserRole
  ) => Promise<string>;
  deleteDailyRecord: (
    recordId: string,
    employeeId?: string,
    date?: string,
    userRole?: UserRole
  ) => Promise<boolean>;
  bulkSaveDailyRecords: (
    records: Omit<DailyAttendanceRecord, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>[],
    userEmail?: string,
    userRole?: UserRole
  ) => Promise<{ added: number; updated: number }>;
  correctAttendance: (
    correction: AttendanceCorrectionInput,
    userEmail?: string,
    userRole?: UserRole
  ) => Promise<void>;
  bulkImportRows: (
    validRows: ParsedAttendanceImportRow[],
    overwriteExisting: boolean,
    period?: string,
    userEmail?: string,
    userRole?: UserRole
  ) => Promise<{ imported: number; overwritten: number; skipped: number }>;
}

interface UseAttendanceOptions {
  clientId?: string;
  date?: string;
  month?: string;
  limit?: number;
  enabled?: boolean;
}

export function useAttendance(options?: UseAttendanceOptions): UseAttendanceReturn {
  const cacheKey = `${options?.clientId ?? 'all'}_${options?.date ?? ''}_${options?.month ?? ''}_${options?.limit ?? ''}`;
  const latestCacheKeyRef = useRef(cacheKey);
  latestCacheKeyRef.current = cacheKey;
  const initialCached = attendanceCache.get(cacheKey);

  const [dailyRecords, setDailyRecords] = useState<DailyAttendanceRecord[]>(() => {
    return initialCached ? initialCached.records : [];
  });
  const [corrections, setCorrections] = useState<AttendanceCorrection[]>(() => {
    return initialCached ? initialCached.corrections : [];
  });
  const [loading, setLoading] = useState(() => !initialCached);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const reqKey = cacheKey;
    const cached = attendanceCache.get(reqKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      if (latestCacheKeyRef.current === reqKey) {
        setDailyRecords(cached.records);
        setCorrections(cached.corrections);
        setLoading(false);
      }
      return;
    }

    // Clear stale records immediately when switching company/month/date so old data is never shown
    if (latestCacheKeyRef.current === reqKey) {
      setDailyRecords([]);
      setCorrections([]);
    }

    // Check if duplicate request is in flight
    const pending = inFlightAttendanceRequests.get(reqKey);
    if (pending) {
      try {
        const res = await pending;
        if (latestCacheKeyRef.current === reqKey) {
          setDailyRecords(res.records);
          setCorrections(res.corrections);
        }
      } catch (err) {
        if (latestCacheKeyRef.current === reqKey) {
          setError(err instanceof Error ? err.message : 'Failed to fetch attendance');
        }
      } finally {
        if (latestCacheKeyRef.current === reqKey) {
          setLoading(false);
        }
      }
      return;
    }

    setLoading(true);
    setError(null);

    const fetchPromise = (async () => {
      let fetchedRecords: DailyAttendanceRecord[] = [];
      let sqliteFetched = false;
      try {
        const params = new URLSearchParams();
        if (options?.clientId && options.clientId !== 'all') params.set('clientId', options.clientId);
        if (options?.date) params.set('date', options.date);
        if (options?.month) params.set('month', options.month);
        if (options?.limit) params.set('limit', String(options.limit));
        const qs = params.toString() ? `?${params.toString()}` : '';

        const res = await fetch(`/api/v1/attendance${qs}`);
        if (res.ok) {
          const data = await res.json();
          if (data.ok && Array.isArray(data.records)) {
            fetchedRecords = data.records.map((r: any) => ({
              id: r.id,
              employeeId: r.employee_id,
              employeeCode: r.employee_code || r.employee_id,
              employeeName: r.employee_name || 'Employee',
              companyId: r.client_id,
              companyName: r.client_name || 'Client',
              department: r.department || 'Operations',
              designation: r.designation || 'Staff',
              location: r.work_location || '',
              date: r.date,
              status: r.status,
              inTime: r.in_time || undefined,
              outTime: r.out_time || undefined,
              isNextDay: Boolean(r.is_next_day),
              breakMinutes: r.break_minutes || 0,
              shift: r.shift || 'General',
              workingHours: r.working_hours || 0,
              regularHours: r.regular_hours !== undefined ? r.regular_hours : Math.min(r.working_hours || 0, 8.0),
              otHours: r.ot_hours || 0,
              approvedOtHours: r.approved_ot_hours !== undefined ? r.approved_ot_hours : (r.ot_hours || 0),
              remarks: r.remarks || '',
              createdAt: r.created_at as any,
              updatedAt: r.updated_at as any,
              createdBy: 'system',
              updatedBy: 'system',
            }));

            fetchedRecords.sort((a, b) => {
              const dateComp = b.date.localeCompare(a.date);
              if (dateComp !== 0) return dateComp;
              return a.employeeCode.localeCompare(b.employeeCode);
            });
            sqliteFetched = true;
          }
        }
        if (!res.ok) {
          const errJson = await res.json().catch(() => null);
          throw new Error(errJson?.error || `Failed to load attendance (${res.status})`);
        }
      } catch (err) {
        throw err instanceof Error ? err : new Error('Failed to load attendance');
      }

      // Corrections
      const corrSnap = await getDocs(collection(db, 'attendanceCorrections'));
      const corrs = corrSnap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      })) as AttendanceCorrection[];

      corrs.sort((a, b) => {
        const timeA = new Date(a.changedAt || 0).getTime();
        const timeB = new Date(b.changedAt || 0).getTime();
        return timeB - timeA;
      });

      return { records: fetchedRecords, corrections: corrs };
    })();

    inFlightAttendanceRequests.set(cacheKey, fetchPromise);

    try {
      const result = await fetchPromise;
      attendanceCache.set(cacheKey, { ...result, timestamp: Date.now() });
      if (latestCacheKeyRef.current === cacheKey) {
        setDailyRecords(result.records);
        setCorrections(result.corrections);
      }
    } catch (err) {
      if (latestCacheKeyRef.current === cacheKey) {
        setError(err instanceof Error ? err.message : 'Failed to fetch attendance data');
      }
    } finally {
      inFlightAttendanceRequests.delete(cacheKey);
      if (latestCacheKeyRef.current === cacheKey) {
        setLoading(false);
      }
    }
  }, [cacheKey, options?.clientId, options?.date, options?.month, options?.limit]);

  const enabled = options?.enabled ?? true;
  useEffect(() => {
    if (!enabled) return;
    refresh();
  }, [refresh, enabled]);

  const saveDailyRecord = useCallback(
    async (
      record: Omit<DailyAttendanceRecord, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
      userEmail = 'admin@gowtham.local',
      userRole: UserRole = 'superAdmin'
    ): Promise<string> => {
      if (!canEditAttendance(userRole)) {
        throw new Error(
          `Unauthorized: User role '${userRole}' does not have permission to record or change attendance.`
        );
      }

      const { netWorkingHours, regularHours, otHours, isNextDay, breakMinutes } = calculateAttendanceHours({
        inTime: record.inTime,
        outTime: record.outTime,
        breakDuration: record.breakMinutes,
        status: record.status,
        isNextDay: record.isNextDay,
      });

      const workingHours =
        record.workingHours !== undefined && record.workingHours !== null
          ? record.workingHours
          : netWorkingHours;
      const finalRegularHours =
        record.regularHours !== undefined && record.regularHours !== null
          ? record.regularHours
          : regularHours;
      const finalOtHours =
        record.otHours !== undefined && record.otHours !== null
          ? Number(record.otHours)
          : otHours;
      const finalApprovedOtHours =
        record.approvedOtHours !== undefined && record.approvedOtHours !== null
          ? Number(record.approvedOtHours)
          : finalOtHours;
      const finalBreakMinutes = record.breakMinutes ?? breakMinutes;
      const finalShift = record.shift || 'General';
      const finalIsNextDay = record.isNextDay ?? isNextDay;

      const recordId = `att_${record.employeeId}_${record.date.replace(/-/g, '')}`;

      // Persist to SQLite backend API
      try {
        await fetch('/api/v1/attendance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            employeeId: record.employeeId,
            clientId: record.companyId,
            date: record.date,
            status: record.status,
            inTime: record.inTime || null,
            outTime: record.outTime || null,
            isNextDay: finalIsNextDay,
            breakMinutes: finalBreakMinutes,
            shift: finalShift,
            workingHours,
            regularHours: finalRegularHours,
            otHours: finalOtHours,
            approvedOtHours: finalApprovedOtHours,
            remarks: record.remarks || null,
          }),
        });
      } catch (e) {
        console.warn('Could not post to /api/v1/attendance:', e);
      }

      // Persist to local store for instant UI sync
      const recordRef = doc(db, 'dailyAttendance', recordId);
      const payload: DailyAttendanceRecord = {
        ...record,
        id: recordId,
        isNextDay: finalIsNextDay,
        breakMinutes: finalBreakMinutes,
        shift: finalShift,
        workingHours,
        regularHours: finalRegularHours,
        otHours: finalOtHours,
        approvedOtHours: finalApprovedOtHours,
        createdAt: serverTimestamp() as any,
        updatedAt: serverTimestamp() as any,
        createdBy: userEmail,
        updatedBy: userEmail,
      };

      await setDoc(recordRef, payload, { merge: true });
      attendanceCache.clear();
      invalidateDashboardStatsCache();
      await refresh();
      return recordId;
    },
    [refresh]
  );

  const deleteDailyRecord = useCallback(
    async (
      recordId: string,
      employeeId?: string,
      date?: string,
      userRole: UserRole = 'superAdmin'
    ): Promise<boolean> => {
      if (!canEditAttendance(userRole)) {
        throw new Error(
          `Unauthorized: User role '${userRole}' does not have permission to delete attendance.`
        );
      }

      // Attempt to delete via backend SQLite API
      try {
        let url = `/api/v1/attendance?`;
        if (employeeId && date) {
          url += `employeeId=${encodeURIComponent(employeeId)}&date=${encodeURIComponent(date)}`;
        } else {
          url += `id=${encodeURIComponent(recordId)}`;
        }
        await fetch(url, { method: 'DELETE' });
      } catch (e) {
        console.warn('Could not delete from /api/v1/attendance:', e);
      }

      // Also delete from local store
      const docId = (employeeId && date)
        ? `att_${employeeId}_${date.replace(/-/g, '')}`
        : recordId;
      await deleteDoc(doc(db, 'dailyAttendance', docId));

      attendanceCache.clear();
      invalidateDashboardStatsCache();
      await refresh();
      return true;
    },
    [refresh]
  );

  const bulkSaveDailyRecords = useCallback(
    async (
      records: Omit<DailyAttendanceRecord, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>[],
      userEmail = 'admin@gowtham.local',
      userRole: UserRole = 'superAdmin'
    ): Promise<{ added: number; updated: number }> => {
      if (!canEditAttendance(userRole)) {
        throw new Error(
          `Unauthorized: User role '${userRole}' does not have permission to record or change attendance.`
        );
      }

      // Prepare bulk payload for SQLite API
      const apiPayload = records.map((rec) => {
        const { netWorkingHours, regularHours, otHours, isNextDay, breakMinutes } = calculateAttendanceHours({
          inTime: rec.inTime,
          outTime: rec.outTime,
          breakDuration: rec.breakMinutes,
          status: rec.status,
          isNextDay: rec.isNextDay,
        });
        const workingHours =
          rec.workingHours !== undefined && rec.workingHours !== null
            ? rec.workingHours
            : netWorkingHours;
        const regHours =
          rec.regularHours !== undefined && rec.regularHours !== null
            ? rec.regularHours
            : regularHours;
        const oHours =
          rec.otHours !== undefined && rec.otHours !== null
            ? Number(rec.otHours)
            : otHours;
        const appOt =
          rec.approvedOtHours !== undefined && rec.approvedOtHours !== null
            ? Number(rec.approvedOtHours)
            : oHours;

        return {
          employeeId: rec.employeeId,
          clientId: rec.companyId,
          date: rec.date,
          status: rec.status,
          inTime: rec.inTime || null,
          outTime: rec.outTime || null,
          isNextDay: rec.isNextDay ?? isNextDay,
          breakMinutes: rec.breakMinutes ?? breakMinutes,
          shift: rec.shift || 'General',
          workingHours,
          regularHours: regHours,
          otHours: oHours,
          approvedOtHours: appOt,
          remarks: rec.remarks || null,
        };
      });

      try {
        await fetch('/api/v1/attendance/bulk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ records: apiPayload }),
        });
      } catch (e) {
        console.warn('Could not bulk post to /api/v1/attendance/bulk:', e);
      }

      // Also save to local store
      let added = 0;
      let updated = 0;
      const existingMap = new Map<string, DailyAttendanceRecord>();
      for (const r of dailyRecords) {
        existingMap.set(`${r.employeeId}|${r.date}`, r);
      }

      await runTransaction(db, async (tx) => {
        for (const rec of records) {
          const recordId = `att_${rec.employeeId}_${rec.date.replace(/-/g, '')}`;
          const recordRef = doc(db, 'dailyAttendance', recordId);
          const exists = existingMap.has(`${rec.employeeId}|${rec.date}`);

          const { netWorkingHours, regularHours, otHours, isNextDay, breakMinutes } = calculateAttendanceHours({
            inTime: rec.inTime,
            outTime: rec.outTime,
            breakDuration: rec.breakMinutes,
            status: rec.status,
            isNextDay: rec.isNextDay,
          });

          const workingHours =
            rec.workingHours !== undefined && rec.workingHours !== null
              ? rec.workingHours
              : netWorkingHours;
          const regHours =
            rec.regularHours !== undefined && rec.regularHours !== null
              ? rec.regularHours
              : regularHours;
          const oHours =
            rec.otHours !== undefined && rec.otHours !== null
              ? Number(rec.otHours)
              : otHours;
          const appOt =
            rec.approvedOtHours !== undefined && rec.approvedOtHours !== null
              ? Number(rec.approvedOtHours)
              : oHours;

          const payload: DailyAttendanceRecord = {
            ...rec,
            id: recordId,
            isNextDay: rec.isNextDay ?? isNextDay,
            breakMinutes: rec.breakMinutes ?? breakMinutes,
            shift: rec.shift || 'General',
            workingHours,
            regularHours: regHours,
            otHours: oHours,
            approvedOtHours: appOt,
            createdAt: exists
              ? existingMap.get(`${rec.employeeId}|${rec.date}`)?.createdAt || null
              : (serverTimestamp() as any),
            updatedAt: serverTimestamp() as any,
            createdBy: exists
              ? existingMap.get(`${rec.employeeId}|${rec.date}`)?.createdBy || userEmail
              : userEmail,
            updatedBy: userEmail,
          };

          tx.set(recordRef, payload, { merge: true });
          if (exists) updated += 1;
          else added += 1;
        }
      });

      attendanceCache.clear();
      invalidateDashboardStatsCache();
      await refresh();
      return { added, updated };
    },
    [dailyRecords, refresh]
  );

  const correctAttendance = useCallback(
    async (
      correction: AttendanceCorrectionInput,
      userEmail = 'admin@gowtham.local',
      userRole: UserRole = 'superAdmin'
    ): Promise<void> => {
      if (!canEditAttendance(userRole)) {
        throw new Error(
          `Unauthorized: User role '${userRole}' does not have permission to correct attendance records.`
        );
      }

      if (!correction.reason || correction.reason.trim().length < 5) {
        throw new Error('Correction reason is mandatory (minimum 5 characters).');
      }

      const { netWorkingHours, regularHours, otHours, isNextDay, breakMinutes } = calculateAttendanceHours({
        inTime: correction.newInTime,
        outTime: correction.newOutTime,
        breakDuration: correction.newBreakMinutes,
        status: correction.newStatus,
        isNextDay: correction.newIsNextDay,
      });

      const newWorkingHours = correction.newWorkingHours ?? netWorkingHours;
      const newRegularHours = correction.newRegularHours ?? regularHours;
      const newOtHours = correction.newOtHours ?? otHours;
      const newApprovedOtHours = correction.newApprovedOtHours ?? newOtHours;
      const newBreakMinutes = correction.newBreakMinutes ?? breakMinutes;
      const newShift = correction.newShift || 'General';
      const finalIsNextDay = correction.newIsNextDay ?? isNextDay;

      // 1. Update SQLite backend API
      try {
        await fetch('/api/v1/attendance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            employeeId: correction.employeeId,
            clientId: correction.companyId,
            date: correction.date,
            status: correction.newStatus,
            inTime: correction.newInTime || null,
            outTime: correction.newOutTime || null,
            isNextDay: finalIsNextDay,
            breakMinutes: newBreakMinutes,
            shift: newShift,
            workingHours: newWorkingHours,
            regularHours: newRegularHours,
            otHours: newOtHours,
            approvedOtHours: newApprovedOtHours,
            remarks: correction.reason.trim(),
          }),
        });
      } catch (e) {
        console.warn('Could not post correction to /api/v1/attendance:', e);
      }

      // 2. Update dailyAttendance record in local store
      const attendanceRef = doc(db, 'dailyAttendance', correction.attendanceId);
      const updatePayload: Partial<DailyAttendanceRecord> = {
        status: correction.newStatus,
        inTime: correction.newInTime || undefined,
        outTime: correction.newOutTime || undefined,
        isNextDay: finalIsNextDay,
        breakMinutes: newBreakMinutes,
        shift: newShift,
        workingHours: newWorkingHours,
        regularHours: newRegularHours,
        otHours: newOtHours,
        approvedOtHours: newApprovedOtHours,
        updatedAt: serverTimestamp() as any,
        updatedBy: userEmail,
      };

      await setDoc(attendanceRef, updatePayload, { merge: true });

      // 3. Add to attendanceCorrections
      const corrRef = collection(db, 'attendanceCorrections');
      const corrPayload: Omit<AttendanceCorrection, 'id'> = {
        attendanceId: correction.attendanceId,
        employeeId: correction.employeeId,
        employeeCode: correction.employeeCode,
        employeeName: correction.employeeName,
        companyId: correction.companyId,
        companyName: correction.companyName,
        date: correction.date,
        oldStatus: correction.oldStatus,
        newStatus: correction.newStatus,
        oldInTime: correction.oldInTime,
        newInTime: correction.newInTime,
        oldOutTime: correction.oldOutTime,
        newOutTime: correction.newOutTime,
        oldIsNextDay: correction.oldIsNextDay,
        newIsNextDay: finalIsNextDay,
        oldBreakMinutes: correction.oldBreakMinutes,
        newBreakMinutes,
        oldShift: correction.oldShift,
        newShift,
        oldWorkingHours: correction.oldWorkingHours,
        newWorkingHours,
        oldRegularHours: correction.oldRegularHours,
        newRegularHours,
        oldOtHours: correction.oldOtHours,
        newOtHours,
        oldApprovedOtHours: correction.oldApprovedOtHours,
        newApprovedOtHours,
        reason: correction.reason.trim(),
        changedBy: userEmail,
        changedAt: new Date().toISOString(),
        createdAt: serverTimestamp() as any,
        updatedAt: serverTimestamp() as any,
        createdBy: userEmail,
        updatedBy: userEmail,
      };

      await addDoc(corrRef, corrPayload);
      attendanceCache.clear();
      invalidateDashboardStatsCache();
      await refresh();
    },
    [refresh]
  );

  const bulkImportRows = useCallback(
    async (
      validRows: ParsedAttendanceImportRow[],
      overwriteExisting: boolean,
      period?: string,
      userEmail = 'admin@gowtham.local',
      userRole: UserRole = 'superAdmin'
    ): Promise<{ imported: number; overwritten: number; skipped: number }> => {
      if (!canEditAttendance(userRole)) {
        throw new Error(
          `Unauthorized: User role '${userRole}' does not have permission to import attendance.`
        );
      }

      // Call backend API in controlled chunks of 500
      try {
        const rowsPayload = validRows.map((r) => ({
          employeeId: r.matchedEmployeeId || r.employeeCode,
          employeeCode: r.employeeCode,
          employeeName: r.employeeName,
          companyId: r.matchedCompanyId,
          companyName: r.companyName,
          date: r.attendanceDate,
          status: r.status,
          inTime: r.inTime || null,
          outTime: r.outTime || null,
          isNextDay: Boolean(r.isNextDay),
          breakDuration: r.breakDuration || '',
          breakMinutes: r.breakMinutes || 0,
          shift: r.shift || 'General',
          workingHours: r.workingHours || 0,
          regularHours: r.regularHours !== undefined ? r.regularHours : Math.min(r.workingHours || 0, 8.0),
          otHours: r.otHours || 0,
          approvedOtHours: r.approvedOtHours !== undefined ? r.approvedOtHours : (r.otHours || 0),
          remarks: r.remarks || null,
        }));

        const CHUNK_SIZE = 500;
        for (let i = 0; i < rowsPayload.length; i += CHUNK_SIZE) {
          const chunk = rowsPayload.slice(i, i + CHUNK_SIZE);
          const res = await fetch('/api/v1/attendance/import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              clientId: options?.clientId || 'all',
              period: period || chunk[0]?.date?.slice(0, 7) || options?.month,
              rows: chunk,
              commit: true,
              overwriteExisting,
            }),
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || `Failed to import attendance (HTTP ${res.status})`);
          }
        }
      } catch (e) {
        console.error('Error posting to /api/v1/attendance/import:', e);
        throw e;
      }

      let imported = 0;
      let overwritten = 0;
      let skipped = 0;

      const existingMap = new Map<string, DailyAttendanceRecord>();
      for (const r of dailyRecords) {
        existingMap.set(`${r.employeeCode.toUpperCase()}|${r.date}`, r);
      }

      const batchItems: Array<{ id: string; data: DailyAttendanceRecord; merge: boolean }> = [];

      for (let idx = 0; idx < validRows.length; idx++) {
        const row = validRows[idx];
        const key = `${row.employeeCode.toUpperCase()}|${row.attendanceDate}`;
        const existingRec = existingMap.get(key);

        if (existingRec && !overwriteExisting) {
          skipped += 1;
          continue;
        }

        const employeeId = row.matchedEmployeeId || `emp_${row.employeeCode}`;
        const recordId = `att_${employeeId}_${row.attendanceDate.replace(/-/g, '')}`;

        const { netWorkingHours, regularHours, otHours, isNextDay } = calculateAttendanceHours({
          inTime: row.inTime,
          outTime: row.outTime,
          breakDuration: row.breakMinutes,
          status: row.status,
          isNextDay: row.isNextDay,
        });

        const workingHours = row.workingHours !== undefined ? row.workingHours : netWorkingHours;
        const regHours = row.regularHours !== undefined ? row.regularHours : regularHours;
        const calcOt = row.otHours !== undefined ? row.otHours : otHours;
        const appOt = row.approvedOtHours !== undefined ? row.approvedOtHours : (row.otHours || calcOt);

        const payload: DailyAttendanceRecord = {
          id: recordId,
          slNo: row.slNo,
          employeeId,
          employeeCode: row.employeeCode,
          oldCode: row.oldCode,
          employeeName: row.employeeName,
          companyId: row.matchedCompanyId || 'general',
          companyName: row.companyName,
          department: 'Operations',
          designation: 'Staff',
          date: row.attendanceDate,
          status: row.status,
          inTime: row.inTime,
          outTime: row.outTime,
          isNextDay: row.isNextDay ?? isNextDay,
          breakMinutes: row.breakMinutes || 0,
          shift: row.shift || 'General',
          workingHours,
          regularHours: regHours,
          otHours: calcOt,
          approvedOtHours: appOt,
          remarks: row.remarks,
          createdAt: existingRec ? existingRec.createdAt : (serverTimestamp() as any),
          updatedAt: serverTimestamp() as any,
          createdBy: existingRec ? existingRec.createdBy : userEmail,
          updatedBy: userEmail,
        };

        batchItems.push({ id: recordId, data: payload, merge: true });

        if (existingRec) {
          overwritten += 1;
        } else {
          imported += 1;
        }

        // Yield to browser UI thread every 500 records
        if (idx > 0 && idx % 500 === 0) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }

      // Persist in single ultra-fast batch to local store
      if (batchItems.length > 0) {
        localStore.setBatchDocs('dailyAttendance', batchItems);
      }

      attendanceCache.clear();
      invalidateDashboardStatsCache();
      await refresh();
      return { imported, overwritten, skipped };
    },
    [dailyRecords, options?.clientId, refresh]
  );

  return {
    dailyRecords,
    corrections,
    loading,
    error,
    refresh,
    saveDailyRecord,
    deleteDailyRecord,
    bulkSaveDailyRecords,
    correctAttendance,
    bulkImportRows,
  };
}
