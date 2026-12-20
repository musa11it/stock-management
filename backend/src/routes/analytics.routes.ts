import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/authorize';
import { validate } from '../middleware/validate';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/apiResponse';
import { getOverview, PERIODS, type Period } from '../services/analytics.service';

const overviewSchema = z.object({
  query: z.object({
    period: z.enum(PERIODS).default('TODAY'),
    tz: z.coerce.number().int().min(-840).max(840).default(0),
  }),
  body: z.any().optional(),
  params: z.any().optional(),
});

const router = Router();
router.use(authenticate, requirePermission('reports.read'));

router.get(
  '/overview',
  validate(overviewSchema),
  asyncHandler(async (req, res) => {
    const { period, tz } = req.query as unknown as { period: Period; tz: number };
    sendSuccess(res, await getOverview(period, tz), 'Overview fetched');
  }),
);

export default router;
