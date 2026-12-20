import { Prisma, StockMovementType } from '@prisma/client';
import { prisma } from '../config/database';

/**
 * The one place business numbers are calculated (dashboard and reports). Everything is derived
 * from what actually happened: the stock ledger (valued at the cost recorded on each movement),
 * completed sales, payments and expenses.
 */

export const PERIODS = ['TODAY', 'WEEK', 'MONTH', 'YEAR', 'ALL'] as const;
export type Period = (typeof PERIODS)[number];

const DAY = 24 * 60 * 60 * 1000;
const n = (d: Prisma.Decimal | null | undefined) => d?.toNumber() ?? 0;
const round = (v: number, places = 2) => Math.round(v * 10 ** places) / 10 ** places;

/**
 * Start of the period in the viewer's own timezone. `tz` is JavaScript's getTimezoneOffset()
 * (minutes to add to local time to get UTC; Kigali is -120) - the server itself runs in UTC.
 */
export function periodStart(period: Period, tz = 0, now = new Date()): Date | undefined {
  if (period === 'ALL') return undefined;
  const local = new Date(now.getTime() - tz * 60_000);
  local.setUTCHours(0, 0, 0, 0);
  if (period === 'WEEK') local.setUTCDate(local.getUTCDate() - ((local.getUTCDay() + 6) % 7)); // Monday
  if (period === 'MONTH') local.setUTCDate(1);
  if (period === 'YEAR') local.setUTCMonth(0, 1);
  return new Date(local.getTime() + tz * 60_000);
}

