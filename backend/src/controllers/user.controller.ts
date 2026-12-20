import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/apiResponse';
import * as userService from '../services/user.service';

export const list = asyncHandler(async (req: Request, res: Response) => {
  const { data, meta } = await userService.listUsers(req.query as unknown as Parameters<typeof userService.listUsers>[0]);
  sendSuccess(res, data, 'Users fetched', 200, meta);
});

export const getOne = asyncHandler(async (req: Request, res: Response) => {
  const user = await userService.getUserById(req.params.id);
  sendSuccess(res, user, 'User fetched');
});

export const create = asyncHandler(async (req: Request, res: Response) => {
  const user = await userService.createUser(req.body, req.user!.sub);
  sendSuccess(res, user, 'User created successfully', 201);
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  const user = await userService.updateUser(req.params.id, req.body, req.user!.sub);
  sendSuccess(res, user, 'User updated successfully');
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  await userService.deleteUser(req.params.id, req.user!.sub);
  sendSuccess(res, null, 'User deactivated successfully');
});

export const getAccess = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await userService.getUserAccess(req.params.id), 'User access fetched');
});

export const assignRole = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await userService.assignRole(req.params.id, req.body.roleId, req.user!.sub), 'Role assigned', 201);
});

export const removeRole = asyncHandler(async (req: Request, res: Response) => {
  await userService.removeRole(req.params.id, req.params.roleId, req.user!.sub);
  sendSuccess(res, null, 'Role removed');
});

export const setPermissionOverride = asyncHandler(async (req: Request, res: Response) => {
  const result = await userService.setPermissionOverride(req.params.id, req.params.permissionId, req.body.effect, req.user!.sub, req.body.reason);
  sendSuccess(res, result, `Permission ${req.body.effect === 'GRANT' ? 'granted' : 'denied'}`);
});

export const replacePermissions = asyncHandler(async (req: Request, res: Response) => {
  const result = await userService.replaceUserPermissions(req.params.id, req.body.permissionKeys, req.user!.sub, req.body.reason);
  sendSuccess(res, result, 'Permissions updated for this user');
});

export const revokePermissionOverride = asyncHandler(async (req: Request, res: Response) => {
  await userService.revokePermissionOverride(req.params.id, req.params.permissionId, req.user!.sub);
  sendSuccess(res, null, 'Override revoked');
});
