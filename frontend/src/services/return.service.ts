import { apiClient } from '@/lib/apiClient';
import type { ApiResponse, PurchaseReturn, ReturnReason } from '@/types';
import { createCrudService } from '@/lib/crudService';

export interface CreateReturnInput {
  purchaseId: string;
  notes?: string;
  items: { goodsReceiptItemId: string; quantity: number; reason: ReturnReason; notes?: string }[];
}

export const returnCrud = createCrudService<PurchaseReturn, CreateReturnInput>('/returns');

export async function decideReturn(id: string, approve: boolean) {
  const { data } = await apiClient.post<ApiResponse<PurchaseReturn>>(`/returns/${id}/decide`, { approve });
  return data.data;
}
