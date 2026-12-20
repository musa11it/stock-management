import { z } from 'zod';
import { paginationQuery } from './common';

export const listGoodsReceiptsSchema = z.object({
  query: paginationQuery.extend({
    purchaseId: z.string().uuid().optional(),
    warehouseId: z.string().uuid().optional(),
    supplierId: z.string().uuid().optional(),
    dateFrom: z.coerce.date().optional(),
    dateTo: z.coerce.date().optional(),
  }),
  body: z.any().optional(),
  params: z.any().optional(),
});

export const reverseGoodsReceiptSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    // Omit to cancel the whole GRN; list lines to reverse just those (fully or partly).
    items: z.array(z.object({ goodsReceiptItemId: z.string().uuid(), quantity: z.number().positive() })).min(1).optional(),
    reason: z.string().trim().min(3, 'Give a reason (at least 3 characters)').max(500),
  }),
  query: z.any().optional(),
});
