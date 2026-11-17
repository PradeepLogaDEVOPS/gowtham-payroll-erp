import { z } from 'zod';

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const MOBILE_REGEX = /^[6-9]\d{9}$/;
const UAN_REGEX = /^\d{12}$/;
const ESI_REGEX = /^(\d{10}|\d{17})$/;
const AADHAAR_REGEX = /^\d{12}$/;

export const CLIENT_MASTER_COLUMNS = [
  'Sl No',
  'Employee ID',
  'OLD CODE',
  'Company Name',
  'Employee Name',
  'Gender',
  'DOB',
  'DOJ',
  'Father Name',
  'Husband Name',
  'Designation',
  'Department',
  'Location',
  'Status',
  'Actual Gross Salary / Rate',
  'Notice Given Date',
  'Spot Resignation Letter Date',
  'Relieving Date',
  'Year And Month Completed',
  'Reason For Leaving',
  'Qualification',
  'Mobile',
  'Email',
  'PAN No',
  'AADHAR CARD',
  'Blood Group',
  'Bank Account No',
  'IFSC Code',
  'Bank Name',
  'ESI No',
  'UAN No',
  'PF No',
  'Present Address',
  'Permanent Address',
  'Reporting Head',
  'Remarks',
] as const;

export const importRowSchema = z
  .record(z.any())
  .transform((raw) => {
    // Helper to get case-insensitive / trimmed value
    const getVal = (...keys: string[]): string => {
      for (const k of keys) {
        if (raw[k] !== undefined && raw[k] !== null && String(raw[k]).trim() !== '') {
          return String(raw[k]).trim();
        }
        const lower = k.toLowerCase();
        for (const [rKey, rVal] of Object.entries(raw)) {
          if (rKey.toLowerCase() === lower && rVal !== undefined && rVal !== null && String(rVal).trim() !== '') {
            return String(rVal).trim();
          }
        }
      }
      return '';
    };

    const slNoRaw = getVal('Sl No', 'SlNo', 'Serial No');
    const slNo = slNoRaw ? parseInt(slNoRaw, 10) : undefined;

    const employeeId = getVal('Employee ID', 'Employee Code', 'EmployeeId', 'Emp Code');
    const oldCode = getVal('OLD CODE', 'Old Code', 'OldCode');
    const companyName = getVal('Company Name', 'Client Code', 'Company', 'Client');
    const name = getVal('Employee Name', 'Name', 'Full Name');
    const genderRaw = getVal('Gender');
    const gender = genderRaw.toLowerCase();
    const dob = getVal('DOB', 'Date of Birth');
    const doj = getVal('DOJ', 'Date of Joining');
    const fatherName = getVal('Father Name', "Father's Name");
    const husbandName = getVal('Husband Name', "Husband's Name");
    const designation = getVal('Designation');
    const department = getVal('Department');
    const location = getVal('Location', 'Work Location');
    const statusRaw = getVal('Status');
    const actualGrossSalary = getVal('Actual Gross Salary / Rate', 'Gross Salary', 'GrossSalary', 'Rate');
    const noticeGivenDate = getVal('Notice Given Date');
    const spotResignationDate = getVal('Spot Resignation Letter Date', 'Resignation Date');
    const relievingDate = getVal('Relieving Date');
    const yearAndMonthCompleted = getVal('Year And Month Completed', 'Tenure');
    const reasonForLeaving = getVal('Reason For Leaving');
    const qualification = getVal('Qualification');
    const mobile = getVal('Mobile', 'Mobile Number', 'Phone');
    const email = getVal('Email', 'Email Address');
    const pan = getVal('PAN No', 'PAN', 'PAN Number').toUpperCase();
    const aadharCard = getVal('AADHAR CARD', 'Aadhar Card', 'Aadhaar', 'Aadhar').replace(/\s+/g, '');
    const bloodGroup = getVal('Blood Group', 'BloodGroup');
    const bankAccountNo = getVal('Bank Account No', 'Bank Account', 'Account Number');
    const ifscCode = getVal('IFSC Code', 'IFSC', 'IFSC CODE').toUpperCase();
    const bankName = getVal('Bank Name', 'Bank');
    const esiNo = getVal('ESI No', 'ESI Number', 'ESI', 'ESIC');
    const uanNo = getVal('UAN No', 'UAN', 'UAN Number');
    const pfNo = getVal('PF No', 'PF Number', 'PF');
    const presentAddress = getVal('Present Address', 'Current Address', 'Address');
    const permanentAddress = getVal('Permanent Address', 'Native Address');
    const reportingHead = getVal('Reporting Head', 'Reporting Manager', 'Manager');
    const remarks = getVal('Remarks', 'Remark', 'Notes');

    return {
      slNo: isNaN(slNo as number) ? undefined : slNo,
      employeeId,
      oldCode,
      companyName,
      name,
      gender,
      dob,
      doj,
      fatherName,
      husbandName,
      designation,
      department,
      location,
      status: statusRaw || 'Active',
      actualGrossSalary,
      noticeGivenDate,
      spotResignationDate,
      relievingDate,
      yearAndMonthCompleted,
      reasonForLeaving,
      qualification,
      mobile: mobile.replace(/\D/g, ''),
      email: email.toLowerCase(),
      pan,
      aadharCard,
      bloodGroup,
      bankAccountNo,
      ifscCode,
      bankName,
      esiNo,
      uanNo,
      pfNo,
      presentAddress,
      permanentAddress,
      address: presentAddress || permanentAddress,
      reportingHead,
      remarks,

      // Aliases for backward compatibility
      'Employee Code': employeeId,
      Name: name,
      Gender: gender,
      DOB: dob,
      DOJ: doj,
      'Father Name': fatherName,
      Designation: designation,
      Department: department,
      'Client Code': companyName,
      'Work Location': location,
      Mobile: mobile.replace(/\D/g, ''),
      Address: presentAddress || permanentAddress,
      PAN: pan,
      UAN: uanNo,
      'ESI Number': esiNo,
    };
  })
  .superRefine((val, ctx) => {
    if (!val.name || val.name.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['Name'],
        message: 'Name must be at least 2 characters',
      });
    }

    const validGenders = ['male', 'female', 'other', 'm', 'f', 'o'];
    if (!val.gender || !validGenders.includes(val.gender)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['Gender'],
        message: 'Gender must be Male, Female, or Other',
      });
    }

    if (!val.doj) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DOJ'],
        message: 'Date of joining is required',
      });
    }

    if (!val.designation) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['Designation'],
        message: 'Designation is required',
      });
    }

    if (!val.department) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['Department'],
        message: 'Department is required',
      });
    }

    if (!val.companyName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['Client Code'],
        message: 'Client code / Company Name is required',
      });
    }

    if (!val.mobile || !MOBILE_REGEX.test(val.mobile)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['Mobile'],
        message: 'Mobile must be a 10-digit Indian number',
      });
    }

    if (val.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.email)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['Email'],
        message: 'Invalid email address format',
      });
    }

    if (val.pan && !PAN_REGEX.test(val.pan)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['PAN'],
        message: 'Invalid PAN format (e.g. ABCDE1234F)',
      });
    }

    if (val.aadharCard && !AADHAAR_REGEX.test(val.aadharCard)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AADHAR CARD'],
        message: 'Aadhaar must be a 12-digit number',
      });
    }

    if (val.ifscCode && !IFSC_REGEX.test(val.ifscCode)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['IFSC Code'],
        message: 'Invalid IFSC code format (e.g. HDFC0001234)',
      });
    }

    if (val.uanNo && !UAN_REGEX.test(val.uanNo)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['UAN'],
        message: 'UAN must be a 12-digit number',
      });
    }

    if (val.esiNo && !ESI_REGEX.test(val.esiNo)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ESI Number'],
        message: 'ESI number must be 10 or 17 digits',
      });
    }
  });

export type ImportRowInput = z.input<typeof importRowSchema>;
export type ImportRowOutput = z.output<typeof importRowSchema>;

export interface ParsedImportRow {
  rowNumber: number;
  data: ImportRowOutput;
}

export interface RowImportError {
  rowNumber: number;
  column: string;
  message: string;
}
