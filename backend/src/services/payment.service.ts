import { PaymentMethod, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { AppError } from '../errors/AppError';
import { writeAuditLog } from './auditLog.service';

export interface PaymentInput {
  amount: number;
  method?: PaymentMethod;
  note?: string;
}

/** Money received from a customer against a sale (settling credit). */
export async function recordSalePayment(saleId: string, input: PaymentInput, actorId: string) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM sales WHERE id = ${saleId} FOR UPDATE`;
    const sale = await tx.sale.findUnique({ where: { id: saleId } });
    if (!sale) throw AppError.notFound('Sale not found');
    if (sale.status !== 'COMPLETED') throw AppError.conflict('Only a completed sale can take payments', 'INVALID_SALE_STATUS');
    assertWithinBalance(input.amount, sale.total.sub(sale.amountPaid));

    await tx.payment.create({ data: { saleId, amount: input.amount, method: input.method, note: input.note, createdById: actorId } });
    const updated = await tx.sale.update({ where: { id: saleId }, data: { amountPaid: { increment: input.amount } } });
    await writeAuditLog({ userId: actorId, action: 'SALE_PAYMENT_RECEIVED', entity: 'Sale', entityId: saleId, newValue: input }, tx);
    return updated;
  });
}

/** Money paid to a vendor against a purchase order (in advance or after delivery). */
export async function recordPurchasePayment(purchaseId: string, input: PaymentInput, actorId: string) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM purchases WHERE id = ${purchaseId} FOR UPDATE`;
    const purchase = await tx.purchase.findUnique({ where: { id: purchaseId } });
    if (!purchase) throw AppError.notFound('Purchase not found');
    if (purchase.status === 'CANCELLED') throw AppError.conflict('This purchase was cancelled', 'PURCHASE_CANCELLED');
    assertWithinBalance(input.amount, purchase.total.sub(purchase.amountPaid));

    await tx.payment.create({ data: { purchaseId, amount: input.amount, method: input.method, note: input.note, createdById: actorId } });
    const updated = await tx.purchase.update({ where: { id: purchaseId }, data: { amountPaid: { increment: input.amount } } });
    await writeAuditLog({ userId: actorId, action: 'PURCHASE_PAYMENT_MADE', entity: 'Purchase', entityId: purchaseId, newValue: input }, tx);
    return updated;
  });
}

function assertWithinBalance(amount: number, balance: Prisma.Decimal) {
  if (new Prisma.Decimal(amount).greaterThan(balance)) {
    throw AppError.badRequest(`That is more than what is left to pay (${Prisma.Decimal.max(balance, 0).toString()})`, 'OVERPAID');
  }
}
