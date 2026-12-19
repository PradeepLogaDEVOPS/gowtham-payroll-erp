import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const XLSX = require('xlsx');

const path = 'backups/old_test_attendance_files/production_attendance_november_2026.xlsx';
const wb = XLSX.readFile(path);
console.log('Sheet names:', wb.SheetNames);

for (const name of wb.SheetNames) {
  const ws = wb.Sheets[name];
  const data = XLSX.utils.sheet_to_json(ws, { header: 1 });
  console.log(`\nSheet: ${name}, Total rows: ${data.length}`);
  if (data.length > 0) {
    console.log('Row 0 (headers):', data[0]?.slice(0, 15));
    if (data.length > 1) {
      console.log('Row 1 (sample):', data[1]?.slice(0, 15));
    }
  }
}
