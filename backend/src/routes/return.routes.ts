import { Router } from 'express';
import * as returnController from '../controllers/return.controller';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/authorize';
import { validate } from '../middleware/validate';
import { createReturnSchema, decideReturnSchema, listReturnsSchema } from '../validators/return.validator';
import { idParam } from '../validators/common';

const router = Router();
router.use(authenticate);

router.get('/', requirePermission('returns.read'), validate(listReturnsSchema), returnController.list);
router.get('/:id', requirePermission('returns.read'), validate(idParam), returnController.getOne);
router.post('/', requirePermission('returns.create'), validate(createReturnSchema), returnController.create);
router.post('/:id/decide', requirePermission('returns.approve'), validate(decideReturnSchema), returnController.decide);

export default router;
