import { apiClient } from '@/lib/apiClient';
import type { ApiResponse, StockMovementType } from '@/types';

export type Period = 'TODAY' | 'WEEK' | 'MONTH' | 'YEAR' | 'ALL';

export interface VendorSummary {
  supplierId: string;
  name: string;
  orders: number;
  received: number;
  paid: number;
  owed: number;
  productCount: number;
  soldRevenue: number;
}

export interface ProductSummary {
  productId: string;
  name: string;
  category: string;
  unit: string;
  purchased: number;
  purchasedValue: number;
  produced: number;
  sold: number;
  revenue: number;
  cost: number;
  profit: number;
  used: number;
  wasted: number;
  returned: number;
  onHand: number;
  stockValue: number;
  lowStock: boolean;
  vendors: string[];
}

export interface Activity {
  id: string;
  at: string;
  type: StockMovementType;
  product: string;
  unit: string;
  quantity: number;
  location: string;
  by: string;
}

export interface TrendPoint {
  date: string;
  sales: number;
  purchases: number;
  expenses: number;
}

export interface Overview {
  period: Period;
  from: string | null;
  money: {
    revenue: number;
    cogs: number;
    grossProfit: number;
    expenses: number;
    wastage: number;
    used: number;
    adjustments: number;
    netProfit: number;
    purchased: number;
    produced: number;
    cashIn: number;
    paidVendors: number;
    cashOut: number;
    customersOwe: number;
    weOwe: number;
    stockValue: number;
    salesCount: number;
  };
  trend: TrendPoint[];
  vendors: VendorSummary[];
  products: ProductSummary[];
  activity: Activity[];
}

export async function fetchOverview(period: Period) {
  // The offset lets the server start "today" at this device's midnight.
  const { data } = await apiClient.get<ApiResponse<Overview>>('/analytics/overview', {
    params: { period, tz: new Date().getTimezoneOffset() },
  });
  return data.data;
}
