'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  UserCog,
  Plus,
  Pencil,
  ShieldCheck,
  UserCheck,
  UserX,
  Trash2,
  Lock,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '@/lib/hooks/useAuth';
import { PageHeader } from '@/components/shared/PageHeader';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { toast } from '@/components/ui/use-toast';
import { formatDateTime } from '@/lib/utils';

interface ManagedUser {
  id: string;
  email: string;
  display_name: string;
  role: 'superAdmin' | 'admin' | string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

let inFlightUsersPromise: Promise<ManagedUser[]> | null = null;

export function UserManagementPanel() {
  const { userDoc, loading: authLoading } = useAuth();
  const isSuperAdmin = userDoc?.role === 'superAdmin';

  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<ManagedUser | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'admin' | 'superAdmin'>('admin');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [confirmAction, setConfirmAction] = useState<{
    type: 'deactivate' | 'activate' | 'role' | 'delete';
    target: ManagedUser;
    nextRole?: 'admin' | 'superAdmin';
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const loadUsers = useCallback(async () => {
    if (!isSuperAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      if (!inFlightUsersPromise) {
        inFlightUsersPromise = fetch('/api/v1/users', { cache: 'no-store', credentials: 'same-origin' })
          .then(async (res) => {
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.ok) {
              throw new Error(json?.error || `Failed to load user accounts (${res.status})`);
            }
            return (json.users || []) as ManagedUser[];
          })
          .finally(() => {
            inFlightUsersPromise = null;
          });
      }
      const loadedUsers = await inFlightUsersPromise;
      setUsers(loadedUsers);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load user accounts.');
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!authLoading) {
      loadUsers();
    }
  }, [authLoading, loadUsers]);

  function openCreate() {
    setEditingUser(null);
    setDisplayName('');
    setEmail('');
    setRole('admin');
    setPassword('');
    setFormError(null);
    setFieldErrors({});
    setFormOpen(true);
  }

  function openEdit(target: ManagedUser) {
    setEditingUser(target);
    setDisplayName(target.display_name);
    setEmail(target.email);
    setRole(target.role === 'superAdmin' ? 'superAdmin' : 'admin');
    setPassword('');
    setFormError(null);
    setFieldErrors({});
    setFormOpen(true);
  }

  async function handleSaveForm(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    setFieldErrors({});
    try {
      if (editingUser) {
        const payload: Record<string, any> = {
          displayName: displayName.trim(),
          email: email.trim(),
        };
        if (password.trim()) {
          payload.password = password;
        }
        const res = await fetch(`/api/v1/users/${encodeURIComponent(editingUser.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) {
          if (json?.fieldErrors) setFieldErrors(json.fieldErrors);
          throw new Error(json?.error || 'Failed to update user account.');
        }
        toast({ title: 'Account updated', description: `${json.user.email} has been updated.` });
      } else {
        const res = await fetch('/api/v1/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            displayName: displayName.trim(),
            email: email.trim(),
            role,
            password,
          }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) {
          if (json?.fieldErrors) setFieldErrors(json.fieldErrors);
          throw new Error(json?.error || 'Failed to create user account.');
        }
        toast({ title: 'Account created', description: `${json.user.email} (${json.user.role}) created.` });
      }
      setFormOpen(false);
      await loadUsers();
    } catch (err: any) {
      setFormError(err?.message || 'Operation failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmedMutation() {
    if (!confirmAction) return;
    const { type, target, nextRole } = confirmAction;
    setConfirmLoading(true);
    try {
      if (type === 'delete') {
        const res = await fetch(`/api/v1/users/${encodeURIComponent(target.id)}`, {
          method: 'DELETE',
          credentials: 'same-origin',
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) throw new Error(json?.error || 'Failed to delete account.');
        toast({ title: 'Account deleted', description: `${target.email} was safely deleted.` });
      } else {
        const payload =
          type === 'deactivate'
            ? { isActive: false }
            : type === 'activate'
            ? { isActive: true }
            : { role: nextRole };
        const res = await fetch(`/api/v1/users/${encodeURIComponent(target.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) throw new Error(json?.error || 'Failed to update account.');
        toast({
          title: 'Account updated',
          description:
            type === 'deactivate'
              ? `${target.email} deactivated and sessions revoked.`
              : type === 'activate'
              ? `${target.email} reactivated.`
              : `${target.email} role changed to ${nextRole}.`,
        });
      }
      setConfirmAction(null);
      await loadUsers();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Action blocked',
        description: err?.message || 'Unable to complete action.',
      });
      setConfirmAction(null);
    } finally {
      setConfirmLoading(false);
    }
  }

  if (authLoading) {
    return <div className="p-6 text-sm text-slate-500">Verifying Super Admin permissions…</div>;
  }

  if (!isSuperAdmin) {
    return (
      <Card className="max-w-xl mx-auto mt-6 border-amber-200 bg-amber-50/40">
        <CardHeader>
          <div className="flex items-center gap-2 text-amber-800">
            <Lock className="h-5 w-5" />
            <CardTitle className="text-base">Restricted Access — Super Admin Only</CardTitle>
          </div>
          <CardDescription>
            Your account has full operational ERP access, but User Management is strictly restricted to the Main Super Admin.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="User Management"
        description="Manage Main Super Admin and Admin accounts (four-user SQLite access control)."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={loadUsers} disabled={loading}>
              <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button size="sm" onClick={openCreate} className="bg-[#14263F] hover:bg-[#1C314E] text-white">
              <Plus className="h-4 w-4 mr-1.5" />
              Create Account
            </Button>
          </div>
        }
      />

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <UserCog className="h-4 w-4 text-[#14263F]" />
            ERP Login Accounts ({loading && users.length === 0 ? '…' : users.length})
          </CardTitle>
          <CardDescription>
            All active Super Admin and Admin accounts share identical operational access across ERP modules. Only Super Admins can manage accounts or view sensitive audit logs.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last Updated</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-sm text-slate-500">
                      Loading accounts…
                    </TableCell>
                  </TableRow>
                ) : users.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-sm text-slate-500">
                      No user accounts found.
                    </TableCell>
                  </TableRow>
                ) : (
                  users.map((u) => {
                    const isSelf = u.id === userDoc?.uid;
                    const active = u.is_active === 1;
                    const nextRole: 'admin' | 'superAdmin' = u.role === 'superAdmin' ? 'admin' : 'superAdmin';
                    return (
                      <TableRow key={u.id}>
                        <TableCell className="font-medium">
                          {u.display_name}
                          {isSelf && (
                            <Badge variant="outline" className="ml-2 text-[10px]">
                              You
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-slate-700">{u.email}</TableCell>
                        <TableCell>
                          {u.role === 'superAdmin' ? (
                            <Badge className="bg-[#14263F] text-[#D4AF37] hover:bg-[#14263F]">
                              <ShieldCheck className="h-3 w-3 mr-1" />
                              Super Admin
                            </Badge>
                          ) : (
                            <Badge variant="secondary">Admin</Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          {active ? (
                            <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-50">
                              Active
                            </Badge>
                          ) : (
                            <Badge className="bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-100">
                              Inactive
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-slate-500">
                          {formatDateTime(u.updated_at)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openEdit(u)}
                              title="Edit details or reset password"
                            >
                              <Pencil className="h-3.5 w-3.5 mr-1" />
                              Edit
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={isSelf}
                              onClick={() =>
                                setConfirmAction({
                                  type: 'role',
                                  target: u,
                                  nextRole,
                                })
                              }
                              title={isSelf ? 'Cannot change your own role' : `Change role to ${nextRole}`}
                            >
                              <ShieldCheck className="h-3.5 w-3.5 mr-1" />
                              {u.role === 'superAdmin' ? 'Set Admin' : 'Promote'}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={isSelf}
                              onClick={() =>
                                setConfirmAction({
                                  type: active ? 'deactivate' : 'activate',
                                  target: u,
                                })
                              }
                              title={isSelf ? 'Cannot deactivate your own account' : active ? 'Deactivate' : 'Activate'}
                            >
                              {active ? (
                                <>
                                  <UserX className="h-3.5 w-3.5 mr-1 text-amber-600" />
                                  Deactivate
                                </>
                              ) : (
                                <>
                                  <UserCheck className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                                  Activate
                                </>
                              )}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={isSelf}
                              className="text-red-600 hover:text-red-700 hover:bg-red-50"
                              onClick={() => setConfirmAction({ type: 'delete', target: u })}
                              title={isSelf ? 'Cannot delete your own account' : 'Delete account'}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingUser ? 'Edit Account' : 'Create User Account'}</DialogTitle>
            <DialogDescription>
              {editingUser
                ? 'Update account profile or optionally set a new password (revokes active sessions).'
                : 'Create an Admin or Super Admin login. Passwords require 10+ chars with uppercase, lowercase, digit, and symbol.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveForm} className="space-y-4">
            {formError && (
              <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {formError}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="user-display-name">Display Name</Label>
              <Input
                id="user-display-name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Operations Admin 02"
                required
              />
              {fieldErrors.displayName && (
                <p className="text-xs text-red-600">{fieldErrors.displayName}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="user-email">Login Email</Label>
              <Input
                id="user-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                required
              />
              {fieldErrors.email && (
                <p className="text-xs text-red-600">{fieldErrors.email}</p>
              )}
            </div>

            {!editingUser && (
              <div className="space-y-1.5">
                <Label htmlFor="user-role">Role</Label>
                <Select value={role} onValueChange={(v) => setRole(v as 'admin' | 'superAdmin')}>
                  <SelectTrigger id="user-role">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin">Admin (Operational Access)</SelectItem>
                    <SelectItem value="superAdmin">Super Admin (Full + User Management)</SelectItem>
                  </SelectContent>
                </Select>
                {fieldErrors.role && (
                  <p className="text-xs text-red-600">{fieldErrors.role}</p>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="user-password">
                {editingUser ? 'New Password (optional)' : 'Initial Password'}
              </Label>
              <Input
                id="user-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={editingUser ? 'Leave blank to keep existing password' : 'Min 10 chars (A-Z, a-z, 0-9, symbol)'}
                required={!editingUser}
              />
              {fieldErrors.password && (
                <p className="text-xs text-red-600">{fieldErrors.password}</p>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)} disabled={submitting}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting} className="bg-[#14263F] hover:bg-[#1C314E] text-white">
                {submitting ? 'Saving…' : editingUser ? 'Save Changes' : 'Create Account'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => !open && setConfirmAction(null)}
        title={
          confirmAction?.type === 'delete'
            ? 'Delete User Account?'
            : confirmAction?.type === 'deactivate'
            ? 'Deactivate User Account?'
            : confirmAction?.type === 'activate'
            ? 'Reactivate User Account?'
            : 'Change Account Role?'
        }
        description={
          confirmAction
            ? confirmAction.type === 'delete'
              ? `Permanently delete ${confirmAction.target.email} and revoke all active sessions?`
              : confirmAction.type === 'deactivate'
              ? `Deactivate ${confirmAction.target.email} and immediately revoke all active sessions?`
              : confirmAction.type === 'activate'
              ? `Reactivate ${confirmAction.target.email} so they can sign in again?`
              : `Change role for ${confirmAction.target.email} to ${confirmAction.nextRole}? Active sessions will be revoked.`
            : ''
        }
        confirmLabel={confirmAction?.type === 'delete' ? 'Delete Account' : 'Confirm'}
        destructive={confirmAction?.type === 'delete' || confirmAction?.type === 'deactivate'}
        loading={confirmLoading}
        onConfirm={handleConfirmedMutation}
      />
    </div>
  );
}
