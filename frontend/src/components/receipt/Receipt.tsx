import type { ReactNode } from 'react';
import { Download, Printer } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { APP_NAME } from '@/config/app';
import { money, qty, dateTime, label } from '@/lib/format';
import { personLabel } from '@/lib/roleLabel';
import type { Sale, SaleItem } from '@/types';

const itemName = (item: SaleItem) => item.product?.name ?? item.menuItem?.name ?? 'Item';
const itemQty = (item: SaleItem) => qty(item.quantity, item.unit?.abbreviation);

export function ReceiptContent({ sale }: { sale: Sale }) {
  const balance = Number(sale.total) - Number(sale.amountPaid);
  const meta: [string, string | null | undefined][] = [
    ['Receipt', sale.saleNumber],
    ['Date', dateTime(sale.createdAt)],
    ['Customer', sale.customerName],
    ['Phone', sale.customerPhone],
    ['Payment', label(sale.paymentMethod)],
  ];

  return (
    <div id="receipt-print-area" className="bg-white text-sm text-slate-900 print:p-8">
      <p className="text-center text-lg font-bold">{APP_NAME}</p>
      {sale.status === 'CANCELLED' && <p className="mt-1 text-center font-semibold uppercase text-red-600">Cancelled</p>}

      <div className="my-3 space-y-1 border-y border-dashed border-slate-300 py-2 text-xs">
        {meta.map(([name, value]) =>
          value ? (
            <div key={name} className="flex justify-between gap-3">
              <span className="text-slate-500">{name}</span>
              <span className="text-right">{value}</span>
            </div>
          ) : null,
        )}
      </div>

      <ul className="divide-y divide-slate-100">
        {sale.items.map((item) => (
          <li key={item.id} className="flex justify-between gap-3 py-1.5">
            <div>
              <p>{itemName(item)}</p>
              <p className="text-xs text-slate-500">
                {itemQty(item)} × {money(item.unitPrice)}
              </p>
            </div>
            <span className="shrink-0 tabular-nums">{money(item.total)}</span>
          </li>
        ))}
      </ul>

      <div className="mt-2 space-y-1 border-t border-slate-200 pt-2 tabular-nums">
        {Number(sale.tax) > 0 && <Line name="Tax" value={money(sale.tax)} />}
        {Number(sale.discount) > 0 && <Line name="Discount" value={`-${money(sale.discount)}`} />}
        <Line name="Total" value={money(sale.total)} strong />
        <Line name="Paid" value={money(sale.amountPaid)} />
        {balance > 0 && sale.status !== 'CANCELLED' && <Line name="Balance due" value={money(balance)} strong />}
      </div>

      <p className="mt-3 border-t border-dashed border-slate-300 pt-2 text-xs text-slate-500">Served by: {personLabel(sale.createdBy)}</p>
    </div>
  );
}

function Line({ name, value, strong }: { name: string; value: string; strong?: boolean }) {
  return (
    <div className={strong ? 'flex justify-between font-semibold' : 'flex justify-between text-slate-600'}>
      <span>{name}</span>
      <span>{value}</span>
    </div>
  );
}

/** Saves the receipt as a standalone page, built from what is on screen. */
function downloadReceipt(sale: Sale) {
  const content = document.getElementById('receipt-print-area')?.innerHTML ?? '';
  const styles = [...document.querySelectorAll('style, link[rel="stylesheet"]')].map((el) => el.outerHTML).join('');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><base href="${window.location.origin}/"><title>Receipt</title>${styles}</head><body style="max-width:420px;margin:24px auto;padding:0 12px">${content}</body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `receipt-${sale.saleNumber}.html`;
  link.click();
  URL.revokeObjectURL(url);
}

export function ReceiptModal({ sale, onClose, actions }: { sale: Sale; onClose: () => void; actions?: ReactNode }) {
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Sale"
      footer={
        <>
          {actions}
          <Button variant="outline" onClick={() => downloadReceipt(sale)}>
            <Download className="h-4 w-4" /> Download
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print
          </Button>
        </>
      }
    >
      <ReceiptContent sale={sale} />
    </Modal>
  );
}
