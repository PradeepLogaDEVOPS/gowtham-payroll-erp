import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PayslipDocument } from '@/components/payroll/PayslipPrintSheet';
import { numberToIndianWords } from '@/lib/payroll/calculationService';
import type { PayslipRecord } from '@/lib/types/domain';

describe('Employee Payslip — No Employer Contributions or CTC', () => {
  const samplePayslip: PayslipRecord = {
    id: 'ps_sample_1',
    payrollRunId: 'pr_comp_1795676712883_t7la6_2026-09',
    employeeId: 'emp_1',
    employeeCode: 'PPE001',
    employeeName: 'Ramesh Kumar',
    designation: 'Technician',
    department: 'Operations',
    companyId: 'comp_1795676712883_t7la6',
    companyName: 'Paharpur',
    payrollPeriod: '2026-09',
    joiningDate: '2025-04-01',
    uan: '101234567890',
    esicNo: '3100123456',
    panNumber: 'ABCDE1234F',
    bankName: 'SBI',
    bankAccountNo: '12345678901',
    ifscCode: 'SBIN0001234',
    paymentMode: 'Bank Transfer',
    attendanceSummary: {
      totalDays: 30,
      presentDays: 26,
      absentDays: 0,
      halfDays: 0,
      paidLeaves: 0,
      unpaidLeaves: 0,
      weeklyOffs: 4,
      holidays: 0,
      payableDays: 26,
      otHours: 0,
    },
    earnings: [
      { code: 'BASIC', name: 'Earned Basic', fixedAmount: 12000, earnedAmount: 12000 },
      { code: 'HRA', name: 'Earned HRA', fixedAmount: 4000, earnedAmount: 4000 },
    ],
    deductions: [
      { code: 'PF', name: 'Employee PF (12%)', amount: 1440, isStatutory: true },
      { code: 'ESI', name: 'Employee ESI (0.75%)', amount: 120, isStatutory: true },
    ],
    employerContributions: [
      { code: 'EMPR_PF', name: 'Employer PF (13%)', amount: 1560 },
      { code: 'EMPR_ESI', name: 'Employer ESI (3.25%)', amount: 520 },
      { code: 'SVC_CHG', name: 'Service Charge', amount: 800 },
      { code: 'EMPR_UNIFORM', name: 'Employer Uniform', amount: 250 },
    ],
    grossSalary: 16000,
    earnedGross: 16000,
    totalDeductions: 1560,
    netPayable: 14440,
    netPayableWords: numberToIndianWords(14440),
    employerCost: 19130,
    status: 'paid',
    statusLabel: 'Paid',
    isDraftPreview: false,
    generatedAt: '2026-10-01T10:00:00.000Z',
    generatedBy: 'PayrollProcessingEngine',
    salaryStructureSnapshot: {} as PayslipRecord['salaryStructureSnapshot'],
  };

  it('omits all employer contributions and CTC from rendered payslip HTML (preview and print)', () => {
    for (const isPrintPage of [false, true]) {
      const html = renderToStaticMarkup(
        React.createElement(PayslipDocument, { payslip: samplePayslip, isPrintPage })
      );

      expect(html).not.toContain('Employer Contributions');
      expect(html).not.toContain('Total Cost to Company');
      expect(html).not.toContain('Total CTC');
      expect(html).not.toContain('Employer PF');
      expect(html).not.toContain('Employer ESI');
      expect(html).not.toContain('Service Charge');
      expect(html).not.toContain('Employer Uniform');
      expect(html).not.toContain('19,130');

      // Retains official GE logo, employee details, earnings, deductions, and Net Payable Amount
      expect(html).toContain('/gowtham-ge-logo.png');
      expect(html).toContain('Paharpur');
      expect(html).toContain('PPE001');
      expect(html).toContain('Ramesh Kumar');
      expect(html).toContain('Technician');
      expect(html).toContain('Gross Earnings');
      expect(html).toContain('Total Deductions');
      expect(html).toContain('NET PAYABLE AMOUNT:');
      expect(html).toContain('14,440');
      expect(html).toContain('Rupees Fourteen Thousand Four Hundred Forty Only');
    }
  });
});
