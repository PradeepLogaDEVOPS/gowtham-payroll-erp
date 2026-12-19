import { z } from 'zod';

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const MOBILE_REGEX = /^[6-9]\d{9}$/;
const UAN_REGEX = /^\d{12}$/;
const ESI_REGEX = /^(\d{10}|\d{17})$/;
const AADHAAR_REGEX = /^\d{12}$/;
const ACCOUNT_REGEX = /^\d{9,18}$/;

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', ''] as const;

export const EMPLOYEE_STATUSES = ['active', 'inactive', 'resigned', 'relieved'] as const;

export const bankDetailsSchema = z.object({
  accountHolderName: z.string().max(100).optional().default(''),
  accountNumberLast4: z.string().optional().default(''),
  ifsc: z
    .string()
    .transform((v) => v.trim().toUpperCase())
    .refine((v) => !v || IFSC_REGEX.test(v), 'Enter a valid 11-character IFSC code (e.g. HDFC0001234)')
    .optional()
    .default(''),
  bankName: z.string().max(80).optional().default(''),
});

export const employeeFormSchema = z.object({
  // 1. Sl No (system auto-generated, can be display only or optional)
  slNo: z.number().optional(),

  // 2. Employee ID (Unique)
  employeeCode: z
    .string()
    .min(1, 'Employee ID is required')
    .max(30, 'Employee ID must not exceed 30 characters')
    .transform((v) => v.trim().toUpperCase()),

  // 3. OLD CODE
  oldCode: z.string().max(40).optional().default(''),

  // 4. Company Name (Client Company ID)
  currentClientId: z.string().min(1, 'Please select a company'),

  // 5. Employee Name
  name: z.string().min(2, 'Employee Name must be at least 2 characters').max(120),

  // 6. Gender
  gender: z.enum(['male', 'female', 'other', '']),

  // 7. DOB
  dateOfBirth: z.string().optional().default(''),

  // 8. DOJ
  dateOfJoining: z.string().min(1, 'Date of Joining is required'),

  // 9. Father Name
  fatherName: z.string().max(80).optional().default(''),

  // 10. Husband Name
  husbandName: z.string().max(80).optional().default(''),

  // 11. Designation
  designation: z.string().min(1, 'Designation is required').max(80),

  // 12. Department
  department: z.string().min(1, 'Department is required').max(80),

  // 13. Location
  workLocation: z.string().max(100).optional().default(''),

  // 14. Status
  status: z.enum(['active', 'inactive', 'resigned', 'relieved', 'archived']).default('active'),

  // 15. Actual Gross Salary / Rate
  actualGrossSalary: z
    .union([z.number(), z.string()])
    .optional()
    .default(''),

  // 16. Notice Given Date
  noticeGivenDate: z.string().optional().default(''),

  // 17. Spot Resignation Letter Date
  spotResignationDate: z.string().optional().default(''),

  // 18. Relieving Date
  relievingDate: z.string().optional().default(''),

  // 19. Year And Month Completed
  yearAndMonthCompleted: z.string().optional().default(''),

  // 20. Reason For Leaving
  reasonForLeaving: z.string().max(300).optional().default(''),

  // 21. Qualification
  qualification: z.string().max(100).optional().default(''),

  // 22. Mobile
  mobile: z
    .string()
    .transform((v) => v.trim().replace(/\D/g, ''))
    .refine((v) => MOBILE_REGEX.test(v), 'Enter a valid 10-digit Indian mobile number starting with 6-9'),

  // 23. Email
  email: z
    .string()
    .transform((v) => v.trim().toLowerCase())
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid email address')
    .optional()
    .default(''),

  // 24. PAN No
  pan: z
    .string()
    .transform((v) => v.trim().toUpperCase())
    .refine((v) => !v || PAN_REGEX.test(v), 'Enter a valid 10-digit PAN (e.g. ABCDE1234F)')
    .optional()
    .default(''),

  // 25. AADHAR CARD
  aadharCard: z
    .string()
    .transform((v) => v.trim().replace(/\s+/g, ''))
    .refine((v) => !v || AADHAAR_REGEX.test(v), 'Aadhaar must be a 12-digit number')
    .optional()
    .default(''),

  // 26. Blood Group
  bloodGroup: z.string().optional().default(''),

  // 27. Bank Account No
  bankAccountNo: z
    .string()
    .transform((v) => v.trim())
    .refine((v) => !v || ACCOUNT_REGEX.test(v), 'Bank account number must be between 9 and 18 digits')
    .optional()
    .default(''),

  // 28. IFSC Code
  ifscCode: z
    .string()
    .transform((v) => v.trim().toUpperCase())
    .refine((v) => !v || IFSC_REGEX.test(v), 'Enter a valid 11-character IFSC code (e.g. HDFC0001234)')
    .optional()
    .default(''),

  // 29. Bank Name
  bankName: z.string().max(80).optional().default(''),

  // 30. ESI No
  esiNumber: z
    .string()
    .transform((v) => v.trim())
    .refine((v) => !v || ESI_REGEX.test(v), 'ESI number must be 10 or 17 digits')
    .optional()
    .default(''),

  // 31. UAN No
  uan: z
    .string()
    .transform((v) => v.trim())
    .refine((v) => !v || UAN_REGEX.test(v), 'UAN must be a 12-digit number')
    .optional()
    .default(''),

  // 32. PF No
  pfNo: z.string().max(50).optional().default(''),

  // 32b. PF & ESI Applicability
  pfApplicable: z.enum(['inherit', 'yes', 'no']).optional().default('inherit'),
  esiApplicable: z.enum(['inherit', 'yes', 'no']).optional().default('inherit'),

  // 33. Present Address
  presentAddress: z.string().max(500).optional().default(''),

  // 34. Permanent Address
  permanentAddress: z.string().max(500).optional().default(''),

  // 35. Reporting Head
  reportingHead: z.string().max(80).optional().default(''),

  // 36. Remarks
  remarks: z.string().max(500).optional().default(''),

  // Fallback address for backward compatibility
  address: z.string().max(500).optional().default(''),
});

export type EmployeeFormValues = z.infer<typeof employeeFormSchema>;
export type BankDetailsValues = z.infer<typeof bankDetailsSchema>;

export const employeeStatusSchema = z.object({
  reason: z.string().min(3, 'Please provide a reason (min 3 characters)').max(300),
  newStatus: z.enum(['active', 'inactive', 'resigned', 'relieved', 'archived']),
});

export type EmployeeStatusValues = z.infer<typeof employeeStatusSchema>;

export const transferSchema = z.object({
  newClientId: z.string().min(1, 'Please select a client company'),
  newWorkLocation: z.string().max(100).optional().default(''),
  effectiveDate: z.string().min(1, 'Effective date is required'),
  reason: z.string().min(5, 'Please describe the reason for transfer (min 5 chars)').max(300),
});

export type TransferValues = z.infer<typeof transferSchema>;