interface ProductRow {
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

export async function getOverview(period: Period, tz = 0) {
  const from = periodStart(period, tz);
  const createdAt = from ? { gte: from } : undefined;

  const [products, movements, sales, expenses, payments, purchases, allSales] = await Promise.all([
    prisma.product.findMany({ include: { unit: true, category: true, inventories: true } }),
    prisma.stockMovement.findMany({
      where: { createdAt },
      orderBy: { createdAt: 'desc' },
      include: { warehouse: { select: { name: true } }, createdBy: { select: { firstName: true, lastName: true } } },
    }),
    prisma.sale.findMany({ where: { createdAt, status: 'COMPLETED' }, include: { items: true } }),
    prisma.expense.findMany({ where: { createdAt, status: 'PAID' } }),
    prisma.payment.findMany({ where: { createdAt }, include: { sale: { select: { status: true } } } }),
    prisma.purchase.findMany({ where: { status: { not: 'CANCELLED' } }, include: { supplier: true, items: true, returns: { select: { id: true } } } }),
    prisma.sale.findMany({ where: { status: 'COMPLETED' }, select: { total: true, amountPaid: true, customerName: true } }),
  ]);

  const rows = new Map<string, ProductRow>(
    products.map((p) => {
      const onHand = p.inventories.reduce((sum, i) => sum + n(i.quantity), 0);
      const stockValue = p.inventories.reduce((sum, i) => sum + n(i.quantity) * (n(i.averageCost) || n(p.costPrice)), 0);
      return [
        p.id,
        {
          productId: p.id,
          name: p.name,
          category: p.category.name,
          unit: p.unit.abbreviation,
          purchased: 0,
          purchasedValue: 0,
          produced: 0,
          sold: 0,
          revenue: 0,
          cost: 0,
          profit: 0,
          used: 0,
          wasted: 0,
          returned: 0,
          onHand,
          stockValue,
          lowStock: p.isActive && onHand <= n(p.minimumStock),
          vendors: [],
        },
      ];
    }),
  );
  const costPrice = new Map(products.map((p) => [p.id, n(p.costPrice)]));

  // Vendors: who each purchase (and each return) belongs to.
  const supplierOfPurchase = new Map(purchases.map((p) => [p.id, p.supplierId]));
  const supplierOfReturn = new Map(purchases.flatMap((p) => p.returns.map((r) => [r.id, p.supplierId] as const)));
  const vendors = new Map<string, { supplierId: string; name: string; orders: number; received: number; returned: number; paid: number; owed: number; products: Set<string> }>();
  let weOwe = 0;
  for (const p of purchases) {
    const vendor = vendors.get(p.supplierId) ?? {
      supplierId: p.supplierId,
      name: p.supplier.name,
      orders: 0,
      received: 0,
      returned: 0,
      paid: 0,
      owed: 0,
      products: new Set<string>(),
    };
    vendors.set(p.supplierId, vendor);
    if (!from || p.createdAt >= from) vendor.orders += 1;
    for (const item of p.items) {
      vendor.products.add(item.productId);
      const row = rows.get(item.productId);
      if (row && !row.vendors.includes(p.supplier.name)) row.vendors.push(p.supplier.name);
    }
    // Owed only for goods that arrived; what was sent back is not owed.
    if (['RECEIVED', 'PARTIALLY_RECEIVED', 'CLOSED'].includes(p.status)) {
      const returnedValue = p.items.reduce((sum, i) => sum + n(i.returnedQty) * n(i.unitCost), 0);
      const owed = Math.max(0, n(p.total) - returnedValue - n(p.amountPaid));
      vendor.owed += owed;
      weOwe += owed;
    }
  }

  const completed = new Set(sales.map((s) => s.id));
  let purchased = 0;
  let produced = 0;
  let cogs = 0;
  let wastage = 0;
  let used = 0;
  let adjustments = 0;

  for (const m of movements) {
    const row = rows.get(m.productId);
    const quantity = n(m.quantity);
    const value = quantity * (m.unitCost === null ? (costPrice.get(m.productId) ?? 0) : n(m.unitCost));
    const referenceId = m.referenceId ?? '';
    switch (m.type) {
      case 'PURCHASE': {
        purchased += value;
        if (row) {
          row.purchased += quantity;
          row.purchasedValue += value;
        }
        const vendor = vendors.get(supplierOfPurchase.get(referenceId) ?? '');
        if (vendor) vendor.received += value;
        break;
      }
      case 'RETURN_TO_SUPPLIER': {
        purchased += value;
        if (row) row.returned -= quantity;
        const vendor = vendors.get(supplierOfReturn.get(referenceId) ?? '');
        if (vendor) vendor.returned -= value;
        break;
      }
      case 'SALE':
        if (completed.has(referenceId)) {
          cogs -= value;
          if (row) {
            row.sold -= quantity;
            row.cost -= value;
          }
        }
        break;
      case 'PRODUCTION_YIELD':
        produced += value;
        if (row) row.produced += quantity;
        break;
      case 'PRODUCTION_CONSUME':
        if (row) row.used -= quantity;
        break;
      case 'CONSUMPTION':
        used -= value;
        if (row) row.used -= quantity;
        break;
      case 'WASTAGE':
        wastage -= value;
        if (row) row.wasted -= quantity;
        break;
      case 'ADJUSTMENT':
        // Returning a cancelled sale's stock is not a gain.
        if (m.referenceType !== 'SALE') adjustments += value;
        break;
      default:
        break; // transfers move stock between locations without changing what the business owns
    }
  }

  // Revenue per product: each sale's lines, scaled so discount and tax are shared fairly.
  for (const sale of sales) {
    const share = n(sale.subtotal) > 0 ? n(sale.total) / n(sale.subtotal) : 1;
    for (const item of sale.items) {
      const row = item.productId ? rows.get(item.productId) : undefined;
      if (row) row.revenue += n(item.total) * share;
    }
  }

  const revenue = sales.reduce((sum, s) => sum + n(s.total), 0);
  const expenseTotal = expenses.reduce((sum, e) => sum + n(e.amount), 0);
  const cashIn = payments.filter((p) => p.saleId && p.sale?.status !== 'CANCELLED').reduce((sum, p) => sum + n(p.amount), 0);
  const paidVendors = payments.filter((p) => p.purchaseId).reduce((sum, p) => sum + n(p.amount), 0);
  for (const p of payments) {
    const vendor = p.purchaseId ? vendors.get(supplierOfPurchase.get(p.purchaseId) ?? '') : undefined;
    if (vendor) vendor.paid += n(p.amount);
  }
  const customersOwe = allSales.reduce((sum, s) => sum + Math.max(0, n(s.total) - n(s.amountPaid)), 0);

  const productRows = [...rows.values()].map((r) => ({
    ...r,
    purchased: round(r.purchased, 3),
    purchasedValue: round(r.purchasedValue),
    produced: round(r.produced, 3),
    sold: round(r.sold, 3),
    revenue: round(r.revenue),
    cost: round(r.cost),
    profit: round(r.revenue - r.cost),
    used: round(r.used, 3),
    wasted: round(r.wasted, 3),
    returned: round(r.returned, 3),
    onHand: round(r.onHand, 3),
    stockValue: round(r.stockValue),
  }));
  const productName = new Map(productRows.map((r) => [r.productId, r]));
  const active = new Set(products.filter((p) => p.isActive).map((p) => p.id));

  return {
    period,
    from: from?.toISOString() ?? null,
    money: {
      revenue: round(revenue),
      cogs: round(cogs),
      grossProfit: round(revenue - cogs),
      expenses: round(expenseTotal),
      wastage: round(wastage),
      used: round(used),
      adjustments: round(adjustments),
      netProfit: round(revenue - cogs - expenseTotal - wastage - used + adjustments),
      purchased: round(purchased),
      produced: round(produced),
      cashIn: round(cashIn),
      paidVendors: round(paidVendors),
      cashOut: round(paidVendors + expenseTotal),
      customersOwe: round(customersOwe),
      weOwe: round(weOwe),
      stockValue: round(productRows.reduce((sum, r) => sum + r.stockValue, 0)),
      salesCount: sales.length,
    },
    trend: await getTrend(period, tz),
    vendors: [...vendors.values()]
      .map((v) => ({
        supplierId: v.supplierId,
        name: v.name,
        orders: v.orders,
        received: round(v.received - v.returned),
        paid: round(v.paid),
        owed: round(v.owed),
        productCount: v.products.size,
        // How the goods this vendor supplies are selling.
        soldRevenue: round([...v.products].reduce((sum, id) => sum + (productName.get(id)?.revenue ?? 0), 0)),
      }))
      .sort((a, b) => b.received - a.received),
    products: productRows
      .filter((r) => active.has(r.productId) || r.sold || r.purchased || r.onHand)
      .sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name)),
    activity: movements.slice(0, 40).map((m) => ({
      id: m.id,
      at: m.createdAt,
      type: m.type as StockMovementType,
      product: productName.get(m.productId)?.name ?? '',
      unit: productName.get(m.productId)?.unit ?? '',
      quantity: n(m.quantity),
      location: m.warehouse.name,
      by: `${m.createdBy.firstName} ${m.createdBy.lastName}`,
    })),
  };
}

