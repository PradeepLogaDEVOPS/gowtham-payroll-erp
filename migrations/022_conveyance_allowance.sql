-- Migration 022: Add Actual Conveyance Allowance and Earned Conveyance Allowance columns
-- Supports employee-wise Actual Conveyance on salary_structures and Actual/Earned Conveyance on monthly_earnings_records.

ALTER TABLE salary_structures ADD COLUMN conveyance_paise INTEGER NOT NULL DEFAULT 0;
ALTER TABLE monthly_earnings_records ADD COLUMN actual_conveyance_paise INTEGER NOT NULL DEFAULT 0;
ALTER TABLE monthly_earnings_records ADD COLUMN earned_conveyance_paise INTEGER NOT NULL DEFAULT 0;
