import { apiClient } from '@/lib/apiClient';
import type { ApiResponse, PaymentMethod, Purchase } from '@/types';
import { createCrudService } from '@/lib/crudService';

export const purchaseCrud = createCrudService<Purchase>('/purchases');

export async function receivePurchase(id: string, items?: { productId: string; receivedQty: number }[], notes?: string) {
  const { data } = await apiClient.post<ApiResponse<Purchase>>(`/purchases/${id}/receive`, { items, notes });
  return data.data;
}

export async function closePurchase(id: string, input: { purchaseItemIds?: string[]; notes?: string }) {
  const { data } = await apiClient.post<ApiResponse<Purchase>>(`/purchases/${id}/close`, input);
  return data.data;
}

export async function addPurchasePayment(id: string, input: { amount: number; method: PaymentMethod; note?: string }) {
  const { data } = await apiClient.post<ApiResponse<Purchase>>(`/purchases/${id}/payments`, input);
  return data.data;
}
