import { apiClient } from '@/lib/apiClient';
import type { ApiResponse, Requisition, StockAvailability } from '@/types';
import { createCrudService } from '@/lib/crudService';

export const requisitionCrud = createCrudService<Requisition>('/requisitions');

export async function submitRequisition(id: string) {
  const { data } = await apiClient.post<ApiResponse<Requisition>>(`/requisitions/${id}/submit`, {});
  return data.data;
}

export async function decideRequisition(id: string, approve: boolean, rejectedReason?: string) {
  const { data } = await apiClient.post<ApiResponse<Requisition>>(`/requisitions/${id}/decide`, { approve, rejectedReason });
  return data.data;
}

export async function cancelRequisition(id: string) {
  const { data } = await apiClient.post<ApiResponse<Requisition>>(`/requisitions/${id}/cancel`, {});
  return data.data;
}

/** Non-expired stock per warehouse for these products - for the "use stock instead of buying" option. */
export async function getStockAvailability(productIds: string[]) {
  const { data } = await apiClient.get<ApiResponse<StockAvailability[]>>('/requisitions/stock-availability', { params: { productIds: productIds.join(',') } });
  return data.data;
}

/** Fills requisition lines from existing stock (own warehouse = issued out, other warehouse = transferred in). */
export async function issueRequisitionFromStock(input: { lines: { requisitionItemId: string; fromWarehouseId: string; quantity: number }[]; notes?: string }) {
  const { data } = await apiClient.post<ApiResponse<Requisition[]>>('/requisitions/issue', input);
  return data.data;
}
