import type { RoleName } from '@/types';

const ROLE_LABELS: Record<RoleName, string> = {
  SUPER_ADMIN: 'Admin',
  MANAGER: 'Manager',
  STAFF: 'Staff',
};

export function roleLabel(roleName: RoleName): string {
  return ROLE_LABELS[roleName] ?? roleName.replace(/_/g, ' ');
}

/** "Staff (Jane Doe)" - the standard "who did this" display. */
export function personLabel(person: { firstName: string; lastName: string; role: { name: RoleName } } | null | undefined): string | null {
  if (!person) return null;
  return `${roleLabel(person.role.name)} (${person.firstName} ${person.lastName})`;
}
