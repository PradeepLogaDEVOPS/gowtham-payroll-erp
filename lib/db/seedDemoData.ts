import path from 'path';
import fs from 'fs';
import { getDatabaseClient } from './sqlite';
import { initDatabase } from './schema';
import { seedInitialAdmin } from './seed';
import {
  ClientRepository,
  EmployeeRepository,
  AttendanceRepository,
  ContractBillingRepository,
} from './repositories';

export async function seedDemoDataFromBackup(customPath?: string): Promise<{
  clientsCount: number;
  employeesCount: number;
  attendanceCount: number;
}> {
  const client = getDatabaseClient(customPath);
  await initDatabase(client);
  await seedInitialAdmin(client);

  const clientRepo = new ClientRepository(client);
  const employeeRepo = new EmployeeRepository(client);
  const attendanceRepo = new AttendanceRepository(client);
  const billingRepo = new ContractBillingRepository(client);

  const backupPath = path.resolve(process.cwd(), 'backups/local-demo-data-backup.json');
  if (!fs.existsSync(backupPath)) {
    return { clientsCount: 0, employeesCount: 0, attendanceCount: 0 };
  }

  const raw = fs.readFileSync(backupPath, 'utf-8');
  const backup = JSON.parse(raw);
  const collections = backup.collections || {};

  let clientsCount = 0;
  let employeesCount = 0;
  let attendanceCount = 0;

  // 1. Seed Client Companies
  const clientMap = new Map<string, string>(); // oldId -> newId
  if (collections.clientCompanies) {
    for (const [id, c] of Object.entries<any>(collections.clientCompanies)) {
      const existing = await clientRepo.findById(id);
      if (!existing) {
        await clientRepo.create({
          id,
          code: c.code || `CL-${id}`,
          name: c.name,
          contactPerson: c.contactPerson || 'Contact Person',
          phone: c.phone || '9840000000',
          email: c.email || 'contact@example.com',
          address: c.address || '',
          contractStartDate: c.contractStartDate || '2025-01-01',
          contractEndDate: c.contractEndDate || null,
          billingDetails: c.billingDetails || '',
          status: c.status || 'active',
        });

        // Create standard contract for client
        await billingRepo.createContract({
          clientId: id,
          contractNumber: `CNT-${c.code || id}-01`,
          billingModel: 'per_employee',
          serviceChargePercent: 10.0,
          startDate: c.contractStartDate || '2025-01-01',
        });

        clientsCount++;
      }
      clientMap.set(id, id);
    }
  }

  // 2. Seed Employees
  if (collections.employees) {
    for (const [id, e] of Object.entries<any>(collections.employees)) {
      const existing = await employeeRepo.findById(id);
      if (!existing) {
        await employeeRepo.create({
          id,
          employee_code: e.employeeCode || e.employeeId || id,
          old_code: e.oldCode || null,
          current_client_id: e.currentClientId || null,
          name: e.name || e.employeeName || 'Unknown Employee',
          gender: e.gender || 'male',
          date_of_birth: e.dateOfBirth || e.dob || null,
          date_of_joining: e.dateOfJoining || e.doj || '2025-01-01',
          father_name: e.fatherName || null,
          husband_name: e.husbandName || null,
          designation: e.designation || 'Staff',
          department: e.department || 'Operations',
          work_location: e.workLocation || e.location || 'Chennai Site',
          mobile: e.mobile || '9840000000',
          email: e.email || null,
          pan: e.pan || e.panNo || null,
          aadhar_card: e.aadharCard || null,
          blood_group: e.bloodGroup || null,
          bank_account_no: e.bankAccountNo || null,
          ifsc_code: e.ifscCode || null,
          bank_name: e.bankName || null,
          esi_number: e.esiNumber || e.esiNo || null,
          uan: e.uan || e.uanNo || null,
          pf_number: e.pfNo || null,
          present_address: e.presentAddress || e.address || null,
          permanent_address: e.permanentAddress || null,
          qualification: e.qualification || null,
          reporting_head: e.reportingHead || null,
          status: e.status || 'active',
          actual_gross_salary_paise: e.actualGrossSalary ? Math.round(Number(e.actualGrossSalary) * 100) : 2500000,
          notice_given_date: e.noticeGivenDate || null,
          spot_resignation_date: e.spotResignationDate || null,
          relieving_date: e.relievingDate || null,
          reason_for_leaving: e.reasonForLeaving || null,
          remarks: e.remarks || null,
        });
        employeesCount++;
      }
    }
  }

  // 3. Seed Attendance Records
  if (collections.dailyAttendance) {
    for (const [id, a] of Object.entries<any>(collections.dailyAttendance)) {
      if (a.employeeId && a.companyId && a.date && a.status) {
        await attendanceRepo.upsertDailyRecord({
          employeeId: a.employeeId,
          clientId: a.companyId,
          date: a.date,
          status: a.status,
          inTime: a.inTime || null,
          outTime: a.outTime || null,
          isNextDay: a.isNextDay === true,
          workingHours: a.workingHours || 0.0,
          otHours: a.otHours || 0.0,
          remarks: a.remarks || null,
        });
        attendanceCount++;
      }
    }
  }

  return { clientsCount, employeesCount, attendanceCount };
}
