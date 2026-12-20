import { apiClient } from '@/lib/apiClient';
import type { ApiResponse, PaymentMethod, Sale } from '@/types';
import { createCrudService } from '@/lib/crudService';

export const saleCrud = createCrudService<Sale>('/sales');

export interface NewSale {
  warehouseId?: string;
  discount?: number;
  tax?: number;
  paymentMethod: PaymentMethod;
  customerName?: string;
  customerPhone?: string;
  amountPaid?: number;
  items: { productId: string; unitId: string; quantity: number; unitPrice: number }[];
}

export async function createSale(input: NewSale) {
  const { data } = await apiClient.post<ApiResponse<Sale>>('/sales', input);
  return data.data;
}

export async function cancelSale(id: string) {
  const { data } = await apiClient.post<ApiResponse<Sale>>(`/sales/${id}/cancel`);
  return data.data;
}

export async function addSalePayment(id: string, input: { amount: number; method: PaymentMethod; note?: string }) {
  const { data } = await apiClient.post<ApiResponse<Sale>>(`/sales/${id}/payments`, input);
  return data.data;
}
