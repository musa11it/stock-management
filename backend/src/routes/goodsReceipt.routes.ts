import { Router } from 'express';
import * as goodsReceiptController from '../controllers/goodsReceipt.controller';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/authorize';
import { validate } from '../middleware/validate';
import { listGoodsReceiptsSchema, reverseGoodsReceiptSchema } from '../validators/goodsReceipt.validator';
import { idParam } from '../validators/common';

const router = Router();
router.use(authenticate);

router.get('/', requirePermission('goods_receipts.read'), validate(listGoodsReceiptsSchema), goodsReceiptController.list);
router.get('/:id', requirePermission('goods_receipts.read'), validate(idParam), goodsReceiptController.getOne);
router.get('/:id/deletable', requirePermission('goods_receipts.cancel'), validate(idParam), goodsReceiptController.deletable);
// Reverse stock received by mistake (whole GRN or selected lines) - GRNs are never deleted.
router.post('/:id/reverse', requirePermission('goods_receipts.cancel'), validate(reverseGoodsReceiptSchema), goodsReceiptController.reverse);

export default router;
