import type { ApiResponse } from '@/types';
import { apiClient } from '@/lib/apiClient';
import { createCrudService } from '@/lib/crudService';
import type { Category, Unit, Warehouse, Supplier, Product } from '@/types';

export const categoryService = createCrudService<Category>('/categories');
export const unitService = createCrudService<Unit>('/units');
export const warehouseService = createCrudService<Warehouse>('/warehouses');
export const supplierService = createCrudService<Supplier>('/suppliers');
export const productService = createCrudService<Product>('/products');

/** The company's own product types (typed by a manager on the product form). */
export async function listProductTypes(): Promise<string[]> {
  const { data } = await apiClient.get<ApiResponse<string[]>>('/products/types');
  return data.data;
}
