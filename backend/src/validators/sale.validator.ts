import { z } from 'zod';
import { paginationQuery } from './common';

const saleItemSchema = z.object({
  productId: z.string().uuid('Select a product'),
  quantity: z.coerce.number().positive('Must be greater than 0'),
  unitId: z.string().uuid().optional(),
  unitPrice: z.coerce.number().min(0).optional(),
});

const paymentMethod = z.enum(['CASH', 'CARD', 'MOBILE_MONEY', 'BANK_TRANSFER', 'OTHER']);

export const createSaleSchema = z.object({
  body: z.object({
    warehouseId: z.string().uuid().optional(),
    discount: z.coerce.number().min(0, 'Cannot be negative').default(0),
    tax: z.coerce.number().min(0, 'Cannot be negative').default(0),
    paymentMethod: paymentMethod.default('CASH'),
    customerName: z.string().max(150).optional(),
    customerPhone: z.string().max(40).optional(),
    amountPaid: z.coerce.number().min(0).optional(),
    items: z.array(saleItemSchema).min(1, 'Add at least one item').max(100),
  }),
  query: z.any().optional(),
  params: z.any().optional(),
});

export const paymentSchema = z.object({
  body: z.object({
    amount: z.coerce.number().positive('Must be greater than 0'),
    method: paymentMethod.default('CASH'),
    note: z.string().max(300).optional(),
  }),
  query: z.any().optional(),
  params: z.object({ id: z.string().uuid() }),
});

export const listSalesSchema = z.object({
  query: paginationQuery.extend({
    status: z.enum(['PENDING', 'COMPLETED', 'CANCELLED']).optional(),
    warehouseId: z.string().uuid().optional(),
    search: z.string().max(100).optional(),
    owing: z.coerce.boolean().optional(),
    dateFrom: z.coerce.date().optional(),
    dateTo: z.coerce.date().optional(),
  }),
  body: z.any().optional(),
  params: z.any().optional(),
});
