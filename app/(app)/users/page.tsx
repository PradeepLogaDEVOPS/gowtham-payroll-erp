'use client';

import { useAuth } from '@/lib/hooks/useAuth';
import { UserManagementPanel } from '@/components/users/UserManagementPanel';

export default function UsersPage() {
  const { userDoc, loading } = useAuth();

  if (loading) {
    return <div className="p-6 text-sm text-slate-500">Checking permissions...</div>;
  }

  if (userDoc?.role !== 'superAdmin') {
    return (
      <div className="p-6 text-sm text-slate-600">
        Access restricted: Super Admin permissions are required to manage users.
      </div>
    );
  }

  return <UserManagementPanel />;
}
