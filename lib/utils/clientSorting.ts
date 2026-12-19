/**
 * Shared Client Code comparator & sorting helpers used across server APIs,
 * repositories, hooks, and UI tables/dropdowns.
 *
 * Ensures consistent ascending numeric Client Code order everywhere:
 * e.g. CC-001, CC-002, ..., CC-009, CC-010, ..., CC-025.
 */

export interface ClientCodeSortable {
  code?: string | null;
  companyCode?: string | null;
  clientCode?: string | null;
  client_code?: string | null;
  name?: string | null;
  clientName?: string | null;
  client_name?: string | null;
}

export function compareClientCodes(aCode?: string | null, bCode?: string | null): number {
  const a = (aCode || '').trim().toUpperCase();
  const b = (bCode || '').trim().toUpperCase();

  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;

  const aMatch = a.match(/^(.*?)(\d+)$/);
  const bMatch = b.match(/^(.*?)(\d+)$/);
  if (aMatch && bMatch) {
    const prefixCmp = aMatch[1].localeCompare(bMatch[1]);
    if (prefixCmp !== 0) return prefixCmp;
    const numDiff = Number(aMatch[2]) - Number(bMatch[2]);
    if (numDiff !== 0) return numDiff;
  }

  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function getSortableCode(item: ClientCodeSortable): string | null | undefined {
  return item.code ?? item.companyCode ?? item.clientCode ?? item.client_code;
}

function getSortableName(item: ClientCodeSortable): string {
  return (item.name ?? item.clientName ?? item.client_name ?? '').trim();
}

export function sortClientsByCode<T extends ClientCodeSortable>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    const codeCmp = compareClientCodes(getSortableCode(a), getSortableCode(b));
    if (codeCmp !== 0) return codeCmp;
    return getSortableName(a).localeCompare(getSortableName(b), undefined, { sensitivity: 'base' });
  });
}
