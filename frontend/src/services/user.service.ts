import { createCrudService } from '@/lib/crudService';
import { apiClient } from '@/lib/apiClient';
import type { ApiResponse, User, RoleWithPermissions, Permission, PermissionEffect, UserAccess } from '@/types';

export const userService = createCrudService<User>('/users');

export async function listRoles() {
  const { data } = await apiClient.get<ApiResponse<RoleWithPermissions[]>>('/roles');
  return data.data;
}

export async function listPermissions() {
  const { data } = await apiClient.get<ApiResponse<Permission[]>>('/permissions');
  return data.data;
}

export async function createRole(input: { name: string; description?: string }) {
  const { data } = await apiClient.post<ApiResponse<RoleWithPermissions>>('/roles', input);
  return data.data;
}

export async function updateRole(id: string, input: { name?: string; description?: string }) {
  const { data } = await apiClient.patch<ApiResponse<RoleWithPermissions>>(`/roles/${id}`, input);
  return data.data;
}

export async function deleteRole(id: string) {
  await apiClient.delete(`/roles/${id}`);
}

export async function setRolePermissions(id: string, permissionKeys: string[]) {
  const { data } = await apiClient.put<ApiResponse<RoleWithPermissions>>(`/roles/${id}/permissions`, { permissionKeys });
  return data.data;
}

export async function getUserAccess(userId: string) {
  const { data } = await apiClient.get<ApiResponse<UserAccess>>(`/users/${userId}/access`);
  return data.data;
}

export async function assignUserRole(userId: string, roleId: string) {
  const { data } = await apiClient.post<ApiResponse<unknown>>(`/users/${userId}/roles`, { roleId });
  return data.data;
}

export async function removeUserRole(userId: string, roleId: string) {
  await apiClient.delete(`/users/${userId}/roles/${roleId}`);
}

export async function setUserPermissionOverride(userId: string, permissionId: string, effect: PermissionEffect, reason?: string) {
  const { data } = await apiClient.put<ApiResponse<unknown>>(`/users/${userId}/permissions/${permissionId}`, { effect, reason });
  return data.data;
}

/** Saves this one user's full permission set - the role (and everyone else on it) is not changed. */
export async function replaceUserPermissions(userId: string, permissionKeys: string[], reason?: string) {
  const { data } = await apiClient.put<ApiResponse<UserAccess>>(`/users/${userId}/permissions`, { permissionKeys, reason });
  return data.data;
}

export async function revokeUserPermissionOverride(userId: string, permissionId: string) {
  await apiClient.delete(`/users/${userId}/permissions/${permissionId}`);
}
