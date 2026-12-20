import { z } from 'zod';
import { idParam } from './common';

export const createRoleSchema = z.object({
  body: z.object({
    name: z.string().min(1, 'Name is required').max(100),
    description: z.string().max(500).optional(),
  }),
  query: z.any().optional(),
  params: z.any().optional(),
});

export const updateRoleSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
  }),
  query: z.any().optional(),
  params: z.object({ id: z.string().uuid() }),
});

export const setRolePermissionsSchema = z.object({
  body: z.object({
    permissionKeys: z.array(z.string()).max(200),
  }),
  query: z.any().optional(),
  params: z.object({ id: z.string().uuid() }),
});

export const roleIdParam = idParam;
