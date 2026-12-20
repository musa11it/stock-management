import { z } from 'zod';
import { paginationQuery } from './common';

// A role name is any existing Role.name now (built-in or custom - see schema.prisma Role model),
// not a closed 4-value enum; user.service.ts looks it up dynamically and 400s if it doesn't
// exist, so a plain non-empty string is the right amount of validation here.
const roleNameSchema = z.string().min(1, 'Select a role');

export const createUserSchema = z.object({
  body: z.object({
    firstName: z.string().min(1, 'First name is required').max(100),
    lastName: z.string().min(1, 'Last name is required').max(100),
    email: z.string().email('Enter a valid email').max(255),
    phone: z.string().max(30).optional(),
    password: z.string().min(8, 'At least 8 characters').max(128),
    roleName: roleNameSchema,
    managerId: z.string().uuid().optional().nullable(),
  }),
  query: z.any().optional(),
  params: z.any().optional(),
});

export const updateUserSchema = z.object({
  body: z.object({
    firstName: z.string().min(1, 'First name is required').max(100).optional(),
    lastName: z.string().min(1, 'Last name is required').max(100).optional(),
    phone: z.string().max(30).optional(),
    roleName: roleNameSchema.optional(),
    status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
    managerId: z.string().uuid().optional().nullable(),
    password: z.string().min(8, 'At least 8 characters').max(128).optional(),
  }),
  query: z.any().optional(),
  params: z.object({ id: z.string().uuid() }),
});

export const listUsersSchema = z.object({
  query: paginationQuery.extend({
    role: z.string().optional(),
    status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
  }),
  body: z.any().optional(),
  params: z.any().optional(),
});

export const userIdParam = z.object({
  params: z.object({ id: z.string().uuid() }),
  body: z.any().optional(),
  query: z.any().optional(),
});

export const assignRoleSchema = z.object({
  body: z.object({ roleId: z.string().uuid('Select a role') }),
  query: z.any().optional(),
  params: z.object({ id: z.string().uuid() }),
});

export const removeRoleParam = z.object({
  params: z.object({ id: z.string().uuid(), roleId: z.string().uuid() }),
  body: z.any().optional(),
  query: z.any().optional(),
});

export const setPermissionOverrideSchema = z.object({
  body: z.object({
    effect: z.enum(['GRANT', 'DENY']),
    reason: z.string().max(500).optional(),
  }),
  query: z.any().optional(),
  params: z.object({ id: z.string().uuid(), permissionId: z.string().uuid() }),
});

export const replaceUserPermissionsSchema = z.object({
  body: z.object({
    permissionKeys: z.array(z.string()).max(500),
    reason: z.string().max(500).optional(),
  }),
  query: z.any().optional(),
  params: z.object({ id: z.string().uuid() }),
});

export const permissionOverrideParam = z.object({
  params: z.object({ id: z.string().uuid(), permissionId: z.string().uuid() }),
  body: z.any().optional(),
  query: z.any().optional(),
});
