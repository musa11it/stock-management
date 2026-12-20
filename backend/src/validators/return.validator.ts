import { z } from 'zod';
import { paginationQuery } from './common';

const returnItemSchema = z.object({
  goodsReceiptItemId: z.string().uuid(),
  quantity: z.coerce.number().positive('Must be greater than 0'),
  reason: z.enum(['DAMAGED', 'EXPIRED', 'WRONG_ITEM', 'POOR_QUALITY', 'OTHER']),
  notes: z.string().max(500).optional(),
});

export const createReturnSchema = z.object({
  body: z.object({
    purchaseId: z.string().uuid('Select a purchase order'),
    notes: z.string().max(1000).optional(),
    items: z.array(returnItemSchema).min(1, 'Add at least one item').max(200),
  }),
  query: z.any().optional(),
  params: z.any().optional(),
});

export const decideReturnSchema = z.object({
  body: z.object({
    approve: z.boolean(),
  }),
  query: z.any().optional(),
  params: z.object({ id: z.string().uuid() }),
});

export const listReturnsSchema = z.object({
  query: paginationQuery.extend({
    status: z.enum(['REQUESTED', 'APPROVED', 'COMPLETED', 'REJECTED']).optional(),
    purchaseId: z.string().uuid().optional(),
    warehouseId: z.string().uuid().optional(),
    supplierId: z.string().uuid().optional(),
  }),
  body: z.any().optional(),
  params: z.any().optional(),
});
