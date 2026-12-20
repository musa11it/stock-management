import { NextFunction, Request, Response, Router } from 'express';
import * as requisitionController from '../controllers/requisition.controller';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/authorize';
import { validate } from '../middleware/validate';
import {
  createRequisitionSchema,
  decideRequisitionSchema,
  issueFromStockSchema,
  listRequisitionsSchema,
  stockAvailabilitySchema,
  updateRequisitionSchema,
} from '../validators/requisition.validator';
import { idParam } from '../validators/common';

const router = Router();
router.use(authenticate);

/** POST /:id/decide covers both accept and reject in one endpoint - require whichever specific permission matches the requested outcome. */
function requireApproveOrReject(req: Request, res: Response, next: NextFunction) {
  const permission = req.body?.approve ? 'requisitions.approve' : 'requisitions.reject';
  return requirePermission(permission)(req, res, next);
}

router.get('/', requirePermission('requisitions.read'), validate(listRequisitionsSchema), requisitionController.list);
// Filling requisitions from existing stock instead of a PO (declared before '/:id').
router.get('/stock-availability', requirePermission('requisitions.issue'), validate(stockAvailabilitySchema), requisitionController.stockAvailability);
router.post('/issue', requirePermission('requisitions.issue'), validate(issueFromStockSchema), requisitionController.issueFromStock);
router.get('/:id', requirePermission('requisitions.read'), validate(idParam), requisitionController.getOne);
router.post('/', requirePermission('requisitions.create'), validate(createRequisitionSchema), requisitionController.create);
router.patch('/:id', requirePermission('requisitions.update'), validate(updateRequisitionSchema), requisitionController.update);
router.post('/:id/submit', requirePermission('requisitions.submit'), validate(idParam), requisitionController.submit);
router.post('/:id/decide', requireApproveOrReject, validate(decideRequisitionSchema), requisitionController.decide);
router.post('/:id/cancel', requirePermission('requisitions.update'), validate(idParam), requisitionController.cancel);

export default router;
