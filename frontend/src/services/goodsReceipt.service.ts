import { apiClient } from '@/lib/apiClient';
import type { ApiResponse, GoodsReceipt, GoodsReceiptDeletableLine } from '@/types';
import { createCrudService } from '@/lib/crudService';

/** GRNs are created as a side effect of purchase.service.ts receivePurchase() and are never deleted - only reversed. */
export const goodsReceiptCrud = createCrudService<GoodsReceipt>('/goods-receipts');

/** Takes stock received by mistake back out. Omit `items` to cancel the whole GRN. */
export async function reverseGoodsReceipt(id: string, input: { items?: { goodsReceiptItemId: string; quantity: number }[]; reason: string }) {
  const { data } = await apiClient.post<ApiResponse<GoodsReceipt>>(`/goods-receipts/${id}/reverse`, input);
  return data.data;
}

/** Exactly how much of each line can be deleted right now (after supplier returns and stock already used). */
export async function getGoodsReceiptDeletable(id: string) {
  const { data } = await apiClient.get<ApiResponse<GoodsReceiptDeletableLine[]>>(`/goods-receipts/${id}/deletable`);
  return data.data;
}
