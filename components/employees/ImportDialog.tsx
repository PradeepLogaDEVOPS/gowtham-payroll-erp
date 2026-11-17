'use client';

import { useRef, useState } from 'react';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { useAuth } from '@/lib/hooks/useAuth';
import {
  generateEmployeeTemplate,
  parseEmployeeImportFile,
} from '@/lib/excel/employeeImport';
import { getNextEmployeeCode } from '@/lib/supabase/counters';
import type { ClientCompany } from '@/lib/types/domain';
import type { ParsedImportRow, RowImportError } from '@/lib/validations/import';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/use-toast';
import {
  Upload,
  Download,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  FileSpreadsheet,
} from 'lucide-react';

interface ImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clients: ClientCompany[];
  onImported?: () => void;
}

type ImportState = 'idle' | 'parsing' | 'previewing' | 'importing' | 'done';

export function ImportDialog({ open, onOpenChange, clients, onImported }: ImportDialogProps) {
  const { user } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<ImportState>('idle');
  const [fileName, setFileName] = useState('');
  const [valid, setValid] = useState<ParsedImportRow[]>([]);
  const [errors, setErrors] = useState<RowImportError[]>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [importedCount, setImportedCount] = useState(0);
  const [importErrors, setImportErrors] = useState<string[]>([]);

  function reset() {
    setState('idle');
    setFileName('');
    setValid([]);
    setErrors([]);
    setTotalRows(0);
    setImportedCount(0);
    setImportErrors([]);
  }

  async function handleFile(file: File) {
    setFileName(file.name);
    setState('parsing');
    try {
      const result = await parseEmployeeImportFile(file);
      setValid(result.valid);
      setErrors(result.errors);
      setTotalRows(result.totalRows);
      setState('previewing');
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Parse error',
        description: err instanceof Error ? err.message : 'Could not read the file.',
      });
      setState('idle');
    }
  }

  async function handleImport() {
    if (!user || valid.length === 0) return;
    setState('importing');
    const errs: string[] = [];
    let count = 0;

    // Build client lookup by code and name
    const clientLookup: Record<string, { id: string; name: string }> = {};
    for (const c of clients) {
      if (c.code) clientLookup[c.code.toUpperCase()] = { id: c.id, name: c.name };
      if (c.name) clientLookup[c.name.toLowerCase()] = { id: c.id, name: c.name };
    }

    // Pre-load all existing codes to eliminate duplicate codes during bulk import
    const supabase = getSupabaseBrowserClient();
    const existingCodes = new Set<string>();
    try {
      const { data: empList } = await supabase.from('employees').select('employee_code');
      if (empList) {
        for (const row of empList) {
          if (row.employee_code) existingCodes.add(row.employee_code.toUpperCase().trim());
        }
      }
    } catch {
      // Continue with empty set if offline
    }

    let currentSl = existingCodes.size;
    const { localStore } = await import('@/lib/local/store');
    const employeeBatch: Array<{ id: string; data: any }> = [];
    const assignmentBatch: Array<{ id: string; data: any }> = [];

    for (let i = 0; i < valid.length; i++) {
      const row = valid[i];
      try {
        const d = row.data as any;
        const companyRaw = (d.companyName || d['Company Name'] || d['Client Code'] || '').trim();
        const clientEntry =
          clientLookup[companyRaw.toUpperCase()] ||
          clientLookup[companyRaw.toLowerCase()] ||
          clients[0];

        if (!clientEntry) {
          errs.push(`Row ${row.rowNumber}: Company "${companyRaw}" not found in ERP.`);
          continue;
        }

        // Fast O(1) in-memory code duplicate check
        let empCode = (d.employeeId || d['Employee ID'] || d['Employee Code'] || '').trim().toUpperCase();
        if (empCode) {
          if (existingCodes.has(empCode)) {
            errs.push(`Row ${row.rowNumber}: Employee ID "${empCode}" already exists.`);
            continue;
          }
          existingCodes.add(empCode);
        } else {
          empCode = await getNextEmployeeCode();
          existingCodes.add(empCode);
        }

        currentSl += 1;
        const slNo = d.slNo || currentSl;

        const normaliseGender = (g: string) => {
          const lower = String(g).toLowerCase().trim();
          if (lower === 'm' || lower === 'male') return 'male';
          if (lower === 'f' || lower === 'female') return 'female';
          if (lower === 'o' || lower === 'other') return 'other';
          return 'male';
        };

        const normaliseStatus = (s: string) => {
          const lower = String(s).toLowerCase().trim();
          if (['active', 'inactive', 'resigned', 'relieved'].includes(lower)) return lower;
          return 'active';
        };

        const empId = `emp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        employeeBatch.push({
          id: empId,
          data: {
            id: empId,
            slNo,
            employeeCode: empCode,
            employeeId: empCode,
            oldCode: d.oldCode || d['OLD CODE'] || '',
            name: d.name || d['Employee Name'] || d['Name'],
            gender: normaliseGender(d.gender || d['Gender']),
            dateOfBirth: d.dob || d['DOB'] || '',
            dateOfJoining: d.doj || d['DOJ'],
            fatherName: d.fatherName || d['Father Name'] || '',
            husbandName: d.husbandName || d['Husband Name'] || '',
            designation: d.designation || d['Designation'],
            department: d.department || d['Department'],
            currentClientId: clientEntry.id,
            currentClientName: clientEntry.name,
            workLocation: d.location || d['Location'] || d['Work Location'] || '',
            status: normaliseStatus(d.status || d['Status']),
            actualGrossSalary: d.actualGrossSalary || d['Actual Gross Salary / Rate'] || '',
            noticeGivenDate: d.noticeGivenDate || d['Notice Given Date'] || '',
            spotResignationDate: d.spotResignationDate || d['Spot Resignation Letter Date'] || '',
            relievingDate: d.relievingDate || d['Relieving Date'] || '',
            yearAndMonthCompleted: d.yearAndMonthCompleted || d['Year And Month Completed'] || '',
            reasonForLeaving: d.reasonForLeaving || d['Reason For Leaving'] || '',
            qualification: d.qualification || d['Qualification'] || '',
            mobile: d.mobile || d['Mobile'],
            email: d.email || d['Email'] || '',
            pan: (d.pan || d['PAN No'] || d['PAN'] || '').toUpperCase(),
            panNo: (d.pan || d['PAN No'] || d['PAN'] || '').toUpperCase(),
            aadharCard: d.aadharCard || d['AADHAR CARD'] || '',
            bloodGroup: d.bloodGroup || d['Blood Group'] || '',
            bankAccountNo: d.bankAccountNo || d['Bank Account No'] || '',
            ifscCode: (d.ifscCode || d['IFSC Code'] || '').toUpperCase(),
            bankName: d.bankName || d['Bank Name'] || '',
            esiNumber: d.esiNo || d['ESI No'] || d['ESI Number'] || '',
            esiNo: d.esiNo || d['ESI No'] || d['ESI Number'] || '',
            uan: d.uanNo || d['UAN No'] || d['UAN'] || '',
            uanNo: d.uanNo || d['UAN No'] || d['UAN'] || '',
            pfNo: d.pfNo || d['PF No'] || '',
            presentAddress: d.presentAddress || d['Present Address'] || d.address || d['Address'] || '',
            permanentAddress: d.permanentAddress || d['Permanent Address'] || d.address || d['Address'] || '',
            address: d.presentAddress || d['Present Address'] || d.address || d['Address'] || '',
            reportingHead: d.reportingHead || d['Reporting Head'] || '',
            remarks: d.remarks || d['Remarks'] || '',
            bank: {
              accountHolderName: d.name || d['Employee Name'] || '',
              accountNumberLast4: (d.bankAccountNo || d['Bank Account No'] || '').slice(-4),
              ifsc: (d.ifscCode || d['IFSC Code'] || '').toUpperCase(),
              bankName: d.bankName || d['Bank Name'] || '',
            },
            currentSalaryStructureId: null,
            createdAt: new Date().toISOString(),
            createdBy: user.uid,
            updatedAt: new Date().toISOString(),
            updatedBy: user.uid,
          },
        });

        const assignId = `asgn_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        assignmentBatch.push({
          id: assignId,
          data: {
            id: assignId,
            employeeId: empId,
            clientId: clientEntry.id,
            clientName: clientEntry.name,
            workLocation: (d['Work Location'] as string) || '',
            startDate: d['DOJ'] as string,
            endDate: null,
            reason: 'Imported from Excel',
            transferredBy: null,
            createdAt: new Date().toISOString(),
            createdBy: user.uid,
            updatedAt: new Date().toISOString(),
            updatedBy: user.uid,
          },
        });

        count++;

        // Yield to browser UI thread every 200 records
        if (i > 0 && i % 200 === 0) {
          await new Promise((r) => setTimeout(r, 0));
        }
      } catch (err) {
        errs.push(`Row ${row.rowNumber}: ${err instanceof Error ? err.message : 'Unknown error'}`);
      }
    }

    // 1. Send batch directly to SQLite Backend API
    try {
      const res = await fetch('/api/v1/employees/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employees: employeeBatch.map((b) => b.data),
        }),
      });

      if (res.ok) {
        const json = await res.json();
        if (json.ok) {
          count = json.count ?? count;
          if (Array.isArray(json.errors) && json.errors.length > 0) {
            errs.push(...json.errors);
          }
        } else if (json.error) {
          errs.push(`Server import: ${json.error}`);
        }
      } else {
        const text = await res.text();
        errs.push(`Server returned ${res.status}: ${text.slice(0, 100)}`);
      }
    } catch (apiErr) {
      console.warn('API bulk import error, falling back to localStore:', apiErr);
      errs.push(`Network error saving to database: ${apiErr instanceof Error ? apiErr.message : 'Unknown'}`);
    }

    // 2. Also keep localStore in sync for offline cache
    if (employeeBatch.length > 0) {
      try {
        localStore.setBatchDocs('employees', employeeBatch);
        localStore.setBatchDocs('employeeAssignments', assignmentBatch);
      } catch (storeErr) {
        // ignore local storage quota issues
      }
    }

    const { invalidateEmployeesCache } = await import('@/lib/hooks/useEmployees');
    invalidateEmployeesCache();

    setImportedCount(count);
    setImportErrors(errs);
    setState('done');

    if (count > 0) {
      toast({
        title: 'Import completed',
        description: `Successfully added ${count} employees to the ERP database.`,
      });
      onImported?.();
    }
  }

  async function downloadTemplate() {
    const blob = await generateEmployeeTemplate();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'employee-import-template.xlsx';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) reset(); onOpenChange(v); }}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5" />
            Import Employees from Excel
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {state === 'idle' && (
            <div className="space-y-4">
              <Button variant="outline" onClick={downloadTemplate} className="gap-2">
                <Download className="h-4 w-4" />
                Download Import Template
              </Button>
              <div
                className="border-2 border-dashed border-slate-200 rounded-xl p-10 text-center cursor-pointer hover:border-slate-400 transition-colors"
                onClick={() => fileRef.current?.click()}
              >
                <Upload className="h-8 w-8 mx-auto text-slate-400 mb-3" />
                <p className="text-slate-600 font-medium">Click to upload Excel or CSV file</p>
                <p className="text-slate-400 text-sm mt-1">Accepts .xlsx, .xls, .csv</p>
              </div>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFile(f);
                  e.target.value = '';
                }}
              />
            </div>
          )}

          {state === 'parsing' && (
            <div className="space-y-3">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-32 w-full" />
            </div>
          )}

          {state === 'previewing' && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 flex-wrap">
                <Badge variant="secondary">{fileName}</Badge>
                <Badge variant="success">
                  <CheckCircle2 className="h-3 w-3 mr-1" />
                  {valid.length} valid rows
                </Badge>
                {errors.length > 0 && (
                  <Badge variant="destructive">
                    <XCircle className="h-3 w-3 mr-1" />
                    {errors.length} errors
                  </Badge>
                )}
                <Badge variant="outline">{totalRows} total rows</Badge>
              </div>

              {errors.length > 0 && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-3 max-h-40 overflow-y-auto">
                  <p className="text-sm font-medium text-red-800 mb-2 flex items-center gap-1">
                    <AlertTriangle className="h-4 w-4" />
                    Rows with errors (not imported):
                  </p>
                  <ul className="space-y-1">
                    {errors.map((e, i) => (
                      <li key={i} className="text-xs text-red-700">
                        Row {e.rowNumber} · <span className="font-medium">{e.column}</span>: {e.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {valid.length > 0 && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 uppercase tracking-wide">
                    Preview – first {Math.min(valid.length, 5)} of {valid.length} rows
                  </div>
                  <div className="overflow-x-auto">
                    <table className="text-xs w-full">
                      <thead>
                        <tr className="border-b border-slate-100">
                          {['Row', 'Name', 'Gender', 'DOJ', 'Designation', 'Client Code', 'Mobile'].map((h) => (
                            <th key={h} className="text-left px-3 py-2 text-slate-500 font-medium">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {valid.slice(0, 5).map((row) => (
                          <tr key={row.rowNumber} className="border-b border-slate-50 hover:bg-slate-50">
                            <td className="px-3 py-2 text-slate-400">{row.rowNumber}</td>
                            <td className="px-3 py-2 font-medium text-slate-900">{row.data['Name'] as string}</td>
                            <td className="px-3 py-2 text-slate-600">{row.data['Gender'] as string}</td>
                            <td className="px-3 py-2 text-slate-600">{row.data['DOJ'] as string}</td>
                            <td className="px-3 py-2 text-slate-600">{row.data['Designation'] as string}</td>
                            <td className="px-3 py-2 text-slate-600">{row.data['Client Code'] as string}</td>
                            <td className="px-3 py-2 text-slate-600">{row.data['Mobile'] as string}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {state === 'importing' && (
            <div className="text-center py-8">
              <div className="h-8 w-8 border-4 border-slate-900 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
              <p className="text-slate-600 font-medium">Importing {valid.length} employees…</p>
              <p className="text-slate-400 text-sm mt-1">Please do not close this window.</p>
            </div>
          )}

          {state === 'done' && (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                <div>
                  <p className="font-semibold text-slate-900">Import complete</p>
                  <p className="text-sm text-slate-500">
                    {importedCount} employees imported successfully.
                    {importErrors.length > 0 && ` ${importErrors.length} rows skipped.`}
                  </p>
                </div>
              </div>
              {importErrors.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 max-h-40 overflow-y-auto">
                  <p className="text-xs font-medium text-amber-800 mb-2">Skipped rows:</p>
                  <ul className="space-y-1">
                    {importErrors.map((e, i) => (
                      <li key={i} className="text-xs text-amber-700">{e}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          {(state === 'idle' || state === 'done') && (
            <Button variant="outline" onClick={() => { reset(); onOpenChange(false); }}>
              Close
            </Button>
          )}
          {state === 'previewing' && (
            <>
              <Button variant="outline" onClick={reset}>Upload Different File</Button>
              <Button
                onClick={handleImport}
                disabled={valid.length === 0}
                className="bg-slate-900 hover:bg-slate-800"
              >
                Import {valid.length} Employees
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
