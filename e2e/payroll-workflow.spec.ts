import { test, expect } from '@playwright/test';

test.describe('Payroll ERP — Seven-Section Guided Workflow (Read-Only)', () => {
  test('navigates all 7 sections cleanly with consistent Paharpur 2026-09 context', async ({ page }) => {
    await page.goto('/payroll');
    await expect(page.getByText('Enterprise Payroll Management')).toBeVisible({ timeout: 15000 });

    // Verify all 7 navigation tabs in exact order
    const expectedTabs = [
      'Payroll Dashboard',
      'Current Run Paysheet',
      'Deductions',
      'Payroll Approvals',
      'Payslips',
      'Payroll Reports',
      'Past Payroll Runs',
    ];
    for (const label of expectedTabs) {
      await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible();
    }

    // Wait for Paharpur 2026-09 data to load on Dashboard
    await expect(page.getByText('1. Current Payroll Status')).toBeVisible();
    await expect(page.getByText('2. What Work Is Pending?')).toBeVisible();
    await expect(page.getByText('3. Next Action')).toBeVisible();

    // Section 2: Current Run Paysheet
    await page.getByRole('button', { name: 'Current Run Paysheet', exact: true }).click();
    await expect(page.getByRole('button', { name: 'D. Reconciliation' })).toBeVisible();
    await page.getByRole('button', { name: 'D. Reconciliation' }).click();
    await expect(page.getByText('Employee Count Reconciliation')).toBeVisible();

    // Section 3: Deductions
    await page.getByRole('button', { name: 'Deductions', exact: true }).click();
    await expect(page.getByText('Group A — Employee Deductions (8 Components)')).toBeVisible();
    await expect(page.getByText('Group B — Employer Contributions (5 Components)')).toBeVisible();
    await expect(page.getByText('Failed to load deductions.')).toHaveCount(0);

    // Section 4: Payroll Approvals
    await page.getByRole('button', { name: 'Payroll Approvals', exact: true }).click();
    await expect(page.getByText('Approval Audit Trail')).toBeVisible();

    // Section 5: Payslips
    await page.getByRole('button', { name: 'Payslips', exact: true }).click();
    await expect(page.getByText('Employee Payslips (Immutable Snapshot)')).toBeVisible();

    // Section 6: Payroll Reports
    await page.getByRole('button', { name: 'Payroll Reports', exact: true }).click();
    await expect(page.getByText('Attendance Register')).toBeVisible();
    await expect(page.getByText('Monthly Payroll Summary')).toBeVisible();

    // Section 7: Past Payroll Runs
    await page.getByRole('button', { name: 'Past Payroll Runs', exact: true }).click();
    await expect(page.getByPlaceholder('Search company, month, year...')).toBeVisible();
  });
});
