import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('P4 Verification — AppShellLayout SSR Hydration Safety', () => {
  it('defers localStorage and document.cookie reads to post-mount useEffect', () => {
    const layoutSrc = fs.readFileSync(
      path.resolve(__dirname, '../app/(app)/layout.tsx'),
      'utf8'
    );

    // Ensure initial useState does NOT read localStorage or window
    expect(layoutSrc).toContain('const [mounted, setMounted] = useState(false);');
    expect(layoutSrc).toContain('const [sidebarCollapsed, setSidebarCollapsed] = useState(false);');
    expect(layoutSrc).toContain('const [hasSessionCookie, setHasSessionCookie] = useState(false);');

    // Ensure render guard waits for mounted before rendering Sidebar/AppShell
    expect(layoutSrc).toContain('if (!mounted || loading || (!user && hasSessionCookie))');

    // Ensure localStorage and document.cookie are read inside useEffect
    const useEffectMatch = layoutSrc.match(/useEffect\(\(\) => \{[\s\S]*?setMounted\(true\);[\s\S]*?\}, \[\]\);/);
    expect(useEffectMatch).not.toBeNull();
    expect(useEffectMatch![0]).toContain('localStorage.getItem(SIDEBAR_PREF_KEY)');
    expect(useEffectMatch![0]).toContain('document.cookie.includes');
  });
});
