import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import toast from 'react-hot-toast';
import { Plus, Pencil, ShieldCheck, UserX, Users as UsersIcon, X } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { Can } from '@/components/common/Can';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Badge } from '@/components/ui/Badge';
import { Pagination } from '@/components/ui/Pagination';
import { companySelection } from '@/lib/companySelection';
import { useIsPlatformAdmin } from '@/hooks/useCompanySelection';
import { userService, listRoles, listPermissions, getUserAccess, assignUserRole, removeUserRole } from '@/services/user.service';
import { getErrorMessage } from '@/lib/apiClient';
import { useAuth } from '@/hooks/useAuth';
import { UserPermissionChecklist } from './UserPermissionChecklist';
import type { BuiltInRoleName, User, UserStatus } from '@/types';
import { dateTime } from '@/lib/format';

const roleTone: Partial<Record<BuiltInRoleName, 'purple' | 'blue' | 'green' | 'slate'>> = {
  SUPER_ADMIN: 'purple',
  MANAGER: 'blue',
  STAFF: 'green',
};

const statusTone: Record<UserStatus, 'green' | 'slate' | 'red'> = {
  ACTIVE: 'green',
  INACTIVE: 'slate',
  SUSPENDED: 'red',
};

const createSchema = z.object({
  firstName: z.string().min(1, 'Required'),
  lastName: z.string().min(1, 'Required'),
  email: z.string().email('Enter a valid email'),
  phone: z.string().optional(),
  password: z.string().min(8, 'At least 8 characters'),
  roleName: z.string().min(1, 'Select a role'),
});
const updateSchema = z.object({
  firstName: z.string().min(1, 'Required'),
  lastName: z.string().min(1, 'Required'),
  phone: z.string().optional(),
  roleName: z.string().min(1, 'Select a role'),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']),
  password: z.string().refine((v) => v === '' || v.length >= 8, 'At least 8 characters').optional(),
});
type CreateValues = z.infer<typeof createSchema>;
type UpdateValues = z.infer<typeof updateSchema>;

