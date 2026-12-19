import { z } from 'zod';

export const clientFormSchema = z
  .object({
    name: z.string().min(2, 'Company name must be at least 2 characters').max(120),
    code: z
      .string()
      .min(2, 'Client code is required')
      .max(20)
      .regex(/^[A-Z0-9\-]+$/i, 'Code must contain only letters, numbers, and hyphens'),
    employeeIdPrefix: z
      .string()
      .max(10, 'Prefix must not exceed 10 characters')
      .regex(/^[A-Z0-9]*$/i, 'Prefix must contain only letters and numbers')
      .optional()
      .default(''),
    contactPerson: z.string().min(2, 'Contact person name required').max(80),
    phone: z
      .string()
      .regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'),
    email: z
      .string()
      .email('Enter a valid email address')
      .max(120)
      .or(z.literal('')),
    address: z.string().max(500).optional().default(''),
    gstin: z.string().max(30).optional().default(''),
    contractStartDate: z.string().min(1, 'Contract start date is required'),
    contractEndDate: z.string().optional().default(''),
    billingDetails: z.string().max(500).optional().default(''),
    status: z.enum(['active', 'inactive']).default('active'),
  })
  .refine(
    (data) => {
      if (!data.contractEndDate) return true;
      return data.contractEndDate >= data.contractStartDate;
    },
    {
      message: 'Contract end date must be after or equal to start date',
      path: ['contractEndDate'],
    }
  );

export type ClientFormValues = z.infer<typeof clientFormSchema>;

export const clientStatusSchema = z.object({
  reason: z.string().min(3, 'Please provide a reason (min 3 characters)').max(300),
});

export type ClientStatusValues = z.infer<typeof clientStatusSchema>;
