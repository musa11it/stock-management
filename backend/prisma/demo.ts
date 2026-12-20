import { PrismaClient } from '@prisma/client';
import { createPurchase, receivePurchase } from '../src/services/purchase.service';
import { createSale } from '../src/services/sale.service';
import { createExpense } from '../src/services/expense.service';
import { recordPurchasePayment } from '../src/services/payment.service';

/**
 * Sample data for trying the system out (SEED_DEMO=true): a hardware and plumbing shop with a
 * month of purchases, sales and expenses. Goes through the same services as the app, so the
 * stock ledger and money figures are consistent. Runs only on a database with no products.
 */

// name, category, base unit, cost, price, minimum, other unit [abbr, how many base units, price]
type Row = [string, string, string, number, number, number, [string, number, number]?];

const PRODUCTS: Row[] = [
  ['PVC pipe 1/2 inch', 'Pipes & Fittings', 'M', 600, 900, 100, ['BDL', 60, 50000]],
  ['PVC pipe 1 inch', 'Pipes & Fittings', 'M', 1100, 1600, 80],
  ['PPR elbow 20mm', 'Pipes & Fittings', 'PC', 150, 300, 100, ['BOX', 50, 13000]],
  ['Brass tee 3/4 inch', 'Pipes & Fittings', 'PC', 1200, 2000, 30],
  ['Basin tap, chrome', 'Plumbing Fixtures', 'PC', 8500, 13000, 10, ['CTN', 12, 144000]],
  ['Shower set', 'Plumbing Fixtures', 'SET', 22000, 32000, 5],
  ['Toilet set, complete', 'Plumbing Fixtures', 'SET', 85000, 115000, 3],
  ['Thread seal tape', 'Plumbing Fixtures', 'PC', 200, 500, 50, ['PACK', 10, 4000]],
  ['Pipe wrench 14 inch', 'Hand Tools', 'PC', 9000, 14000, 5],
  ['Claw hammer', 'Hand Tools', 'PC', 4500, 7000, 8],
  ['Measuring tape 5m', 'Hand Tools', 'PC', 2500, 4000, 10],
  ['Cement 50kg', 'Building Materials', 'BAG', 9800, 11500, 40],
  ['Roofing nails', 'Building Materials', 'KG', 1500, 2200, 25],
  ['Electric cable 2.5mm', 'Electrical', 'M', 700, 1100, 100, ['ROLL', 100, 100000]],
  ['Wall paint, white', 'Paint', 'L', 2800, 4200, 40],
  ['Cooking pot set', 'Kitchen Tools', 'SET', 24000, 34000, 4],
  ['Kitchen knife', 'Kitchen Tools', 'PC', 1800, 3000, 12, ['BOX', 12, 32000]],
];

const VENDORS = [
  { name: 'Kigali Plumbing Supplies', contactPerson: 'Eric', phone: '+250 788 000 001' },
  { name: 'East Africa Hardware Ltd', contactPerson: 'Grace', phone: '+250 788 000 002' },
  { name: 'HomeWare Distributors', contactPerson: 'Aline', phone: '+250 788 000 003' },
];
const VENDOR_OF: Record<string, number> = {
  'Pipes & Fittings': 0, 'Plumbing Fixtures': 0, 'Hand Tools': 1, 'Building Materials': 1, Electrical: 1, Paint: 1, 'Kitchen Tools': 2,
};

