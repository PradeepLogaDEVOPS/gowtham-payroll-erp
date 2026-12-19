import fs from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const XLSX = require('xlsx');

const csvPath = 'backups/old_test_attendance_files/production_attendance_november_2026.csv';
const content = fs.readFileSync(csvPath, 'utf8');
const lines = content.split('\n').filter(l => l.trim().length > 0);

console.log('Total non-empty lines in CSV:', lines.length);

// Header line
console.log('Header line:', lines[0]);

let totalP = 0;
let totalPH = 0;
let totalWO = 0;
let totalA = 0;
let totalHD = 0;
let mismatchCount = 0;

const empRows = [];

for (let i = 1; i < lines.length; i++) {
  // Parse CSV line handling potential quotes
  const cols = lines[i].split(',').map(s => s.trim().replace(/^"|"$/g, ''));
  if (cols.length < 35) continue;

  const slNo = cols[1];
  const empCode = cols[2];
  const empName = cols[3];
  if (!empCode || !empCode.startsWith('GE')) continue;

  let p = 0;
  let ph = 0;
  let wo = 0;
  let a = 0;
  let hd = 0;

  // Days 1 through 30 (indices 4 through 33)
  const days = [];
  for (let d = 1; d <= 30; d++) {
    const val = (cols[3 + d] || '').toUpperCase();
    days.push(val);
    if (val === 'P') p++;
    else if (val === 'PH' || val === 'H') ph++;
    else if (val === 'WO') wo++;
    else if (val === 'A') a++;
    else if (val === 'HD') hd++;
  }

  const excelTotalWd = Number(cols[35]) || 0;
  const excelTotalOt = Number(cols[36]) || 0;

  // Formula: Pay Days = P + PH + (HD * 0.5)
  const calcPayDays = p + ph + (hd * 0.5);

  totalP += p;
  totalPH += ph;
  totalWO += wo;
  totalA += a;
  totalHD += hd;

  if (calcPayDays !== excelTotalWd) {
    mismatchCount++;
    console.log(`Mismatch for ${empCode} (${empName}): Calc PayDays = ${calcPayDays}, Excel Total W/D = ${excelTotalWd} (P=${p}, PH=${ph}, HD=${hd}, WO=${wo}, A=${a})`);
  }

  empRows.push({
    slNo,
    empCode,
    empName,
    p,
    ph,
    wo,
    a,
    hd,
    calcPayDays,
    excelTotalWd,
    excelTotalOt,
    days
  });
}

console.log(`\nProcessed ${empRows.length} employees.`);
console.log(`Aggregates across all 156 employees:`);
console.log(` - Total P: ${totalP}`);
console.log(` - Total PH: ${totalPH}`);
console.log(` - Total WO: ${totalWO}`);
console.log(` - Total A: ${totalA}`);
console.log(` - Total HD: ${totalHD}`);
console.log(`Total mismatches against Excel Total W/D: ${mismatchCount}`);
