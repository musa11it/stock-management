import { z } from 'zod';
import { paginationQuery } from './common';

const purchaseItemSchema = z.object({
  productId: z.string().uuid(),
  // In the product's base/stock unit - UNLESS purchaseUnitId is set, in which case both this and
  // unitCost are read in THAT purchase unit instead (e.g. 2 for "2 Tray @ 6,000/Tray") and
  // converted server-side. See purchase.service.ts resolvePurchaseItems().
  quantity: z.coerce.number().positive('Must be greater than 0'),
  unitCost: z.coerce.number().min(0, 'Cannot be negative'),
  // Optional: a Unit configured as one of this product's purchase-unit options.
  purchaseUnitId: z.string().uuid().optional(),
  batchNumber: z.string().max(100).optional(),
  // Single-requisition shorthand - ignored if requisitionAllocations is also given.
  requisitionItemId: z.string().uuid().optional(),
  // General form: consolidate several requisition items' outstanding quantity into this one line
  // while keeping each one's contribution traceable - see purchase.service.ts.
  requisitionAllocations: z
    .array(z.object({ requisitionItemId: z.string().uuid(), quantity: z.coerce.number().positive('Must be greater than 0') }))
    .max(50)
    .optional(),
});

export const createPurchaseSchema = z.object({
  body: z.object({
    supplierId: z.string().uuid('Select a supplier'),
    // Optional: defaults to the company's main store.
    warehouseId: z.string().uuid('Select a warehouse').optional(),
    invoiceNumber: z.string().max(100).optional(),
    purchaseDate: z.coerce.date().optional(),
    tax: z.coerce.number().min(0, 'Cannot be negative').default(0),
    discount: z.coerce.number().min(0, 'Cannot be negative').default(0),
    notes: z.string().max(1000).optional(),
    items: z.array(purchaseItemSchema).min(1, 'At least one item is required').max(200),
  }),
  query: z.any().optional(),
  params: z.any().optional(),
});

export const updatePurchaseSchema = z.object({
  body: z.object({
    supplierId: z.string().uuid().optional(),
    invoiceNumber: z.string().max(100).optional(),
    purchaseDate: z.coerce.date().optional(),
    tax: z.coerce.number().min(0, 'Cannot be negative').optional(),
    discount: z.coerce.number().min(0, 'Cannot be negative').optional(),
    notes: z.string().max(1000).optional(),
    status: z.enum(['DRAFT', 'PENDING', 'CANCELLED']).optional(),
    items: z.array(purchaseItemSchema).min(1).max(200).optional(),
  }),
  query: z.any().optional(),
  params: z.object({ id: z.string().uuid() }),
});

export const receivePurchaseSchema = z.object({
  body: z.object({
    items: z
      .array(
        z.object({
          productId: z.string().uuid(),
          receivedQty: z.coerce.number().positive('Must be greater than 0'),
        }),
      )
      .max(200)
      .optional(),
    notes: z.string().max(1000).optional(),
  }),
  query: z.any().optional(),
  params: z.object({ id: z.string().uuid() }),
});

export const closePurchaseSchema = z.object({
  body: z.object({
    purchaseItemIds: z.array(z.string().uuid()).max(200).optional(),
    notes: z.string().max(1000).optional(),
  }),
  query: z.any().optional(),
  params: z.object({ id: z.string().uuid() }),
});

export const listPurchasesSchema = z.object({
  query: paginationQuery.extend({
    status: z.enum(['DRAFT', 'PENDING', 'RECEIVED', 'PARTIALLY_RECEIVED', 'CLOSED', 'CANCELLED']).optional(),
    supplierId: z.string().uuid().optional(),
    warehouseId: z.string().uuid().optional(),
  }),
  body: z.any().optional(),
  params: z.any().optional(),
});
