import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { money, label } from '@/lib/format';
import type { PaymentMethod } from '@/types';

export const PAYMENT_METHODS: PaymentMethod[] = ['CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CARD', 'OTHER'];

export function PaymentModal({
  title,
  balance,
  isSubmitting,
  onClose,
  onSubmit,
}: {
  title: string;
  balance: number;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (payment: { amount: number; method: PaymentMethod; note?: string }) => void;
}) {
  const [amount, setAmount] = useState(String(balance));
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [note, setNote] = useState('');
  const value = Number(amount);
  const valid = value > 0 && value <= balance;

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={isSubmitting} disabled={!valid} onClick={() => onSubmit({ amount: value, method, note: note.trim() || undefined })}>
            Record payment
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-500">
          Outstanding: <span className="font-semibold text-slate-900">{money(balance)}</span>
        </p>
        <Input
          label="Amount"
          type="number"
          inputMode="decimal"
          min={0}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          error={amount && !valid ? 'Enter an amount up to the outstanding balance' : undefined}
        />
        <Select label="Method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
          {PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {label(m)}
            </option>
          ))}
        </Select>
        <Input label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  );
}