export default function UsersPage() {
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();
  const [page, setPage] = useState(1);
  const [modalState, setModalState] = useState<{
    mode: 'create' | 'edit';
    user?: User;
  } | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<User | null>(null);
  const [accessTarget, setAccessTarget] = useState<User | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    // The company in the key: a SUPER_ADMIN switching company sees that company's users.
    queryKey: ['users', page, companySelection.get()],
    queryFn: () => userService.list({ page, limit: 15 }),
  });
  const { data: allRoles } = useQuery({ queryKey: ['roles'], queryFn: listRoles });
  const isPlatformAdmin = useIsPlatformAdmin();
  // Only the system administrator hands out full access; inside a company, people are managers or staff.
  const roles = isPlatformAdmin ? allRoles : allRoles?.filter((r) => r.name !== 'SUPER_ADMIN');

  const createMutation = useMutation({
    mutationFn: (values: CreateValues) => userService.create(values),
    onSuccess: () => {
      toast.success('User created successfully');
      queryClient.invalidateQueries({ queryKey: ['users'] });
      setModalState(null);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: UpdateValues }) => userService.update(id, { ...values, password: values.password || undefined }),
    onSuccess: () => {
      toast.success('User updated successfully');
      queryClient.invalidateQueries({ queryKey: ['users'] });
      setModalState(null);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) => userService.remove(id),
    onSuccess: () => {
      toast.success('User deactivated successfully');
      queryClient.invalidateQueries({ queryKey: ['users'] });
      setDeactivateTarget(null);
    },
    onError: (err) => {
      toast.error(getErrorMessage(err));
      setDeactivateTarget(null);
    },
  });

  const columns: Column<User>[] = [
    {
      header: 'User',
      accessor: (u) => (
        <div>
          <p className="font-medium text-slate-900">
            {u.firstName} {u.lastName}
          </p>
          <p className="text-xs text-slate-400">{u.email}</p>
        </div>
      ),
    },
    ...(isPlatformAdmin && !companySelection.get()
      ? [{ header: 'Company', accessor: (u: User) => (u.company ? u.company.name || u.company.email : <span className="text-slate-400">System admin</span>) }]
      : []),
    {
      header: 'Role',
      accessor: (u) => <Badge tone={roleTone[u.role.name as BuiltInRoleName] ?? 'slate'}>{u.role.name.replace(/_/g, ' ')}</Badge>,
    },
    {
      header: 'Status',
      accessor: (u) => <Badge tone={statusTone[u.status]}>{u.status}</Badge>,
    },
    {
      header: 'Last login',
      accessor: (u) => (u.lastLoginAt ? dateTime(u.lastLoginAt) : <span className="text-slate-400">Never</span>),
    },
    {
      header: '',
      headerClassName: 'w-28',
      accessor: (u) => (
        <div className="flex justify-end gap-1">
          <Can permission="users.read">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setAccessTarget(u);
              }}
              title="Manage access"
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              <ShieldCheck className="h-4 w-4" />
            </button>
          </Can>
          <Can permission="users.update">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setModalState({ mode: 'edit', user: u });
              }}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              <Pencil className="h-4 w-4" />
            </button>
          </Can>
          {u.role.name !== 'SUPER_ADMIN' && u.id !== currentUser?.id && (
            <Can permission="users.delete">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setDeactivateTarget(u);
                }}
                className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
              >
                <UserX className="h-4 w-4" />
              </button>
            </Can>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Users"
        description="Manage staff, managers, and administrator accounts."
        action={
          <Can permission="users.create">
            <Button onClick={() => setModalState({ mode: 'create' })}>
              <Plus className="h-4 w-4" /> New User
            </Button>
          </Can>
        }
      />

      <Card>
        {isLoading ? (
          <TableSkeleton cols={5} />
        ) : isError ? (
          <ErrorState message={getErrorMessage(error)} onRetry={refetch} />
        ) : !data || data.data.length === 0 ? (
          <EmptyState icon={UsersIcon} title="No users yet" description="Add a user to give them access to the system." />
        ) : (
          <>
            <DataTable columns={columns} data={data.data} rowKey={(u) => u.id} />
            <Pagination meta={data.meta} onPageChange={setPage} />
          </>
        )}
      </Card>

      {modalState?.mode === 'create' && (
        <UserFormModal
          title="New user"
          roleOptions={roles ?? []}
          defaultValues={{ roleName: 'STAFF' }}
          isSubmitting={createMutation.isPending}
          onClose={() => setModalState(null)}
          onSubmit={(v) => createMutation.mutate(v as CreateValues)}
          fields="create"
        />
      )}
      {modalState?.mode === 'edit' && modalState.user && (
        <UserFormModal
          title="Edit user"
          roleOptions={roles ?? []}
          roleDisabled={modalState.user.role.name === 'SUPER_ADMIN' || modalState.user.id === currentUser?.id}
          statusDisabled={modalState.user.id === currentUser?.id}
          defaultValues={{
            firstName: modalState.user.firstName,
            lastName: modalState.user.lastName,
            phone: modalState.user.phone ?? '',
            roleName: modalState.user.role.name,
            status: modalState.user.status,
          }}
          isSubmitting={updateMutation.isPending}
          onClose={() => setModalState(null)}
          onSubmit={(v) =>
            updateMutation.mutate({
              id: modalState.user!.id,
              values: v as UpdateValues,
            })
          }
          fields="edit"
        />
      )}

      {accessTarget && <ManageAccessModal user={accessTarget} onClose={() => setAccessTarget(null)} />}

      <ConfirmDialog
        isOpen={!!deactivateTarget}
        title="Deactivate user"
        message={`Are you sure you want to deactivate "${deactivateTarget?.firstName} ${deactivateTarget?.lastName}"? They will no longer be able to sign in.`}
        confirmLabel="Deactivate"
        isLoading={deactivateMutation.isPending}
        onCancel={() => setDeactivateTarget(null)}
        onConfirm={() => deactivateTarget && deactivateMutation.mutate(deactivateTarget.id)}
      />
    </div>
  );
}

