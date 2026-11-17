import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: 'qelanto-payroll-erp',
    timezone: 'Asia/Kolkata',
  });
}
