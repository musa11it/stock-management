import { Download, Printer } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { APP_NAME } from '@/config/app';
import { money, dateTime } from '@/lib/format';
import { personLabel } from '@/lib/roleLabel';
import type { Expense, ExpenseCategory } from '@/types';

const categoryLabel: Record<ExpenseCategory, string> = {
  SALARY: 'Salary / Staff Payment',
  ELECTRICITY: 'Electricity',
  WATER: 'Water',
  RENT: 'Rent',
  TAX: 'Tax',
  TRANSPORT: 'Transport',
  MAINTENANCE: 'Maintenance',
  INTERNET: 'Internet',
  MARKETING: 'Marketing',
  OTHER: 'Other',
};

function recipientLabel(expense: Expense): string {
  if (expense.recipientUser) return personLabel(expense.recipientUser) ?? '—';
  return expense.recipientName || '—';
}

/** No cost price, supplier, or inventory data appears here - Expense only ever carries category, recipient, amount, and who paid it. */
export function ExpenseReceiptContent({ expense }: { expense: Expense }) {
  return (
    <div id="receipt-print-area" className="bg-white p-2 text-sm text-slate-900 print:p-8">
      <div className="mb-4 text-center">
        <p className="text-lg font-bold tracking-tight">{APP_NAME}</p>
        <p className="mt-1 text-sm font-medium text-slate-700">Payment Receipt</p>
      </div>

      <div className="mb-4 space-y-1 border-y border-dashed border-slate-300 py-3 text-xs">
        <div className="flex justify-between">
          <span className="text-slate-500">Reference #</span>
          <span className="font-medium">{expense.expenseNumber}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-500">Date</span>
          <span>{dateTime(expense.createdAt)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-500">Category</span>
          <span>{categoryLabel[expense.category]}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-500">Paid to</span>
          <span>{recipientLabel(expense)}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-500">Status</span>
          <Badge tone="green">Paid</Badge>
        </div>
      </div>

      {expense.description && (
        <div className="mb-4 text-xs">
          <p className="text-slate-500">Description</p>
          <p className="mt-0.5 text-slate-700">{expense.description}</p>
        </div>
      )}

      <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold text-slate-900">
        <span>Amount</span>
        <span>{money(expense.amount)}</span>
      </div>

      <div className="mt-4 space-y-1 border-t border-dashed border-slate-300 pt-3 text-xs text-slate-500">
        <p>Paid by: {personLabel(expense.createdBy)}</p>
      </div>

      <p className="mt-5 text-center text-[11px] text-slate-400">This is an internal payment record.</p>
    </div>
  );
}

/** Saves the receipt as a standalone page, built from what is on screen. */
function downloadExpenseReceipt(expense: Expense) {
  const content = document.getElementById('receipt-print-area')?.innerHTML ?? '';
  const styles = [...document.querySelectorAll('style, link[rel="stylesheet"]')].map((el) => el.outerHTML).join('');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><base href="${window.location.origin}/"><title>Payment receipt</title>${styles}</head><body style="max-width:420px;margin:24px auto;padding:0 12px">${content}</body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `payment-receipt-${expense.expenseNumber}.html`;
  link.click();
  URL.revokeObjectURL(url);
}

/** View/Print/Download receipt modal for an expense payment - same mechanism as the sales Receipt (shared #receipt-print-area print CSS), separate markup since the data shape differs. */
export function ExpenseReceiptModal({ expense, onClose }: { expense: Expense; onClose: () => void }) {
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Payment Receipt"
      footer={
        <>
          <Button variant="outline" onClick={() => downloadExpenseReceipt(expense)}>
            <Download className="h-4 w-4" /> Download
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print
          </Button>
          <Button onClick={onClose}>Close</Button>
        </>
      }
    >
      <ExpenseReceiptContent expense={expense} />
    </Modal>
  );
}