function UserFormModal({
  title,
  roleOptions,
  roleDisabled,
  statusDisabled,
  defaultValues,
  isSubmitting,
  onClose,
  onSubmit,
  fields,
}: {
  title: string;
  roleOptions: { id: string; name: string }[];
  roleDisabled?: boolean;
  statusDisabled?: boolean;
  defaultValues: Partial<CreateValues & UpdateValues>;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (v: CreateValues | UpdateValues) => void;
  fields: 'create' | 'edit';
}) {
  const schema = fields === 'create' ? createSchema : updateSchema;
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CreateValues & UpdateValues>({
    resolver: zodResolver(schema as never),
    defaultValues: defaultValues as never,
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
          <Button form="user-form" type="submit" isLoading={isSubmitting}>
            {fields === 'create' ? 'Create user' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id="user-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Input label="First name" error={errors.firstName?.message} {...register('firstName')} />
          <Input label="Last name" error={errors.lastName?.message} {...register('lastName')} />
        </div>
        {fields === 'create' && <Input label="Email" type="email" error={errors.email?.message} {...register('email')} />}
        <Input label="Phone (optional)" error={errors.phone?.message} {...register('phone')} />
        {fields === 'create' && <Input label="Temporary password" type="password" error={errors.password?.message} {...register('password')} />}
        {fields === 'edit' && (
          <Input label="New password (leave blank to keep)" type="password" autoComplete="new-password" error={errors.password?.message} {...register('password')} />
        )}
        <div className="grid grid-cols-2 gap-3">
          <Select label="Role" error={errors.roleName?.message} disabled={roleDisabled} {...register('roleName')}>
            {roleOptions.map((r) => (
              <option key={r.id} value={r.name}>
                {r.name.replace(/_/g, ' ')}
              </option>
            ))}
          </Select>
          {fields === 'edit' && (
            <Select label="Status" disabled={statusDisabled} {...register('status')}>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
              <option value="SUSPENDED">Suspended</option>
            </Select>
          )}
        </div>
      </form>
    </Modal>
  );
}

function ManageAccessModal({ user, onClose }: { user: User; onClose: () => void }) {
  const { user: currentUser, hasPermission } = useAuth();
  // The backend refuses any change to your own roles/overrides (SELF_ACCESS_CHANGE) - hide the controls instead of offering them.
  const isSelf = currentUser?.id === user.id;
  const queryClient = useQueryClient();
  const [newRoleId, setNewRoleId] = useState('');

  const {
    data: access,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ['users', user.id, 'access'],
    queryFn: () => getUserAccess(user.id),
  });
  const { data: roles } = useQuery({ queryKey: ['roles'], queryFn: listRoles });
  const { data: permissions } = useQuery({
    queryKey: ['permissions', 'all'],
    queryFn: listPermissions,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['users', user.id, 'access'] });
    queryClient.invalidateQueries({ queryKey: ['users'] });
  };

  const assignMutation = useMutation({
    mutationFn: (roleId: string) => assignUserRole(user.id, roleId),
    onSuccess: () => {
      toast.success('Role assigned');
      setNewRoleId('');
      invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const removeMutation = useMutation({
    mutationFn: (roleId: string) => removeUserRole(user.id, roleId),
    onSuccess: () => {
      toast.success('Role removed');
      invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const assignableRoles = (roles ?? []).filter((r) => r.id !== access?.primaryRole.id && !access?.additionalRoles.some((ar) => ar.role.id === r.id));

  return (
    <Modal isOpen onClose={onClose} title={`Manage access - ${user.firstName} ${user.lastName}`} size="xl">
      {isLoading || !access ? (
        <p className="text-sm text-slate-500">Loading...</p>
      ) : (
        <div className="space-y-6">
          {isSelf && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-700">
              This is your own account - your roles and permissions can only be changed by another administrator.
            </p>
          )}
          <section>
            <h3 className="mb-2 text-sm font-semibold text-slate-700">Roles</h3>
            <div className="flex flex-wrap gap-1.5">
              <Badge tone="blue">{access.primaryRole.name.replace(/_/g, ' ')} (primary)</Badge>
              {access.additionalRoles.map((ar) => (
                <span key={ar.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                  {ar.role.name.replace(/_/g, ' ')}
                  {!isSelf && (
                    <Can permission="roles.assign">
                      <button onClick={() => removeMutation.mutate(ar.role.id)} className="text-slate-400 hover:text-red-600">
                        <X className="h-3 w-3" />
                      </button>
                    </Can>
                  )}
                </span>
              ))}
            </div>
            {!isSelf && (
              <Can permission="roles.assign">
                <div className="mt-2 flex gap-2">
                  <Select className="max-w-[220px]" value={newRoleId} onChange={(e) => setNewRoleId(e.target.value)}>
                    <option value="">Add a role...</option>
                    {assignableRoles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </Select>
                  <Button size="sm" disabled={!newRoleId} isLoading={assignMutation.isPending} onClick={() => newRoleId && assignMutation.mutate(newRoleId)}>
                    Add
                  </Button>
                </div>
              </Can>
            )}
          </section>

          <UserPermissionChecklist
            // Remount after a save so the ticks restart from what was actually stored.
            key={access.effectivePermissions
              .map((e) => e.key)
              .sort()
              .join(',')}
            userId={user.id}
            access={access}
            allPermissions={permissions ?? []}
            readOnly={isSelf || !hasPermission('permissions.assign')}
          />
        </div>
      )}
      <div className="mt-4 flex justify-end">
        <Button
          variant="outline"
          onClick={() => {
            refetch();
            onClose();
          }}
        >
          Close
        </Button>
      </div>
    </Modal>
  );
}
