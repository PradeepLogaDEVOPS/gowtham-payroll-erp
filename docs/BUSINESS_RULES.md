# Business rules — pending client confirmation

No operational Excel files were present in the workspace at project start. Do **not** hardcode statutory rates or invent payroll formulas.

Until Gowtham Enterprises provides master Excel (employees, attendance, salary, PF/ESI/PT) and confirms each item, the ERP stores **configurable placeholders**.

| ID | Topic | Placeholder | Confirm with client |
|---|---|---|---|
| BR-ATT-01 | Attendance → payable days | P=1, HD=0.5, A=0; WO/PH/NH/CO TBD | Which codes are paid? |
| BR-ATT-02 | Weekly off | Configurable per client | Fixed weekday or roster? |
| BR-SAL-01 | Gross | Sum of configured earning components | Component list vs Excel |
| BR-PF-01 | PF | Disabled until wage base + rate + ceiling set | EPF wage ceiling, 12%/12%? |
| BR-ESI-01 | ESI | Disabled until eligibility + rates set | 0.75%/3.25% and wage limit? |
| BR-PT-01 | PT | Disabled until state slabs set | Which state? |
| BR-TDS-01 | TDS | Manual/override component until policy set | |
| BR-LWF-01 | LWF | Disabled until state rule set | |
| BR-OT-01 | Overtime | Hours × configurable rate | Attendance vs separate sheet? |
| BR-RND-01 | Rounding | Nearest rupee (100 paise) | Bank / statutory rounding? |
| BR-PAY-01 | Payable days denominator | Calendar days in month | Working days vs calendar? |

Source Excel files, when provided, must be stored as import backups in Cloud Storage (`imports/source/{jobId}/original.xlsx`) and never treated as live payroll formulas.
