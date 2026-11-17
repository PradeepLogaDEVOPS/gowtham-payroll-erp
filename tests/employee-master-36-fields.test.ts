import { describe, expect, it } from 'vitest';
import {
  employeeFormSchema,
  employeeStatusSchema,
  EMPLOYEE_STATUSES,
} from '../lib/validations/employee';
import {
  CLIENT_MASTER_COLUMNS,
  importRowSchema,
} from '../lib/validations/import';
import {
  maskAadhaar,
  maskBankAccount,
  maskPan,
  maskUan,
  maskPf,
  maskEsi,
  calculateTenure,
} from '../lib/security/masking';

describe('Employee Master: 36 Client Master Fields & Validations', () => {
  it('contains all 36 client master headers in exact order', () => {
    expect(CLIENT_MASTER_COLUMNS.length).toBe(36);
    expect(CLIENT_MASTER_COLUMNS[0]).toBe('Sl No');
    expect(CLIENT_MASTER_COLUMNS[1]).toBe('Employee ID');
    expect(CLIENT_MASTER_COLUMNS[2]).toBe('OLD CODE');
    expect(CLIENT_MASTER_COLUMNS[3]).toBe('Company Name');
    expect(CLIENT_MASTER_COLUMNS[4]).toBe('Employee Name');
    expect(CLIENT_MASTER_COLUMNS[5]).toBe('Gender');
    expect(CLIENT_MASTER_COLUMNS[6]).toBe('DOB');
    expect(CLIENT_MASTER_COLUMNS[7]).toBe('DOJ');
    expect(CLIENT_MASTER_COLUMNS[8]).toBe('Father Name');
    expect(CLIENT_MASTER_COLUMNS[9]).toBe('Husband Name');
    expect(CLIENT_MASTER_COLUMNS[10]).toBe('Designation');
    expect(CLIENT_MASTER_COLUMNS[11]).toBe('Department');
    expect(CLIENT_MASTER_COLUMNS[12]).toBe('Location');
    expect(CLIENT_MASTER_COLUMNS[13]).toBe('Status');
    expect(CLIENT_MASTER_COLUMNS[14]).toBe('Actual Gross Salary / Rate');
    expect(CLIENT_MASTER_COLUMNS[15]).toBe('Notice Given Date');
    expect(CLIENT_MASTER_COLUMNS[16]).toBe('Spot Resignation Letter Date');
    expect(CLIENT_MASTER_COLUMNS[17]).toBe('Relieving Date');
    expect(CLIENT_MASTER_COLUMNS[18]).toBe('Year And Month Completed');
    expect(CLIENT_MASTER_COLUMNS[19]).toBe('Reason For Leaving');
    expect(CLIENT_MASTER_COLUMNS[20]).toBe('Qualification');
    expect(CLIENT_MASTER_COLUMNS[21]).toBe('Mobile');
    expect(CLIENT_MASTER_COLUMNS[22]).toBe('Email');
    expect(CLIENT_MASTER_COLUMNS[23]).toBe('PAN No');
    expect(CLIENT_MASTER_COLUMNS[24]).toBe('AADHAR CARD');
    expect(CLIENT_MASTER_COLUMNS[25]).toBe('Blood Group');
    expect(CLIENT_MASTER_COLUMNS[26]).toBe('Bank Account No');
    expect(CLIENT_MASTER_COLUMNS[27]).toBe('IFSC Code');
    expect(CLIENT_MASTER_COLUMNS[28]).toBe('Bank Name');
    expect(CLIENT_MASTER_COLUMNS[29]).toBe('ESI No');
    expect(CLIENT_MASTER_COLUMNS[30]).toBe('UAN No');
    expect(CLIENT_MASTER_COLUMNS[31]).toBe('PF No');
    expect(CLIENT_MASTER_COLUMNS[32]).toBe('Present Address');
    expect(CLIENT_MASTER_COLUMNS[33]).toBe('Permanent Address');
    expect(CLIENT_MASTER_COLUMNS[34]).toBe('Reporting Head');
    expect(CLIENT_MASTER_COLUMNS[35]).toBe('Remarks');
  });

  it('validates a complete employee record containing all 36 fields', () => {
    const fullEmployee = {
      slNo: 1,
      employeeCode: 'GE-EMP-0001',
      oldCode: 'OLD-101',
      currentClientId: 'client-1',
      name: 'Karthik Subramanian',
      gender: 'male' as const,
      dateOfBirth: '1992-05-14',
      dateOfJoining: '2025-01-05',
      fatherName: 'Subramanian P',
      husbandName: '',
      designation: 'Facility Supervisor',
      department: 'Operations',
      workLocation: 'Chennai Guindy',
      status: 'active' as const,
      actualGrossSalary: '28000',
      noticeGivenDate: '2026-09-01',
      spotResignationDate: '',
      relievingDate: '2026-10-31',
      yearAndMonthCompleted: '1 Year 9 Months',
      reasonForLeaving: 'Relocation to Coimbatore',
      qualification: 'Diploma in Electrical Engineering',
      mobile: '9840111001',
      email: 'karthik.s@example.com',
      pan: 'ABCDE1234F',
      aadharCard: '987654321012',
      bloodGroup: 'O+',
      bankAccountNo: '918273645012',
      ifscCode: 'HDFC0001234',
      bankName: 'HDFC Bank',
      esiNumber: '31009876540001001',
      uan: '100987654321',
      pfNo: 'TN/MAS/1009876/0001',
      presentAddress: '12 South Usman Rd, T. Nagar, Chennai 600017',
      permanentAddress: '45 Native Street, Madurai 625001',
      reportingHead: 'R. Senthil Nathan',
      remarks: 'Certified for HT substation operations',
    };

    const res = employeeFormSchema.safeParse(fullEmployee);
    expect(res.success).toBe(true);
  });

  it('validates status support for Active, Inactive, Resigned, Relieved', () => {
    expect(EMPLOYEE_STATUSES).toContain('active');
    expect(EMPLOYEE_STATUSES).toContain('inactive');
    expect(EMPLOYEE_STATUSES).toContain('resigned');
    expect(EMPLOYEE_STATUSES).toContain('relieved');

    for (const st of ['active', 'inactive', 'resigned', 'relieved'] as const) {
      const res = employeeStatusSchema.safeParse({
        newStatus: st,
        reason: `Status transition to ${st} verified`,
      });
      expect(res.success).toBe(true);
    }
  });

  it('validates mobile, email, PAN, Aadhaar and IFSC format constraints', () => {
    const invalidForm = {
      employeeCode: 'EMP-01',
      currentClientId: 'client-1',
      name: 'Ramesh',
      gender: 'male' as const,
      dateOfJoining: '2025-01-01',
      designation: 'Technician',
      department: 'Maintenance',
      mobile: '1234567890', // invalid (doesn't start with 6-9)
      email: 'not-an-email',
      pan: 'INVALID_PAN',
      aadharCard: '1234', // invalid (not 12 digits)
      ifscCode: 'INVALID_IFSC',
    };

    const res = employeeFormSchema.safeParse(invalidForm);
    expect(res.success).toBe(false);
    if (!res.success) {
      const issuePaths = res.error.issues.map((i) => i.path[0]);
      expect(issuePaths).toContain('mobile');
      expect(issuePaths).toContain('email');
      expect(issuePaths).toContain('pan');
      expect(issuePaths).toContain('aadharCard');
      expect(issuePaths).toContain('ifscCode');
    }
  });

  it('correctly masks sensitive statutory and banking information', () => {
    expect(maskAadhaar('987654321012')).toBe('•••• •••• 1012');
    expect(maskBankAccount('918273645012')).toBe('••••••••5012');
    expect(maskPan('ABCDE1234F')).toBe('•••••••34F');
    expect(maskUan('100987654321')).toBe('••••••••4321');
    expect(maskPf('TN/MAS/1009876/0001')).toBe('••••••••0001');
    expect(maskEsi('31009876540001001')).toBe('••••••••1001');
  });

  it('accurately computes human-readable tenure from DOJ', () => {
    expect(calculateTenure('2024-01-01', '2025-07-01')).toBe('1 Year 6 Months');
    expect(calculateTenure('2024-01-01', '2024-06-01')).toBe('5 Months');
    expect(calculateTenure('2024-01-01', '2026-01-01')).toBe('2 Years');
  });

  it('imports and parses all 36 exact client headers from sheet row', () => {
    const clientSheetRow = {
      'Sl No': 1,
      'Employee ID': 'GE-EMP-0099',
      'OLD CODE': 'OLD-999',
      'Company Name': 'Apex Logistics Parks Pvt Ltd',
      'Employee Name': 'V. Prakash',
      Gender: 'Male',
      DOB: '1993-04-10',
      DOJ: '2024-05-01',
      'Father Name': 'Velusamy S',
      'Husband Name': '',
      Designation: 'HVAC Specialist',
      Department: 'Technical Services',
      Location: 'Guindy Plant',
      Status: 'Active',
      'Actual Gross Salary / Rate': '27500',
      'Notice Given Date': '',
      'Spot Resignation Letter Date': '',
      'Relieving Date': '',
      'Year And Month Completed': '1 Year 11 Months',
      'Reason For Leaving': '',
      Qualification: 'Diploma in Ref & Air Conditioning',
      Mobile: '9840998877',
      Email: 'prakash.v@example.com',
      'PAN No': 'ABCDE9876F',
      'AADHAR CARD': '987654321099',
      'Blood Group': 'B+',
      'Bank Account No': '918273645099',
      'IFSC Code': 'HDFC0001234',
      'Bank Name': 'HDFC Bank',
      'ESI No': '31009876540001099',
      'UAN No': '100987654399',
      'PF No': 'TN/MAS/1009876/0099',
      'Present Address': '15 Velachery Main Road, Chennai 600042',
      'Permanent Address': '88 North Car St, Salem 636001',
      'Reporting Head': 'Karthik Subramanian',
      Remarks: 'Certified chiller plant operator',
    };

    const res = importRowSchema.safeParse(clientSheetRow);
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.employeeId).toBe('GE-EMP-0099');
      expect(res.data.name).toBe('V. Prakash');
      expect(res.data.pan).toBe('ABCDE9876F');
      expect(res.data.aadharCard).toBe('987654321099');
      expect(res.data.mobile).toBe('9840998877');
      expect(res.data.status).toBe('Active');
      expect(res.data.actualGrossSalary).toBe('27500');
    }
  });
});
