import { Router } from 'express';
import * as roleController from '../controllers/role.controller';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/authorize';
import { validate } from '../middleware/validate';
import { createRoleSchema, roleIdParam, setRolePermissionsSchema, updateRoleSchema } from '../validators/role.validator';

const router = Router();
router.use(authenticate);

router.get('/', requirePermission('roles.read'), roleController.listRoles);
router.post('/', requirePermission('roles.create'), validate(createRoleSchema), roleController.createRole);
router.patch('/:id', requirePermission('roles.update'), validate(updateRoleSchema), roleController.updateRole);
router.delete('/:id', requirePermission('roles.delete'), validate(roleIdParam), roleController.deleteRole);
router.put('/:id/permissions', requirePermission('roles.update'), validate(setRolePermissionsSchema), roleController.setRolePermissions);

export default router;
