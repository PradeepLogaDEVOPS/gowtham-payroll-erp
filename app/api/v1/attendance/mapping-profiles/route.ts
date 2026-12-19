import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getDatabaseClient, queryAll, execute } from '@/lib/db/sqlite';
import { initDatabase } from '@/lib/db/schema';
import { requireAuth, requireRole, requireClientAccess, handleApiError } from '@/lib/auth/serverAuth';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);
    const clientId = searchParams.get('clientId') || '';

    if (!clientId || clientId === 'all') {
      return NextResponse.json({ ok: true, profiles: [], codeMappings: [] });
    }
    requireClientAccess(user, clientId);

    const db = getDatabaseClient();
    await initDatabase(db);

    const profiles = await queryAll(
      {
        sql: `SELECT * FROM attendance_import_templates WHERE client_id = ? AND is_active = 1 ORDER BY updated_at DESC`,
        args: [clientId],
      },
      db
    );

    const codeMappings = await queryAll(
      {
        sql: `SELECT * FROM company_attendance_code_mappings WHERE client_id = ? AND is_active = 1 ORDER BY source_code ASC`,
        args: [clientId],
      },
      db
    );

    return NextResponse.json({ ok: true, profiles, codeMappings });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin', 'operations']);

    const body = await request.json();
    const {
      clientId,
      templateName = 'Default Import Profile',
      sheetName,
      headerRow = 0,
      dateMode = 'rowwise',
      columnMapping = {},
      codeMappings = {},
    } = body;

    if (!clientId || clientId === 'all') {
      return NextResponse.json({ ok: false, error: 'A specific clientId is required' }, { status: 400 });
    }
    requireClientAccess(user, clientId);

    const db = getDatabaseClient();
    await initDatabase(db);
    const now = new Date().toISOString();

    const profileId = `tpl_${clientId}_${dateMode}`;
    await execute(
      {
        sql: `INSERT INTO attendance_import_templates (
                id, client_id, template_name, sheet_name, header_row,
                employee_id_col, date_mode, date_col, status_col,
                in_time_col, out_time_col, ot_hours_col,
                code_mappings_json, is_active, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                template_name = excluded.template_name,
                sheet_name = excluded.sheet_name,
                header_row = excluded.header_row,
                employee_id_col = excluded.employee_id_col,
                date_mode = excluded.date_mode,
                date_col = excluded.date_col,
                status_col = excluded.status_col,
                in_time_col = excluded.in_time_col,
                out_time_col = excluded.out_time_col,
                ot_hours_col = excluded.ot_hours_col,
                code_mappings_json = excluded.code_mappings_json,
                updated_at = excluded.updated_at`,
        args: [
          profileId,
          clientId,
          templateName,
          sheetName || null,
          Number(headerRow) || 0,
          columnMapping.employeeId || null,
          dateMode,
          columnMapping.date || null,
          columnMapping.status || null,
          columnMapping.inTime || null,
          columnMapping.outTime || null,
          columnMapping.otHours || null,
          JSON.stringify(codeMappings || {}),
          now,
          now,
        ],
      },
      db
    );

    if (codeMappings && typeof codeMappings === 'object') {
      for (const [rawSrc, rawTarget] of Object.entries(codeMappings)) {
        const src = String(rawSrc || '').trim().toUpperCase();
        const target = String(rawTarget || '').trim().toUpperCase();
        if (!src || !target) continue;
        await execute(
          {
            sql: `INSERT INTO company_attendance_code_mappings (
                    id, client_id, source_code, target_code, is_active, created_at, updated_at
                  ) VALUES (?, ?, ?, ?, 1, ?, ?)
                  ON CONFLICT(client_id, source_code) DO UPDATE SET
                    target_code = excluded.target_code,
                    is_active = 1,
                    updated_at = excluded.updated_at`,
            args: [`acm_${clientId}_${src}`, clientId, src, target, now, now],
          },
          db
        );
      }
    }

    return NextResponse.json({ ok: true, profileId });
  } catch (err) {
    return handleApiError(err);
  }
}
