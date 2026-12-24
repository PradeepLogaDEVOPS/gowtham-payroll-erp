-- Migration 025: Company-Wise Manual Scheduled Working Days Override
-- Adds nullable manual_scheduled_working_days to company_work_calendar_configs.
-- NULL = Automatic calculation (Calendar Days - Weekly Offs - Holidays).
-- Non-NULL (1..total_calendar_days) = Manual Override for Scheduled Working Days only.

ALTER TABLE company_work_calendar_configs ADD COLUMN manual_scheduled_working_days REAL DEFAULT NULL;
