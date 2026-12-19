-- Migration 013: Update Attendance Bonus formula definition to mandatory Total Paid Days rule
-- Total Paid Days >= 27 -> ₹750; Total Paid Days == 26 -> ₹500; Total Paid Days <= 25 -> ₹0

UPDATE salary_component_definitions
SET formula_text = 'IF(payable_days >= 27, 750, IF(payable_days == 26, 500, 0))',
    description = 'Total Paid Days >= 27: ₹750, Total Paid Days = 26: ₹500, Total Paid Days <= 25: ₹0'
WHERE code = 'attendance_bonus';

UPDATE salary_component_formula_versions
SET formula_text = 'IF(payable_days >= 27, 750, IF(payable_days == 26, 500, 0))'
WHERE component_code = 'attendance_bonus';
