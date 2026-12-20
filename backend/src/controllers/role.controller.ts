import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/apiResponse';
import * as roleService from '../services/role.service';

export const listRoles = asyncHandler(async (_req: Request, res: Response) => {
  sendSuccess(res, await roleService.listRoles(), 'Roles fetched');
});

export const listPermissions = asyncHandler(async (_req: Request, res: Response) => {
  sendSuccess(res, await roleService.listPermissions(), 'Permissions fetched');
});

export const createRole = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await roleService.createRole(req.body, req.user!.sub), 'Role created successfully', 201);
});

export const updateRole = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await roleService.updateRole(req.params.id, req.body, req.user!.sub), 'Role updated successfully');
});

export const deleteRole = asyncHandler(async (req: Request, res: Response) => {
  await roleService.deleteRole(req.params.id, req.user!.sub);
  sendSuccess(res, null, 'Role deleted successfully');
});

export const setRolePermissions = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await roleService.setRolePermissions(req.params.id, req.body.permissionKeys, req.user!.sub), 'Role permissions updated');
});