/** Sales, purchases and expenses over time: daily for a week or month, monthly beyond that. */
async function getTrend(period: Period, tz: number) {
  const monthly = period === 'YEAR' || period === 'ALL';
  let from = periodStart(period, tz);
  // A single day makes no chart, so "today" shows the last 7 days.
  if (period === 'TODAY') from = new Date(from!.getTime() - 6 * DAY);
  const createdAt = from ? { gte: from } : undefined;

  const [sales, received, expenses] = await Promise.all([
    prisma.sale.findMany({ where: { createdAt, status: 'COMPLETED' }, select: { createdAt: true, total: true } }),
    prisma.stockMovement.findMany({
      where: { createdAt, type: { in: ['PURCHASE', 'RETURN_TO_SUPPLIER'] } },
      select: { createdAt: true, quantity: true, unitCost: true },
    }),
    prisma.expense.findMany({ where: { createdAt, status: 'PAID' }, select: { createdAt: true, amount: true } }),
  ]);

  const key = (d: Date) => new Date(d.getTime() - tz * 60_000).toISOString().slice(0, monthly ? 7 : 10);
  const buckets = new Map<string, { date: string; sales: number; purchases: number; expenses: number }>();
  const bucket = (date: string) => {
    let b = buckets.get(date);
    if (!b) {
      b = { date, sales: 0, purchases: 0, expenses: 0 };
      buckets.set(date, b);
    }
    return b;
  };

  // Every day/month in range appears, including quiet ones.
  const earliest = from ?? [...sales, ...received, ...expenses].reduce((min, x) => (x.createdAt < min ? x.createdAt : min), new Date());
  for (let t = earliest.getTime(); t <= Date.now(); t += DAY) bucket(key(new Date(t)));
  bucket(key(new Date()));

  for (const s of sales) bucket(key(s.createdAt)).sales += n(s.total);
  for (const m of received) bucket(key(m.createdAt)).purchases += n(m.quantity) * n(m.unitCost);
  for (const e of expenses) bucket(key(e.createdAt)).expenses += n(e.amount);

  return [...buckets.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((b) => ({ date: b.date, sales: round(b.sales), purchases: round(b.purchases), expenses: round(b.expenses) }));
}
