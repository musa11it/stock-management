import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Minus, Plus, Search, Trash2 } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { PAYMENT_METHODS } from '@/components/common/PaymentModal';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { productService, warehouseService } from '@/services/catalog.service';
import type { NewSale } from '@/services/sale.service';
import { money, qty, label } from '@/lib/format';
import type { PaymentMethod, Product } from '@/types';

interface Line {
  key: number;
  product: Product;
  unitId: string;
  quantity: string;
  price: string;
}

/** The units a product can be sold in: its base unit and every other unit set up on it. */
function unitsOf(product: Product) {
  const base = Number(product.sellingPrice ?? 0);
  return [
    { id: product.unitId, abbr: product.unit.abbreviation, factor: 1, price: base },
    ...(product.purchaseUnits ?? []).map((u) => ({
      id: u.unitId,
      abbr: u.unit.abbreviation,
      factor: Number(u.conversionFactor),
      price: Number(u.sellingPrice ?? base * Number(u.conversionFactor)),
    })),
  ];
}

export function NewSaleModal({ isSubmitting, onClose, onSubmit }: { isSubmitting: boolean; onClose: () => void; onSubmit: (sale: NewSale) => void }) {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [lines, setLines] = useState<Line[]>([]);
  const [chosenWarehouse, setChosenWarehouse] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [discount, setDiscount] = useState('');
  // Empty means "paid in full".
  const [paid, setPaid] = useState('');

  const { data: products, isFetching } = useQuery({
    queryKey: ['products', 'sell', debouncedSearch],
    queryFn: () => productService.list({ search: debouncedSearch || undefined, isActive: true, limit: 20 }),
  });
  const { data: warehouses } = useQuery({ queryKey: ['warehouses', 'all'], queryFn: () => warehouseService.list({ limit: 100 }) });

  const locations = (warehouses?.data ?? []).filter((w) => w.isActive);
  const warehouseId = chosenWarehouse || (locations.find((w) => w.name === 'Main Store') ?? locations[0])?.id;

  const stockOf = (product: Product) =>
    Number(product.inventories?.find((i) => i.warehouseId === warehouseId)?.quantity ?? 0);

  const add = (product: Product) => {
    const unit = unitsOf(product)[0];
    setLines((all) => [...all, { key: Date.now(), product, unitId: unit.id, quantity: '1', price: unit.price ? String(unit.price) : '' }]);
    setSearch('');
  };
  const update = (key: number, change: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)));

  const subtotal = lines.reduce((sum, l) => sum + Math.round(Number(l.price) * Number(l.quantity) * 100) / 100, 0);
  const total = Math.max(0, subtotal - Number(discount || 0));
  const amountPaid = paid === '' ? total : Number(paid);

  // Two lines of one product share the same stock.
  const needed = new Map<string, number>();
  for (const l of lines) {
    const factor = unitsOf(l.product).find((u) => u.id === l.unitId)?.factor ?? 1;
    needed.set(l.product.id, (needed.get(l.product.id) ?? 0) + Number(l.quantity) * factor);
  }
  const short = (l: Line) => !!warehouseId && (needed.get(l.product.id) ?? 0) > stockOf(l.product);

  const problem =
    lines.length === 0
      ? 'Add at least one product'
      : lines.some((l) => !(Number(l.quantity) > 0) || l.price === '' || Number(l.price) < 0)
        ? 'Check quantities and prices'
        : lines.some(short)
          ? 'Not enough stock'
          : Number(discount || 0) > subtotal
            ? 'Discount is more than the sale'
            : amountPaid > total
              ? 'Amount paid is more than the total'
              : amountPaid < total && !customerName.trim()
                ? 'Enter the customer name for credit'
                : null;

  const submit = () =>
    onSubmit({
      warehouseId,
      paymentMethod: method,
      customerName: customerName.trim() || undefined,
      customerPhone: customerPhone.trim() || undefined,
      discount: Number(discount || 0),
      amountPaid: paid === '' ? undefined : amountPaid,
      items: lines.map((l) => ({ productId: l.product.id, unitId: l.unitId, quantity: Number(l.quantity), unitPrice: Number(l.price) })),
    });

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="New sale"
      size="lg"
      footer={
        <>
          <div className="mr-auto min-w-0">
            <p className="text-lg font-semibold tabular-nums text-slate-900">{money(total)}</p>
            {problem && lines.length > 0 && <p className="text-xs text-red-600">{problem}</p>}
          </div>
          <Button onClick={submit} isLoading={isSubmitting} disabled={!!problem}>
            {amountPaid < total ? 'Sell on credit' : 'Complete sale'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {locations.length > 1 && (
          <Select label="Selling from" value={warehouseId} onChange={(e) => setChosenWarehouse(e.target.value)}>
            {locations.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </Select>
        )}

        <div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input placeholder="Search a product to add" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {(search || lines.length === 0) && (
            <ul className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
              {(products?.data ?? []).map((p) => {
                const stock = stockOf(p);
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      disabled={stock <= 0}
                      onClick={() => add(p)}
                      className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-slate-50 disabled:opacity-40"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-slate-800">{p.name}</span>
                        <span className="block text-xs text-slate-400">{stock > 0 ? `${qty(stock, p.unit.abbreviation)} in stock` : 'Out of stock'}</span>
                      </span>
                      <span className="shrink-0 text-sm tabular-nums text-slate-600">{p.sellingPrice ? money(p.sellingPrice) : 'No price'}</span>
                    </button>
                  </li>
                );
              })}
              {!isFetching && products?.data.length === 0 && <li className="px-3 py-3 text-sm text-slate-400">No product matches</li>}
            </ul>
          )}
        </div>

        {lines.map((l) => {
          const units = unitsOf(l.product);
          return (
            <div key={l.key} className="rounded-xl border border-slate-200 p-3">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-medium text-slate-900">{l.product.name}</p>
                <button type="button" aria-label="Remove" className="-m-1 p-1 text-slate-400" onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[1.4fr_1fr_1fr]">
                <div className="col-span-2 flex items-center gap-1 sm:col-span-1">
                  <Button type="button" variant="outline" aria-label="Less" onClick={() => update(l.key, { quantity: String(Math.max(1, Number(l.quantity) - 1)) })}>
                    <Minus className="h-4 w-4" />
                  </Button>
                  <Input
                    aria-label="Quantity"
                    type="number"
                    inputMode="decimal"
                    className="text-center"
                    value={l.quantity}
                    onChange={(e) => update(l.key, { quantity: e.target.value })}
                  />
                  <Button type="button" variant="outline" aria-label="More" onClick={() => update(l.key, { quantity: String(Number(l.quantity) + 1) })}>
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
                <Select
                  aria-label="Unit"
                  value={l.unitId}
                  onChange={(e) => {
                    const unit = units.find((u) => u.id === e.target.value)!;
                    update(l.key, { unitId: unit.id, price: unit.price ? String(unit.price) : '' });
                  }}
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.factor === 1 ? u.abbr : `${u.abbr} (${u.factor} ${l.product.unit.abbreviation})`}
                    </option>
                  ))}
                </Select>
                <Input aria-label="Price per unit" type="number" inputMode="decimal" placeholder="Price" value={l.price} onChange={(e) => update(l.key, { price: e.target.value })} />
              </div>
              <div className="mt-2 flex justify-between text-xs">
                <span className={short(l) ? 'font-medium text-red-600' : 'text-slate-400'}>{qty(stockOf(l.product), l.product.unit.abbreviation)} in stock</span>
                <span className="font-semibold tabular-nums text-slate-700">{money(Number(l.price) * Number(l.quantity))}</span>
              </div>
            </div>
          );
        })}

        {lines.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label="Payment method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {label(m)}
                </option>
              ))}
            </Select>
            <Input label="Amount paid now" type="number" inputMode="decimal" placeholder={`${total} (in full)`} value={paid} onChange={(e) => setPaid(e.target.value)} />
            <Input label={amountPaid < total ? 'Customer name' : 'Customer name (optional)'} value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
            <Input label="Customer phone (optional)" type="tel" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
            <Input label="Discount (optional)" type="number" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
          </div>
        )}
      </div>
    </Modal>
  );
}
