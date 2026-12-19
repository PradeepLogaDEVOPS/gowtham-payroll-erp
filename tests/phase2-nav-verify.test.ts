import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Phase 2 Navigation Optimization Verification', () => {
  const root = path.resolve(__dirname, '..');

  it('provides app/(app)/loading.tsx and heavy module route skeletons', () => {
    const required = [
      'app/(app)/loading.tsx',
      'app/(app)/salary/loading.tsx',
      'app/(app)/payroll/loading.tsx',
      'app/(app)/attendance/loading.tsx',
      'app/(app)/employees/loading.tsx',
    ];
    for (const rel of required) {
      const full = path.join(root, rel);
      expect(fs.existsSync(full)).toBe(true);
      const content = fs.readFileSync(full, 'utf8');
      expect(content).toContain('Skeleton');
    }
  });

  it('enables Sidebar hover/focus/touch prefetching in both dev and production', () => {
    const sidebar = fs.readFileSync(path.join(root, 'components/layout/Sidebar.tsx'), 'utf8');
    expect(sidebar).toContain('const handleLinkPrefetch = useCallback((href: string) => {\n    router.prefetch(href);');
    expect(sidebar).toContain('onMouseEnter={() => handleLinkPrefetch(item.href)}');
    expect(sidebar).toContain('onFocus={() => handleLinkPrefetch(item.href)}');
    expect(sidebar).toContain('onTouchStart={() => handleLinkPrefetch(item.href)}');
    expect(sidebar).toContain('setPendingHref(item.href)');
  });
});
