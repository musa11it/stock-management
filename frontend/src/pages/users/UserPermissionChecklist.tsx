import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { RotateCcw, Search } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { replaceUserPermissions } from '@/services/user.service';
import { getErrorMessage } from '@/lib/apiClient';
import { cn } from '@/lib/cn';
import type { Permission, UserAccess } from '@/types';

type RowState = 'role' | 'removed' | 'extra' | 'none';

/**
 * One user's permissions as a checklist. Ticks start from what they have now; unticking something
 * their role gives removes it for THIS user only, ticking something extra adds it for THIS user
 * only. The role itself (and everyone else on it) is never changed - see user.service.ts
 * replaceUserPermissions() on the backend.
 */
export function UserPermissionChecklist({
  userId,
  access,
  allPermissions,
  readOnly,
}: {
  userId: string;
  access: UserAccess;
  allPermissions: Permission[];
  readOnly: boolean;
}) {
  const queryClient = useQueryClient();
  const roleKeys = useMemo(() => new Set(access.rolePermissions), [access.rolePermissions]);
  const initial = useMemo(() => new Set(access.effectivePermissions.map((e) => e.key)), [access.effectivePermissions]);
  const [selected, setSelected] = useState<Set<string>>(initial);
  const [search, setSearch] = useState('');
  const [onlyDifferences, setOnlyDifferences] = useState(false);
  const [reason, setReason] = useState('');

  const roleNames = [access.primaryRole.name, ...access.additionalRoles.map((ar) => ar.role.name)].map((n) => n.replace(/_/g, ' ')).join(' + ');

  const stateOf = (key: string): RowState => {
    const fromRole = roleKeys.has(key);
    const on = selected.has(key);
    if (fromRole) return on ? 'role' : 'removed';
    return on ? 'extra' : 'none';
  };

  const permissions = allPermissions.filter((p) => p.key !== '*');
  const extraCount = permissions.filter((p) => stateOf(p.key) === 'extra').length;
  const removedCount = permissions.filter((p) => stateOf(p.key) === 'removed').length;
  const dirty = selected.size !== initial.size || [...selected].some((k) => !initial.has(k));

  const byModule = useMemo(() => {
    const term = search.trim().toLowerCase();
    const map = new Map<string, Permission[]>();
    for (const p of permissions) {
      if (term && !p.key.toLowerCase().includes(term)) continue;
      if (onlyDifferences && !['removed', 'extra'].includes(stateOf(p.key))) continue;
      if (!map.has(p.module)) map.set(p.module, []);
      map.get(p.module)!.push(p);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permissions, search, onlyDifferences, selected]);

  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const setModule = (perms: Permission[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const p of perms) {
        if (on) next.add(p.key);
        else next.delete(p.key);
      }
      return next;
    });

  const saveMutation = useMutation({
    mutationFn: () => replaceUserPermissions(userId, [...selected], reason.trim() || undefined),
    onSuccess: () => {
      toast.success('Permissions saved for this user only');
      setReason('');
      queryClient.invalidateQueries({ queryKey: ['users', userId, 'access'] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-700">Permissions for this user</h3>
          <p className="text-xs text-slate-500">
            Starts from the <span className="font-medium">{roleNames}</span> role. Changes here apply to this user only - the role and everyone else on it stay
            the same.
          </p>
        </div>
        <div className="flex gap-2 text-xs">
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-700">{extraCount} extra</span>
          <span className="rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-700">{removedCount} removed</span>
        </div>
      </div>

      <div className="mb-2 flex flex-wrap items-center gap-3">
        <div className="relative max-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input className="pl-8" placeholder="Search permissions" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <input type="checkbox" checked={onlyDifferences} onChange={(e) => setOnlyDifferences(e.target.checked)} />
          Only show differences from the role
        </label>
      </div>

      <div className="max-h-[45vh] space-y-3 overflow-y-auto rounded-lg border border-slate-200 p-3">
        {byModule.length === 0 && <p className="text-xs text-slate-400">Nothing to show.</p>}
        {byModule.map(([module, perms]) => {
          const allOn = perms.every((p) => selected.has(p.key));
          return (
            <div key={module}>
              <div className="mb-1 flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{module.replace(/_/g, ' ')}</p>
                {!readOnly && (
                  <button type="button" className="text-xs text-brand-600 hover:underline" onClick={() => setModule(perms, !allOn)}>
                    {allOn ? 'Untick all' : 'Tick all'}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
                {perms.map((p) => {
                  const state = stateOf(p.key);
                  return (
                    <label
                      key={p.id}
                      className={cn(
                        'flex items-center gap-1.5 rounded-md px-2 py-1 text-sm',
                        state === 'removed' && 'bg-red-50 text-red-700',
                        state === 'extra' && 'bg-emerald-50 text-emerald-800',
                        state === 'role' && 'text-slate-700',
                        state === 'none' && 'text-slate-400',
                        !readOnly && 'cursor-pointer',
                      )}
                    >
                      <input type="checkbox" checked={selected.has(p.key)} disabled={readOnly} onChange={() => toggle(p.key)} />
                      <span className={cn(state === 'removed' && 'line-through')}>{p.action}</span>
                      {state === 'removed' && <span className="ml-auto text-[10px] font-medium uppercase">removed</span>}
                      {state === 'extra' && <span className="ml-auto text-[10px] font-medium uppercase">extra</span>}
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {!readOnly && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Input className="max-w-[260px]" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button
            variant="outline"
            size="sm"
            disabled={extraCount === 0 && removedCount === 0}
            onClick={() => setSelected(new Set(access.rolePermissions))}
            title="Tick exactly what the role gives - removes every extra/removed change for this user"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset to role defaults
          </Button>
          {dirty && (
            <Button variant="ghost" size="sm" onClick={() => setSelected(initial)}>
              Discard changes
            </Button>
          )}
          <Button size="sm" className="ml-auto" disabled={!dirty} isLoading={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
            Save for this user
          </Button>
        </div>
      )}
    </section>
  );
}
