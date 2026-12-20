import { z } from 'zod';
import { paginationQuery } from './common';

const requisitionItemSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.coerce.number().positive('Must be greater than 0'),
  notes: z.string().max(500).optional(),
});

export const createRequisitionSchema = z.object({
  body: z.object({
    warehouseId: z.string().uuid('Select a warehouse'),
    reason: z.string().max(1000).optional(),
    notes: z.string().max(1000).optional(),
    neededByDate: z.coerce.date().optional(),
    status: z.enum(['DRAFT', 'SUBMITTED']).optional(),
    items: z.array(requisitionItemSchema).min(1, 'Add at least one item').max(200),
  }),
  query: z.any().optional(),
  params: z.any().optional(),
});

export const updateRequisitionSchema = z.object({
  body: z.object({
    reason: z.string().max(1000).optional(),
    notes: z.string().max(1000).optional(),
    neededByDate: z.coerce.date().optional(),
    items: z.array(requisitionItemSchema).min(1).max(200).optional(),
  }),
  query: z.any().optional(),
  params: z.object({ id: z.string().uuid() }),
});

export const decideRequisitionSchema = z.object({
  body: z.object({
    approve: z.boolean(),
    rejectedReason: z.string().max(1000).optional(),
  }),
  query: z.any().optional(),
  params: z.object({ id: z.string().uuid() }),
});

export const listRequisitionsSchema = z.object({
  query: paginationQuery.extend({
    status: z
      .enum(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'PARTIALLY_PURCHASED', 'FULLY_PURCHASED', 'PARTIALLY_FULFILLED', 'FULFILLED', 'CLOSED', 'CANCELLED'])
      .optional(),
    requestedById: z.string().uuid().optional(),
    warehouseId: z.string().uuid().optional(),
  }),
  body: z.any().optional(),
  params: z.any().optional(),
});

export const stockAvailabilitySchema = z.object({
  query: z.object({
    // Comma-separated product ids.
    productIds: z.string().transform((v) => v.split(',').filter(Boolean)).pipe(z.array(z.string().uuid()).min(1).max(200)),
  }),
  body: z.any().optional(),
  params: z.any().optional(),
});

export const issueFromStockSchema = z.object({
  body: z.object({
    lines: z
      .array(z.object({ requisitionItemId: z.string().uuid(), fromWarehouseId: z.string().uuid(), quantity: z.number().positive() }))
      .min(1),
    notes: z.string().max(500).optional(),
  }),
  query: z.any().optional(),
  params: z.any().optional(),
});
