import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAllToastTimers,
  getToastState,
  subscribeToasts,
  toast,
} from '@/components/ui/use-toast';
import {
  EMPLOYEE_SUCCESS_TOAST_DURATION_MS,
  showEmployeeSuccessToast,
} from '@/components/employees/employeeToast';

describe('Employee Management success toast auto-dismiss', () => {
  let unsubscribe: (() => void) | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    clearAllToastTimers();
    unsubscribe = subscribeToasts(() => {});
  });

  afterEach(() => {
    unsubscribe?.();
    unsubscribe = null;
    clearAllToastTimers();
    vi.useRealTimers();
  });

  it('shows the success toast immediately and auto-dismisses after 3 seconds', () => {
    const { id } = showEmployeeSuccessToast({
      title: 'Employee marked as relieved',
      description: 'Test Employee has been marked as relieved.',
    });

    const immediate = getToastState().toasts.find((t) => t.id === id);
    expect(immediate).toBeDefined();
    expect(immediate?.open).toBe(true);
    expect(immediate?.duration).toBe(EMPLOYEE_SUCCESS_TOAST_DURATION_MS);

    vi.advanceTimersByTime(2999);
    expect(getToastState().toasts.find((t) => t.id === id)?.open).toBe(true);

    vi.advanceTimersByTime(1);
    expect(getToastState().toasts.find((t) => t.id === id)?.open).toBe(false);
  });

  it('clears the previous dismissal timer and starts a fresh 3-second timer when another notification appears', () => {
    const first = showEmployeeSuccessToast({
      title: 'Employee added',
      description: 'EMP001 created successfully.',
    });

    vi.advanceTimersByTime(2000);
    expect(getToastState().toasts.find((t) => t.id === first.id)?.open).toBe(true);

    const second = showEmployeeSuccessToast({
      title: 'Employee updated',
      description: 'EMP001 updated successfully.',
    });

    // 1.5s after second toast (3.5s after first): previous timer was cleared, so both remain open
    vi.advanceTimersByTime(1500);
    expect(getToastState().toasts.find((t) => t.id === first.id)?.open).toBe(true);
    expect(getToastState().toasts.find((t) => t.id === second.id)?.open).toBe(true);

    // 3.0s after second toast: fresh timer fires and dismisses
    vi.advanceTimersByTime(1500);
    expect(getToastState().toasts.find((t) => t.id === first.id)?.open).toBe(false);
    expect(getToastState().toasts.find((t) => t.id === second.id)?.open).toBe(false);
  });

  it('cleans up timers when the toast subscriber unmounts', () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const { id } = showEmployeeSuccessToast({
      title: 'Employee updated',
      description: 'Saved.',
    });

    expect(vi.getTimerCount()).toBeGreaterThan(0);

    // Unmount last subscriber
    unsubscribe?.();
    unsubscribe = null;

    expect(clearTimeoutSpy).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);

    // Advancing timers after unmount does not mutate dismissed state
    vi.advanceTimersByTime(5000);
    expect(getToastState().toasts.find((t) => t.id === id)?.open).toBe(true);

    clearTimeoutSpy.mockRestore();
  });

  it('preserves existing behaviour for error notifications without autoDismissMs', () => {
    const errToast = toast({
      variant: 'destructive',
      title: 'Update failed',
      description: 'Please try again.',
    });

    expect(getToastState().toasts.find((t) => t.id === errToast.id)?.open).toBe(true);

    vi.advanceTimersByTime(3000);
    expect(getToastState().toasts.find((t) => t.id === errToast.id)?.open).toBe(true);
  });
});