export async function seedDemoData(prisma: PrismaClient) {
  if ((await prisma.product.count()) > 0) {
    console.log('Demo data skipped: this database already has products.');
    return;
  }
  const actor = await prisma.user.findFirst({ where: { role: { name: 'SUPER_ADMIN' } }, orderBy: { createdAt: 'asc' } });
  if (!actor) throw new Error('Demo data needs the administrator account - set SEED_SUPER_ADMIN_PASSWORD');

  console.log('Seeding demo data (this takes a minute)...');
  const units = new Map((await prisma.unit.findMany()).map((u) => [u.abbreviation, u.id]));
  const store = await prisma.warehouse.findFirstOrThrow({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
  const daysAgo = (d: number) => new Date(Date.now() - d * 24 * 60 * 60 * 1000);

  const categories = new Map<string, string>();
  for (const name of Object.keys(VENDOR_OF)) {
    categories.set(name, (await prisma.category.upsert({ where: { name }, update: {}, create: { name } })).id);
  }

  const products: { id: string; category: string; cost: number; minimum: number; other?: [string, number, number] }[] = [];
  for (const [name, category, unit, cost, price, minimum, other] of PRODUCTS) {
    const product = await prisma.product.create({
      data: {
        name,
        categoryId: categories.get(category)!,
        unitId: units.get(unit)!,
        costPrice: cost,
        sellingPrice: price,
        minimumStock: minimum,
        purchaseUnits: other ? { create: { unitId: units.get(other[0])!, conversionFactor: other[1], sellingPrice: other[2] } } : undefined,
      },
    });
    products.push({ id: product.id, category, cost, minimum, other });
  }

  for (const [index, vendor] of VENDORS.entries()) {
    const supplier = await prisma.supplier.create({ data: vendor });
    const items = products
      .filter((p) => VENDOR_OF[p.category] === index)
      .map((p) => ({ productId: p.id, quantity: p.minimum * 4, unitCost: p.cost }));
    const purchase = await createPurchase({ supplierId: supplier.id, warehouseId: store.id, items }, actor.id);
    await receivePurchase(purchase.id, {}, actor.id);
    const total = items.reduce((sum, i) => sum + i.quantity * i.unitCost, 0);
    // One vendor paid in full, the others partly - so "we owe" has something to show.
    await recordPurchasePayment(purchase.id, { amount: index === 0 ? total : Math.round(total * 0.6), method: 'BANK_TRANSFER' }, actor.id);

    const when = daysAgo(32 - index);
    await prisma.purchase.update({ where: { id: purchase.id }, data: { createdAt: when, purchaseDate: when, receivedAt: when } });
    await prisma.goodsReceipt.updateMany({ where: { purchaseId: purchase.id }, data: { createdAt: when, receivedDate: when } });
    await prisma.stockMovement.updateMany({ where: { referenceId: purchase.id }, data: { createdAt: when } });
    await prisma.payment.updateMany({ where: { purchaseId: purchase.id }, data: { createdAt: when } });
  }

  // Recent restocking, one order still unpaid.
  for (const [vendorName, productIndex, days] of [['Kigali Plumbing Supplies', 0, 2], ['East Africa Hardware Ltd', 11, 0]] as const) {
    const supplier = await prisma.supplier.findFirstOrThrow({ where: { name: vendorName } });
    const p = products[productIndex];
    const purchase = await createPurchase(
      { supplierId: supplier.id, warehouseId: store.id, items: [{ productId: p.id, quantity: p.minimum, unitCost: p.cost }] },
      actor.id,
    );
    await receivePurchase(purchase.id, {}, actor.id);
    if (days > 0) {
      await recordPurchasePayment(purchase.id, { amount: p.minimum * p.cost, method: 'MOBILE_MONEY' }, actor.id);
      const when = daysAgo(days);
      await prisma.purchase.update({ where: { id: purchase.id }, data: { createdAt: when, purchaseDate: when, receivedAt: when } });
      await prisma.goodsReceipt.updateMany({ where: { purchaseId: purchase.id }, data: { createdAt: when, receivedDate: when } });
      await prisma.stockMovement.updateMany({ where: { referenceId: purchase.id }, data: { createdAt: when } });
      await prisma.payment.updateMany({ where: { purchaseId: purchase.id }, data: { createdAt: when } });
    }
  }

  // A sale or two a day for the last month; the pattern is fixed so every demo looks the same.
  for (let day = 30; day >= 0; day -= 1) {
    for (let n = 0; n < 1 + (day % 2); n += 1) {
      const items = [0, 1, 2].slice(0, 1 + ((day + n) % 3)).map((k) => {
        const p = products[(day * 5 + n * 7 + k * 3) % products.length];
        const bulk = p.other && (day + k) % 9 === 0;
        return {
          productId: p.id,
          unitId: bulk ? units.get(p.other![0]) : undefined,
          quantity: bulk ? 1 : Math.max(1, Math.round((p.minimum / 10) * (1 + ((day + k) % 3) / 2))),
        };
      });
      const onCredit = day % 11 === 4 && n === 0;
      const sale = await createSale(
        {
          warehouseId: store.id,
          paymentMethod: day % 3 === 0 ? 'MOBILE_MONEY' : 'CASH',
          customerName: onCredit ? 'Umucyo Construction' : undefined,
          amountPaid: onCredit ? 0 : undefined,
          items,
        },
        actor.id,
      );
      const when = daysAgo(day);
      await prisma.sale.update({ where: { id: sale.id }, data: { createdAt: when, confirmedAt: when } });
      await prisma.stockMovement.updateMany({ where: { referenceId: sale.id }, data: { createdAt: when } });
      await prisma.payment.updateMany({ where: { saleId: sale.id }, data: { createdAt: when } });
    }
  }

  for (const [category, payee, amount, day] of [
    ['RENT', 'Building owner', 250000, 28],
    ['ELECTRICITY', 'Power company', 38000, 12],
    ['TRANSPORT', 'Delivery driver', 25000, 3],
  ] as const) {
    const expense = await createExpense({ category, recipientName: payee, amount }, actor.id);
    await prisma.expense.update({ where: { id: expense.id }, data: { createdAt: daysAgo(day) } });
  }
  console.log(`Demo data ready: ${PRODUCTS.length} products, ${VENDORS.length} vendors.`);
}
