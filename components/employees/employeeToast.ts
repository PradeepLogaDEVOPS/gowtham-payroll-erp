import { toast } from '@/components/ui/use-toast';

export const EMPLOYEE_SUCCESS_TOAST_DURATION_MS = 3000;

/**
 * Show a success toast in Employee Management that automatically dismisses
 * after 3 seconds. Any previous auto-dismiss timer is cleared and restarted.
 */
export function showEmployeeSuccessToast(options: {
  title: string;
  description?: string;
}) {
  return toast({
    ...options,
    autoDismissMs: EMPLOYEE_SUCCESS_TOAST_DURATION_MS,
  });
}
