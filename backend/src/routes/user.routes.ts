import { Router } from 'express';
import * as userController from '../controllers/user.controller';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/authorize';
import { validate } from '../middleware/validate';
import {
  assignRoleSchema,
  createUserSchema,
  listUsersSchema,
  permissionOverrideParam,
  removeRoleParam,
  setPermissionOverrideSchema,
  replaceUserPermissionsSchema,
  updateUserSchema,
  userIdParam,
} from '../validators/user.validator';
import { idParam } from '../validators/common';

const router = Router();

router.use(authenticate);

router.get('/', requirePermission('users.read'), validate(listUsersSchema), userController.list);
router.get('/:id', requirePermission('users.read'), validate(idParam), userController.getOne);
router.post('/', requirePermission('users.create'), validate(createUserSchema), userController.create);
router.patch('/:id', requirePermission('users.update'), validate(updateUserSchema), userController.update);
router.delete('/:id', requirePermission('users.delete'), validate(idParam), userController.remove);

// Access management: additional roles + direct permission GRANT/DENY overrides.
router.get('/:id/access', requirePermission('users.read'), validate(userIdParam), userController.getAccess);
router.post('/:id/roles', requirePermission('roles.assign'), validate(assignRoleSchema), userController.assignRole);
router.delete('/:id/roles/:roleId', requirePermission('roles.assign'), validate(removeRoleParam), userController.removeRole);
// Replace this one user's whole permission set (role stays untouched) - see user.service.ts replaceUserPermissions().
router.put('/:id/permissions', requirePermission('permissions.assign'), validate(replaceUserPermissionsSchema), userController.replacePermissions);
router.put('/:id/permissions/:permissionId', requirePermission('permissions.assign'), validate(setPermissionOverrideSchema), userController.setPermissionOverride);
router.delete('/:id/permissions/:permissionId', requirePermission('permissions.assign'), validate(permissionOverrideParam), userController.revokePermissionOverride);

export default router;
