import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { EmployeeRepository } from '@/lib/db/repositories/employeeRepository';
import { ClientRepository } from '@/lib/db/repositories/clientRepository';
import { requireAuth, requireRole, handleApiError } from '@/lib/auth/serverAuth';

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin']);

    const body = await request.json();
    const rawList = Array.isArray(body) ? body : Array.isArray(body.employees) ? body.employees : [];

    if (rawList.length === 0) {
      return NextResponse.json({ ok: false, error: 'No employee records provided in payload.' }, { status: 400 });
    }

    const clientRepo = new ClientRepository();
    const clients = await clientRepo.list({ status: 'all' });
    const clientLookup: Record<string, string> = {};

    for (const c of clients) {
      clientLookup[c.id.toLowerCase()] = c.id;
      if (c.code) clientLookup[c.code.toLowerCase().trim()] = c.id;
      if (c.name) clientLookup[c.name.toLowerCase().trim()] = c.id;
    }

    const defaultClientId = clients.length > 0 ? clients[0].id : null;
    const employeeRepo = new EmployeeRepository();

    // Fetch existing employee codes to prevent collisions
    const existing = await employeeRepo.list({ limit: 10000 });
    const existingCodes = new Set<string>(
      existing.employees.map((e) => e.employee_code.toUpperCase().trim())
    );

    let insertedCount = 0;
    const errors: string[] = [];

    for (let i = 0; i < rawList.length; i++) {
      const row = rawList[i];
      const rowNum = i + 1;

      try {
        const name = (row.name || row['Employee Name'] || row.Name || '').trim();
        if (!name) {
          errors.push(`Row ${rowNum}: Missing employee name.`);
          continue;
        }

        const dateOfJoining =
          row.date_of_joining ||
          row.dateOfJoining ||
          row['Date of Joining'] ||
          row.doj ||
          row.DOJ ||
          new Date().toISOString().split('T')[0];

        const designation = (row.designation || row.Designation || 'Staff').trim();
        const department = (row.department || row.Department || 'Operations').trim();
        const mobile = String(row.mobile || row.Mobile || '9840000000').replace(/\D/g, '').slice(-10);

        // Resolve client ID
        const companyRaw = String(
          row.current_client_id ||
          row.currentClientId ||
          row.companyName ||
          row['Company Name'] ||
          row.clientCode ||
          row['Client Code'] ||
          ''
        ).toLowerCase().trim();

        const clientId = clientLookup[companyRaw] || defaultClientId;

        // Resolve code
        let code = String(row.employee_code || row.employeeCode || row.employeeId || row['Employee ID'] || '').trim().toUpperCase();
        if (code && existingCodes.has(code)) {
          // Check if it already exists; if so, update or generate new
          const existingEmp = await employeeRepo.findByCode(code);
          if (existingEmp) {
            // Update existing
            await employeeRepo.update(existingEmp.id, {
              name,
              current_client_id: clientId,
              designation,
              department,
              mobile: mobile || existingEmp.mobile,
              work_location: row.work_location || row.workLocation || row.location || row['Location'] || existingEmp.work_location,
              status: (row.status || row.Status || existingEmp.status || 'active').toLowerCase(),
            });
            insertedCount++;
            continue;
          }
        }

        if (!code) {
          code = await employeeRepo.generateNextCode();
        }
        existingCodes.add(code);

        const cleanGender = String(row.gender || row.Gender || '').toLowerCase().trim();
        const gender = cleanGender.startsWith('m') ? 'male' : cleanGender.startsWith('f') ? 'female' : 'other';

        const cleanStatus = String(row.status || row.Status || 'active').toLowerCase().trim();
        const status = ['active', 'inactive', 'resigned', 'relieved', 'archived'].includes(cleanStatus) ? cleanStatus : 'active';

        const actualGrossSalary = row.actual_gross_salary_paise !== undefined
          ? Number(row.actual_gross_salary_paise)
          : row.actualGrossSalary
          ? Math.round(Number(row.actualGrossSalary) * 100)
          : row['Actual Gross Salary / Rate']
          ? Math.round(Number(String(row['Actual Gross Salary / Rate']).replace(/[^0-9.]/g, '')) * 100)
          : 0;

        await employeeRepo.create({
          employee_code: code,
          old_code: row.old_code || row.oldCode || row['OLD CODE'] || null,
          current_client_id: clientId,
          name,
          gender,
          date_of_birth: row.date_of_birth || row.dateOfBirth || row.dob || row.DOB || null,
          date_of_joining: dateOfJoining,
          father_name: row.father_name || row.fatherName || row['Father Name'] || null,
          husband_name: row.husband_name || row.husbandName || row['Husband Name'] || null,
          designation,
          department,
          work_location: row.work_location || row.workLocation || row.location || row['Location'] || null,
          mobile: mobile || '9840000000',
          email: row.email || row.Email || null,
          pan: row.pan || row.panNo || row['PAN No'] || row.PAN || null,
          aadhar_card: row.aadhar_card || row.aadharCard || row['AADHAR CARD'] || null,
          blood_group: row.blood_group || row.bloodGroup || row['Blood Group'] || null,
          bank_account_no: row.bank_account_no || row.bankAccountNo || row['Bank Account No'] || null,
          ifsc_code: row.ifsc_code || row.ifscCode || row['IFSC Code'] || null,
          bank_name: row.bank_name || row.bankName || row['Bank Name'] || null,
          esi_number: row.esi_number || row.esiNumber || row.esiNo || row['ESI No'] || null,
          uan: row.uan || row.uanNo || row['UAN No'] || null,
          pf_number: row.pf_number || row.pfNo || row['PF No'] || null,
          present_address: row.present_address || row.presentAddress || row.address || row['Present Address'] || null,
          permanent_address: row.permanent_address || row.permanentAddress || row['Permanent Address'] || null,
          qualification: row.qualification || row.Qualification || null,
          reporting_head: row.reporting_head || row.reportingHead || row['Reporting Head'] || null,
          status: status as any,
          actual_gross_salary_paise: isNaN(actualGrossSalary) ? 0 : actualGrossSalary,
          notice_given_date: row.notice_given_date || row.noticeGivenDate || row['Notice Given Date'] || null,
          spot_resignation_date: row.spot_resignation_date || row.spotResignationDate || row['Spot Resignation Letter Date'] || null,
          relieving_date: row.relieving_date || row.relievingDate || row['Relieving Date'] || null,
          reason_for_leaving: row.reason_for_leaving || row.reasonForLeaving || row['Reason For Leaving'] || null,
          remarks: row.remarks || row.Remarks || null,
        });

        insertedCount++;
      } catch (err) {
        errors.push(`Row ${rowNum}: ${err instanceof Error ? err.message : 'Unknown error'}`);
      }
    }

    return NextResponse.json({
      ok: true,
      count: insertedCount,
      total: rawList.length,
      errors: errors.slice(0, 20),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
