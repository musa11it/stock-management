import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { formResolver } from '@/lib/zodForm';
import { z } from 'zod';
import toast from 'react-hot-toast';
import { Plus, Pencil, ShieldCheck, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { Can } from '@/components/common/Can';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { Badge } from '@/components/ui/Badge';
import { listRoles, listPermissions, createRole, updateRole, deleteRole, setRolePermissions } from '@/services/user.service';
import { getErrorMessage } from '@/lib/apiClient';
import type { BuiltInRoleName, Permission, RoleWithPermissions } from '@/types';

const roleTone: Partial<Record<BuiltInRoleName, 'purple' | 'blue' | 'green' | 'slate'>> = {
  SUPER_ADMIN: 'purple',
  MANAGER: 'blue',
  STAFF: 'green',
  RETAIL_USER: 'slate',
};

export default function RolesPage() {
  const queryClient = useQueryClient();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<RoleWithPermissions | null>(null);
  const [permissionsTarget, setPermissionsTarget] = useState<RoleWithPermissions | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RoleWithPermissions | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['roles'],
    queryFn: listRoles,
  });
  const { data: permissions } = useQuery({
    queryKey: ['permissions', 'all'],
    queryFn: listPermissions,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['roles'] });

  const createMutation = useMutation({
    mutationFn: (values: { name: string; description?: string }) => createRole(values),
    onSuccess: () => {
      toast.success('Role created');
      invalidate();
      setIsCreateOpen(false);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: { name?: string; description?: string } }) => updateRole(id, values),
    onSuccess: () => {
      toast.success('Role updated');
      invalidate();
      setEditTarget(null);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteRole(id),
    onSuccess: () => {
      toast.success('Role deleted');
      invalidate();
      setDeleteTarget(null);
    },
    onError: (err) => {
      toast.error(getErrorMessage(err));
      setDeleteTarget(null);
    },
  });

  const permissionsMutation = useMutation({
    mutationFn: ({ id, keys }: { id: string; keys: string[] }) => setRolePermissions(id, keys),
    onSuccess: () => {
      toast.success('Role permissions updated');
      invalidate();
      setPermissionsTarget(null);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <div>
      <PageHeader
        title="Roles & Permissions"
        description="System roles, custom roles, and the permissions granted to each."
        action={
          <Can permission="roles.create">
            <Button onClick={() => setIsCreateOpen(true)}>
              <Plus className="h-4 w-4" /> New Role
            </Button>
          </Can>
        }
      />

      {isLoading ? (
        <Card>
          <TableSkeleton cols={2} />
        </Card>
      ) : isError ? (
        <Card>
          <ErrorState message={getErrorMessage(error)} onRetry={refetch} />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data?.map((role) => (
            <Card key={role.id}>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-slate-400" />
                  <CardTitle>
                    <Badge tone={roleTone[role.name as BuiltInRoleName] ?? 'slate'}>{role.name.replace(/_/g, ' ')}</Badge>
                  </CardTitle>
                  {!role.isSystem && <span className="text-xs text-slate-400">custom</span>}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">
                    {role._count?.users ?? 0} + {role._count?.additionalUsers ?? 0} users
                  </span>
                  <Can permission="roles.update">
                    <button onClick={() => setEditTarget(role)} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </Can>
                  {!role.isSystem && (
                    <Can permission="roles.delete">
                      <button onClick={() => setDeleteTarget(role)} className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </Can>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                {role.description && <p className="mb-2 text-xs text-slate-400">{role.description}</p>}
                {role.permissions.some((rp) => rp.permission.key === '*') ? (
                  <p className="text-sm text-slate-500">Full, unrestricted access to every module and setting.</p>
                ) : role.permissions.length === 0 ? (
                  <p className="text-sm text-slate-400">No permissions assigned.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {role.permissions.map((rp) => (
                      <span key={rp.permission.id} className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-600">
                        {rp.permission.key}
                      </span>
                    ))}
                  </div>
                )}
                {role.isSystem && role.name === 'SUPER_ADMIN' ? (
                  <p className="mt-3 text-xs text-slate-400">Locked - this role always keeps full access.</p>
                ) : (
                  <Can permission="roles.update">
                    <Button variant="outline" size="sm" className="mt-3" onClick={() => setPermissionsTarget(role)}>
                      Edit permissions
                    </Button>
                  </Can>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {isCreateOpen && (
        <RoleFormModal
          title="New role"
          isSubmitting={createMutation.isPending}
          onClose={() => setIsCreateOpen(false)}
          onSubmit={(values) => createMutation.mutate(values)}
        />
      )}

      {editTarget && (
        <RoleFormModal
          title="Edit role"
          defaultValues={{
            name: editTarget.name,
            description: editTarget.description ?? '',
          }}
          nameDisabled={editTarget.isSystem}
          isSubmitting={updateMutation.isPending}
          onClose={() => setEditTarget(null)}
          onSubmit={(values) => updateMutation.mutate({ id: editTarget.id, values })}
        />
      )}

      {permissionsTarget && (
        <RolePermissionsModal
          role={permissionsTarget}
          allPermissions={permissions ?? []}
          isSubmitting={permissionsMutation.isPending}
          onClose={() => setPermissionsTarget(null)}
          onSubmit={(keys) => permissionsMutation.mutate({ id: permissionsTarget.id, keys })}
        />
      )}

      <ConfirmDialog
        isOpen={!!deleteTarget}
        title="Delete role"
        message={`Delete "${deleteTarget?.name}"? Users assigned to it must be reassigned first.`}
        confirmLabel="Delete"
        isLoading={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      />
    </div>
  );
}

const roleFormSchema = z.object({
  name: z.string().min(1, 'Required').max(100),
  description: z.string().max(500).optional(),
});
type RoleFormValues = z.infer<typeof roleFormSchema>;

function RoleFormModal({
  title,
  defaultValues,
  nameDisabled,
  isSubmitting,
  onClose,
  onSubmit,
}: {
  title: string;
  defaultValues?: RoleFormValues;
  nameDisabled?: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (values: RoleFormValues) => void;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RoleFormValues>({
    resolver: formResolver(roleFormSchema),
    defaultValues,
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button form="role-form" type="submit" isLoading={isSubmitting}>
            Save
          </Button>
        </>
      }
    >
      <form id="role-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <Input
          label="Name"
          error={errors.name?.message}
          disabled={nameDisabled}
          hint={nameDisabled ? 'Built-in roles cannot be renamed' : undefined}
          {...register('name')}
        />
        <Textarea label="Description (optional)" rows={2} {...register('description')} />
      </form>
    </Modal>
  );
}

function RolePermissionsModal({
  role,
  allPermissions,
  isSubmitting,
  onClose,
  onSubmit,
}: {
  role: RoleWithPermissions;
  allPermissions: Permission[];
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (keys: string[]) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(role.permissions.map((rp) => rp.permission.key)));

  const byModule = useMemo(() => {
    const map = new Map<string, Permission[]>();
    for (const p of allPermissions) {
      if (!map.has(p.module)) map.set(p.module, []);
      map.get(p.module)!.push(p);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [allPermissions]);

  const toggle = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Permissions for "${role.name}"`}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onSubmit([...selected])} isLoading={isSubmitting}>
            Save permissions
          </Button>
        </>
      }
    >
      <div className="max-h-[60vh] space-y-4 overflow-y-auto">
        {byModule.map(([module, perms]) => (
          <div key={module}>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{module}</p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
              {perms.map((p) => (
                <label key={p.id} className="flex items-center gap-1.5 text-sm text-slate-700">
                  <input type="checkbox" checked={selected.has(p.key)} onChange={() => toggle(p.key)} />
                  {p.action}
                  {p.key === '*' && <span className="text-xs text-amber-600">(full access)</span>}
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
