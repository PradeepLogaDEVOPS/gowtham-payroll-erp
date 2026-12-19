import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { EarningsEngine, invalidateEarningsLedgerCache } from '@/lib/salary/earningsEngine';
import {
  requireAuth,
  requireRole,
  requireClientAccess,
  resolveAuthorizedClientIds,
  handleApiError,
} from '@/lib/auth/serverAuth';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);

    const month = searchParams.get('month') || '2026-09';
    const clientId = searchParams.get('clientId') || undefined;
    const weeklyOffsParam = searchParams.get('weeklyOffs');
    const weeklyOffWeekdays = weeklyOffsParam
      ? weeklyOffsParam.split(',').map((x) => parseInt(x.trim(), 10)).filter((x) => !isNaN(x))
      : [0];

    const compact = searchParams.get('compact') === 'true';
    const includeUnmarked = searchParams.get('includeUnmarked') === 'true';
    const authorizedIds = resolveAuthorizedClientIds(user, clientId);
    const effectiveClientId =
      authorizedIds !== null && authorizedIds.length === 1 ? authorizedIds[0] : clientId;

    const engine = new EarningsEngine();
    const data = await engine.getMonthlyEarningsLedger({
      month,
      clientId: effectiveClientId,
      weeklyOffWeekdays,
      includeUnmarked,
    });

    const filteredResults =
      authorizedIds !== null
        ? data.results.filter((r) => authorizedIds.includes(r.clientId))
        : data.results;

    const results = compact
      ? filteredResults.map(({ calculationDetails: _omit, ...rest }) => rest)
      : filteredResults;

    return NextResponse.json({
      ok: true,
      month,
      clientId: clientId || 'all',
      calendarMetrics: data.calendarMetrics,
      results,
      summary: data.summary,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const body = await request.json();

    const month = body.month || '2026-09';
    const clientId = body.clientId || undefined;
    const authorizedIds = resolveAuthorizedClientIds(user, clientId);
    const effectiveClientId =
      authorizedIds !== null && authorizedIds.length === 1 ? authorizedIds[0] : clientId;

    const filterAuthorizedResults = <T extends { clientId: string }>(rows: T[]): T[] =>
      authorizedIds !== null ? rows.filter((r) => authorizedIds.includes(r.clientId)) : rows;

    const engine = new EarningsEngine();
    invalidateEarningsLedgerCache();

    // 0. Bulk-approve eligible submitted/pending monthly earnings records
    if (body.action === 'approve_all') {
      requireRole(user, ['superAdmin', 'admin', 'hrAdmin', 'payrollFinance']);
      if (authorizedIds !== null && authorizedIds.length !== 1) {
        return NextResponse.json(
          { ok: false, error: 'A specific authorized clientId is required for bulk approval' },
          { status: 400 }
        );
      }

      const approveRes = await engine.approveAllMonthlyEarnings({
        month,
        clientId: effectiveClientId,
        userId: user.id,
        userEmail: user.email || user.id,
        employeeIds: Array.isArray(body.employeeIds) ? body.employeeIds : undefined,
      });

      const data = await engine.getMonthlyEarningsLedger({ month, clientId: effectiveClientId });
      return NextResponse.json({
        ok: true,
        month,
        clientId: effectiveClientId || 'all',
        ...approveRes,
        results: filterAuthorizedResults(data.results),
        summary: data.summary,
      });
    }

    // 1. If executing or recalculating active formulas
    if (body.action === 'recalculate_formulas' || body.action === 'auto_execute') {
      requireRole(user, ['superAdmin', 'admin', 'hrAdmin', 'payrollFinance']);
      if (authorizedIds !== null && authorizedIds.length !== 1) {
        return NextResponse.json(
          { ok: false, error: 'A specific authorized clientId is required for formula execution' },
          { status: 400 }
        );
      }

      const { FormulaExecutionEngine } = await import('@/lib/salary/formulaExecutionEngine');
      const formulaEngine = new FormulaExecutionEngine();
      const execResult = await formulaEngine.executePeriodFormulas({
        month,
        clientId: effectiveClientId,
        forceRecalculate: Boolean(body.force),
        userEmail: user.email || user.id,
      });

      const data = await engine.getMonthlyEarningsLedger({ month, clientId: effectiveClientId });
      return NextResponse.json({
        ok: true,
        message: `Formulas executed automatically for ${execResult.updatedCount} employees (${month}).`,
        execResult,
        month,
        results: filterAuthorizedResults(data.results),
        summary: data.summary,
      });
    }

    // 2. If saving manual monthly earned inputs (batch or single)
    if (Array.isArray(body.entries) && body.entries.length > 0) {
      requireRole(user, ['superAdmin', 'admin', 'hrAdmin', 'payrollFinance']);
      for (const entry of body.entries) {
        const entryClientId = entry?.clientId || effectiveClientId;
        if (!entryClientId) {
          return NextResponse.json(
            { ok: false, error: 'clientId is required for each earnings entry' },
            { status: 400 }
          );
        }
        requireClientAccess(user, entryClientId);
      }
      const saveRes = await engine.saveMonthlyEarnedEntries(body.entries, user.email || user.id);
      const data = await engine.getMonthlyEarningsLedger({ month, clientId: effectiveClientId });

      return NextResponse.json({
        ok: true,
        message: `Successfully saved ${saveRes.savedCount} monthly earned salary entries!`,
        savedCount: saveRes.savedCount,
        month,
        results: filterAuthorizedResults(data.results),
        summary: data.summary,
      });
    }

    if (body.entry && typeof body.entry === 'object') {
      requireRole(user, ['superAdmin', 'admin', 'hrAdmin', 'payrollFinance']);
      const entryClientId = body.entry.clientId || effectiveClientId;
      if (!entryClientId) {
        return NextResponse.json(
          { ok: false, error: 'clientId is required for earnings entry' },
          { status: 400 }
        );
      }
      requireClientAccess(user, entryClientId);
      const saveRes = await engine.saveMonthlyEarnedEntries([body.entry], user.email || user.id);
      const data = await engine.getMonthlyEarningsLedger({ month, clientId: effectiveClientId });

      return NextResponse.json({
        ok: true,
        message: 'Successfully saved monthly earned salary entry!',
        savedCount: saveRes.savedCount,
        month,
        results: filterAuthorizedResults(data.results),
        summary: data.summary,
      });
    }

    // 2. Fetch current ledger without modifying
    const data = await engine.getMonthlyEarningsLedger({
      month,
      clientId: effectiveClientId,
    });

    return NextResponse.json({
      ok: true,
      message: 'Monthly earnings ledger fetched successfully',
      month,
      results: filterAuthorizedResults(data.results),
      summary: data.summary,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
