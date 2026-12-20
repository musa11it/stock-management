import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowLeft, Lock, PackageCheck, Undo2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { Modal } from '@/components/ui/Modal';
import { PageSpinner } from '@/components/ui/Spinner';
import { ErrorState } from '@/components/ui/ErrorState';
import { Can } from '@/components/common/Can';
import { PaymentModal } from '@/components/common/PaymentModal';
import { purchaseCrud, receivePurchase, closePurchase, addPurchasePayment } from '@/services/purchase.service';
import { goodsReceiptCrud } from '@/services/goodsReceipt.service';
import { returnCrud } from '@/services/return.service';
import { getErrorMessage } from '@/lib/apiClient';
import type { GoodsReceiptItem, Purchase, PurchaseStatus, ReturnReason } from '@/types';
import { date, dateTime, money, label } from '@/lib/format';

const statusTone: Record<PurchaseStatus, 'slate' | 'amber' | 'green' | 'blue' | 'red' | 'purple'> = {
  DRAFT: 'slate',
  PENDING: 'amber',
  RECEIVED: 'green',
  PARTIALLY_RECEIVED: 'blue',
  CLOSED: 'purple',
  CANCELLED: 'red',
};

export default function PurchaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [isReceiveOpen, setIsReceiveOpen] = useState(false);
  const [isCloseOpen, setIsCloseOpen] = useState(false);
  const [isReturnOpen, setIsReturnOpen] = useState(false);

  const { data: purchase, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['purchases', id],
    queryFn: () => purchaseCrud.get(id!),
    enabled: !!id,
  });

  const { data: goodsReceipts } = useQuery({
    queryKey: ['goods-receipts', { purchaseId: id }],
    queryFn: () => goodsReceiptCrud.list({ purchaseId: id, limit: 50 }),
    enabled: !!id,
  });

  const { data: returns } = useQuery({
    queryKey: ['returns', { purchaseId: id }],
    queryFn: () => returnCrud.list({ purchaseId: id, limit: 50 }),
    enabled: !!id,
  });

  const invalidateAfterStockChange = () => {
    queryClient.invalidateQueries({ queryKey: ['purchases'] });
    queryClient.invalidateQueries({ queryKey: ['goods-receipts'] });
    queryClient.invalidateQueries({ queryKey: ['returns'] });
    queryClient.invalidateQueries({ queryKey: ['inventory'] });
    queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
    queryClient.invalidateQueries({ queryKey: ['overview'] });
  };

  const [isPayOpen, setIsPayOpen] = useState(false);
  const payMutation = useMutation({
    mutationFn: (input: Parameters<typeof addPurchasePayment>[1]) => addPurchasePayment(id!, input),
    onSuccess: () => {
      toast.success('Payment recorded');
      invalidateAfterStockChange();
      setIsPayOpen(false);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const receiveMutation = useMutation({
    mutationFn: (items: { productId: string; receivedQty: number }[]) => receivePurchase(id!, items),
    onSuccess: (updated) => {
      const fullyReceived = updated.status === 'RECEIVED';
      toast.success(fullyReceived ? 'Purchase fully received and stock updated' : 'Partial delivery recorded and stock updated');
      invalidateAfterStockChange();
      setIsReceiveOpen(false);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const closeMutation = useMutation({
    mutationFn: (notes: string) => closePurchase(id!, { notes: notes || undefined }),
    onSuccess: () => {
      toast.success('Remaining quantity closed - no further delivery expected');
      invalidateAfterStockChange();
      setIsCloseOpen(false);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (isLoading) return <PageSpinner />;
  if (isError || !purchase) return <ErrorState message={getErrorMessage(error)} onRetry={refetch} />;

  const balance = Math.max(0, Number(purchase.total) - Number(purchase.amountPaid));
  const canReceive = purchase.status === 'PENDING' || purchase.status === 'PARTIALLY_RECEIVED';
  const hasOutstanding = purchase.items.some(
    (item) => Number(item.quantity) - Number(item.receivedQty) - Number(item.closedQty) > 0,
  );
  const canClose = (purchase.status === 'PENDING' || purchase.status === 'PARTIALLY_RECEIVED') && hasOutstanding;
  // Deleted (mis-received, reversed) quantity is no longer here to send back to the supplier.
  const returnableItems = (goodsReceipts?.data ?? [])
    .filter((grn) => grn.status === 'POSTED')
    .flatMap((grn) => grn.items)
    .filter((item) => Number(item.receivedQty) > Number(item.reversedQty));

  return (
    <div>
      <button onClick={() => navigate('/purchases')} className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ArrowLeft className="h-4 w-4" /> Back to purchases
      </button>

      <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold text-slate-900">{purchase.purchaseNumber}</h1>
            <Badge tone={statusTone[purchase.status]}>{purchase.status.replace('_', ' ')}</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {purchase.supplier.name} · {date(purchase.purchaseDate)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {returnableItems.length > 0 && (
            <Can permission="returns.create">
              <Button variant="outline" onClick={() => setIsReturnOpen(true)}>
                <Undo2 className="h-4 w-4" /> Return Items
              </Button>
            </Can>
          )}
          {canClose && (
            <Can permission="purchases.close">
              <Button variant="outline" onClick={() => setIsCloseOpen(true)}>
                <Lock className="h-4 w-4" /> Close Remaining
              </Button>
            </Can>
          )}
          {canReceive && (
            <Can permission="purchases.receive">
              <Button onClick={() => setIsReceiveOpen(true)}>
                <PackageCheck className="h-4 w-4" /> Receive Stock
              </Button>
            </Can>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Items</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-slate-500">
                  <th className="px-5 py-2.5 font-medium">Product</th>
                  <th className="px-5 py-2.5 font-medium">Ordered</th>
                  <th className="px-5 py-2.5 font-medium">Received</th>
                  <th className="px-5 py-2.5 font-medium">Remaining</th>
                  <th className="px-5 py-2.5 font-medium">Returned</th>
                  <th className="px-5 py-2.5 font-medium">Unit cost</th>
                  <th className="px-5 py-2.5 font-medium">Value received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {purchase.items.map((item) => {
                  const remaining = Number(item.quantity) - Number(item.receivedQty) - Number(item.closedQty);
                  const short = Number(item.receivedQty) > 0 && remaining > 0 && purchase.status !== 'PENDING';
                  return (
                    <tr key={item.id}>
                      <td className="px-5 py-3 font-medium text-slate-900">{item.product.name}</td>
                      <td className="px-5 py-3">
                        {Number(item.quantity)} {item.product.unit.abbreviation}
                        {item.purchaseUnitId && item.purchaseUnit && (
                          <p className="text-xs text-slate-400">
                            ordered as {Number(item.purchaseQuantity)} {item.purchaseUnit.abbreviation}
                          </p>
                        )}
                        {item.allocations.length > 0 && (
                          <p className="text-xs text-slate-400">
                            from{' '}
                            {item.allocations.length === 1
                              ? `${item.allocations[0].requisitionItem.requisition.requisitionNumber} (${item.allocations[0].requisitionItem.requisition.requestedBy.firstName})`
                              : `${item.allocations.length} requisitions (${new Set(item.allocations.map((a) => a.requisitionItem.requisition.requestedBy.id)).size} requesters)`}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        <Badge tone={Number(item.receivedQty) >= Number(item.quantity) ? 'green' : Number(item.receivedQty) > 0 ? 'blue' : 'slate'}>
                          {Number(item.receivedQty)} {item.product.unit.abbreviation}
                        </Badge>
                        {short && (
                          <span className="ml-2 text-xs text-amber-600">
                            {(Number(item.quantity) - Number(item.receivedQty)).toLocaleString()} short
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-slate-600">
                        {remaining > 0 ? (
                          `${remaining} ${item.product.unit.abbreviation}`
                        ) : Number(item.closedQty) > 0 ? (
                          <Badge tone="purple">Closed {Number(item.closedQty)}</Badge>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="px-5 py-3 text-slate-600">
                        {Number(item.returnedQty) > 0 ? (
                          <Badge tone="red">
                            {Number(item.returnedQty)} {item.product.unit.abbreviation}
                          </Badge>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="px-5 py-3">
                        {money(item.unitCost)}
                        {item.purchaseUnitId && item.purchaseUnit && (
                          <p className="text-xs text-slate-400">
                            {money(item.purchaseUnitCost)} / {item.purchaseUnit.abbreviation}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3">{money(Number(item.receivedQty) * Number(item.unitCost))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {purchase.status === 'PARTIALLY_RECEIVED' && (
              <p className="mb-1 rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-700">
                Only partially received - totals below reflect what's arrived so far, not the original order.
              </p>
            )}
            <div className="flex justify-between text-slate-600">
              <span>Subtotal (received)</span>
              <span>{money(purchase.subtotal)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Tax</span>
              <span>{money(purchase.tax)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Discount</span>
              <span>-{money(purchase.discount)}</span>
            </div>
            <div className="flex justify-between border-t border-slate-100 pt-2 font-semibold text-slate-900">
              <span>Total (received)</span>
              <span>{money(purchase.total)}</span>
            </div>
            {purchase.status === 'PARTIALLY_RECEIVED' && (
              <div className="flex justify-between text-xs text-slate-400">
                <span>Originally ordered</span>
                <span>
                  {money(purchase.items.reduce((sum, i) => sum + Number(i.quantity) * Number(i.unitCost), 0))}
                </span>
              </div>
            )}
            <div className="flex justify-between text-slate-600">
              <span>Paid to vendor</span>
              <span>{money(purchase.amountPaid)}</span>
            </div>
            {purchase.status !== 'CANCELLED' && balance > 0 && (
              <div className="flex justify-between font-semibold text-amber-600">
                <span>Still to pay</span>
                <span>{money(balance)}</span>
              </div>
            )}
            {(purchase.payments ?? []).map((payment) => (
              <p key={payment.id} className="text-xs text-slate-400">
                {date(payment.createdAt)} · {money(payment.amount)} · {label(payment.method)} · {payment.createdBy.firstName}
              </p>
            ))}
            {purchase.status !== 'CANCELLED' && balance > 0 && (
              <Can permission="purchases.update">
                <Button variant="outline" className="w-full" onClick={() => setIsPayOpen(true)}>
                  Record payment
                </Button>
              </Can>
            )}
            <div className="mt-4 space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-500">
              <p>Warehouse: {purchase.warehouse.name}</p>
              <p>
                Created by {purchase.createdBy.firstName} {purchase.createdBy.lastName}
              </p>
              {purchase.invoiceNumber && <p>Invoice #{purchase.invoiceNumber}</p>}
              {purchase.notes && <p>Notes: {purchase.notes}</p>}
            </div>
          </CardContent>
        </Card>
      </div>

      {isPayOpen && (
        <PaymentModal
          title={`Pay ${purchase.supplier.name}`}
          balance={balance}
          isSubmitting={payMutation.isPending}
          onClose={() => setIsPayOpen(false)}
          onSubmit={(payment) => payMutation.mutate(payment)}
        />
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Receiving History</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {!goodsReceipts || goodsReceipts.data.length === 0 ? (
              <p className="px-5 py-4 text-sm text-slate-500">No deliveries recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {goodsReceipts.data.map((grn) => (
                  <div key={grn.id} className="px-5 py-3 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-900">
                        {grn.grnNumber}
                        {grn.status === 'CANCELLED' && (
                          <Badge tone="red" className="ml-2">
                            DELETED
                          </Badge>
                        )}
                      </span>
                      <span className="text-xs text-slate-500">{dateTime(grn.receivedDate)}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Received by {grn.receivedBy.firstName} {grn.receivedBy.lastName}
                    </p>
                    <ul className="mt-1.5 space-y-0.5 text-xs text-slate-600">
                      {grn.items.map((item) => (
                        <li key={item.id}>
                          {item.product.name}: {Number(item.receivedQty)} {item.product.unit.abbreviation}
                          {Number(item.reversedQty) > 0 && <span className="text-red-600"> (deleted {Number(item.reversedQty)})</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Returns</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {!returns || returns.data.length === 0 ? (
              <p className="px-5 py-4 text-sm text-slate-500">No returns raised for this purchase.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {returns.data.map((ret) => (
                  <div key={ret.id} className="px-5 py-3 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-900">{ret.returnNumber}</span>
                      <Badge tone={ret.status === 'COMPLETED' ? 'green' : ret.status === 'REJECTED' ? 'red' : 'amber'}>{ret.status}</Badge>
                    </div>
                    <ul className="mt-1.5 space-y-0.5 text-xs text-slate-600">
                      {ret.items.map((item) => (
                        <li key={item.id}>
                          {item.product.name}: {Number(item.quantity)} {item.product.unit.abbreviation} ({item.reason.replace('_', ' ')})
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {isReceiveOpen && (
        <ReceiveModal
          purchase={purchase}
          isSubmitting={receiveMutation.isPending}
          onClose={() => setIsReceiveOpen(false)}
          onSubmit={(items) => receiveMutation.mutate(items)}
        />
      )}

      {isCloseOpen && (
        <CloseRemainingModal
          purchase={purchase}
          isSubmitting={closeMutation.isPending}
          onClose={() => setIsCloseOpen(false)}
          onSubmit={(notes) => closeMutation.mutate(notes)}
        />
      )}

      {isReturnOpen && (
        <CreateReturnModal
          purchaseId={purchase.id}
          items={returnableItems}
          onClose={() => setIsReturnOpen(false)}
          onDone={() => {
            setIsReturnOpen(false);
            invalidateAfterStockChange();
          }}
        />
      )}
    </div>
  );
}

function ReceiveModal({
  purchase,
  isSubmitting,
  onClose,
  onSubmit,
}: {
  purchase: Purchase;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (items: { productId: string; receivedQty: number }[]) => void;
}) {
  const outstanding = useMemo(
    () => purchase.items.filter((item) => Number(item.receivedQty) < Number(item.quantity)),
    [purchase.items],
  );

  const remainingOf = (item: (typeof outstanding)[number]) => Number(item.quantity) - Number(item.receivedQty);

  const [quantities, setQuantities] = useState<Record<string, string>>(() =>
    Object.fromEntries(outstanding.map((item) => [item.productId, String(remainingOf(item))])),
  );

  const setAllToRemaining = () => {
    setQuantities(Object.fromEntries(outstanding.map((item) => [item.productId, String(remainingOf(item))])));
  };

  const setAllToZero = () => {
    setQuantities(Object.fromEntries(outstanding.map((item) => [item.productId, '0'])));
  };

  const handleSubmit = () => {
    const items = outstanding
      .map((item) => ({ productId: item.productId, receivedQty: Number(quantities[item.productId]) || 0 }))
      .filter((entry) => entry.receivedQty > 0);

    if (items.length === 0) {
      toast.error('Enter at least one quantity to receive');
      return;
    }
    for (const item of outstanding) {
      const entered = Number(quantities[item.productId]) || 0;
      if (entered < 0 || entered > remainingOf(item)) {
        toast.error(`${item.product.name}: enter a quantity between 0 and ${remainingOf(item)}`);
        return;
      }
    }
    onSubmit(items);
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Receive stock"
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} isLoading={isSubmitting}>
            Confirm receipt
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-slate-500">
        Enter what actually arrived. If the vendor delivered less than ordered, reduce the quantity below - the
        difference stays outstanding so you can receive it later.
      </p>
      <div className="mb-3 flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={setAllToRemaining}>
          Received in full
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={setAllToZero}>
          Clear all
        </Button>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200">
        <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50 text-slate-500">
              <th className="px-4 py-2.5 font-medium">Product</th>
              <th className="px-4 py-2.5 font-medium">Ordered</th>
              <th className="px-4 py-2.5 font-medium">Already received</th>
              <th className="px-4 py-2.5 font-medium">Remaining</th>
              <th className="px-4 py-2.5 font-medium">Receiving now</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {outstanding.map((item) => (
              <tr key={item.id}>
                <td className="px-4 py-2.5 font-medium text-slate-900">{item.product.name}</td>
                <td className="px-4 py-2.5 text-slate-600">
                  {Number(item.quantity)} {item.product.unit.abbreviation}
                </td>
                <td className="px-4 py-2.5 text-slate-600">
                  {Number(item.receivedQty)} {item.product.unit.abbreviation}
                </td>
                <td className="px-4 py-2.5 text-slate-600">
                  {remainingOf(item)} {item.product.unit.abbreviation}
                </td>
                <td className="px-4 py-2.5">
                  <Input
                    type="number"
                    step="0.01"
                    min={0}
                    max={remainingOf(item)}
                    className="w-28"
                    value={quantities[item.productId] ?? ''}
                    onChange={(e) => setQuantities((prev) => ({ ...prev, [item.productId]: e.target.value }))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </Modal>
  );
}

function CloseRemainingModal({
  purchase,
  isSubmitting,
  onClose,
  onSubmit,
}: {
  purchase: Purchase;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (notes: string) => void;
}) {
  const [notes, setNotes] = useState('');
  const outstanding = purchase.items.filter((item) => Number(item.quantity) - Number(item.receivedQty) - Number(item.closedQty) > 0);

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Close remaining quantity"
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => onSubmit(notes)} isLoading={isSubmitting}>
            Close remaining
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-500">
        Marks the outstanding quantity below as "no further delivery expected". This does <strong>not</strong> add any stock - it just stops these
        lines from counting as outstanding.
      </p>
      <ul className="mb-3 space-y-1 rounded-lg border border-slate-200 p-3 text-sm">
        {outstanding.map((item) => (
          <li key={item.id} className="flex justify-between text-slate-700">
            <span>{item.product.name}</span>
            <span>
              {Number(item.quantity) - Number(item.receivedQty) - Number(item.closedQty)} {item.product.unit.abbreviation} outstanding
            </span>
          </li>
        ))}
      </ul>
      <Textarea label="Notes (optional)" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
    </Modal>
  );
}

const returnReasons: ReturnReason[] = ['DAMAGED', 'EXPIRED', 'WRONG_ITEM', 'POOR_QUALITY', 'OTHER'];

function CreateReturnModal({
  purchaseId,
  items,
  onClose,
  onDone,
}: {
  purchaseId: string;
  items: GoodsReceiptItem[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [lines, setLines] = useState<Record<string, { quantity: string; reason: ReturnReason; notes: string }>>({});
  const [notes, setNotes] = useState('');

  const returnMutation = useMutation({
    mutationFn: () =>
      returnCrud.create({
        purchaseId,
        notes: notes || undefined,
        items: Object.entries(lines)
          .filter(([, line]) => Number(line.quantity) > 0)
          .map(([goodsReceiptItemId, line]) => ({
            goodsReceiptItemId,
            quantity: Number(line.quantity),
            reason: line.reason,
            notes: line.notes || undefined,
          })),
      }),
    onSuccess: () => {
      toast.success('Return requested');
      onDone();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const handleSubmit = () => {
    const active = Object.values(lines).filter((l) => Number(l.quantity) > 0);
    if (active.length === 0) {
      toast.error('Enter a quantity for at least one item');
      return;
    }
    returnMutation.mutate();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Return items to vendor"
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} isLoading={returnMutation.isPending}>
            Submit return
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-500">
        Select the delivered quantity to send back per item. Approving a return decreases inventory and is recorded against the original delivery.
      </p>
      <div className="space-y-2">
        {items.map((item) => {
          const line = lines[item.id] ?? { quantity: '', reason: 'DAMAGED' as ReturnReason, notes: '' };
          return (
            <div key={item.id} className="rounded-lg border border-slate-200 p-2">
              <div className="flex items-end gap-2">
                <div className="flex-[2] text-sm">
                  <p className="font-medium text-slate-900">{item.product.name}</p>
                  <p className="text-xs text-slate-500">
                    Delivered {Number(item.receivedQty) - Number(item.reversedQty)} {item.product.unit.abbreviation}
                  </p>
                </div>
                <Input
                  className="flex-1"
                  label="Quantity"
                  type="number"
                  step="0.01"
                  min={0}
                  max={Number(item.receivedQty) - Number(item.reversedQty)}
                  value={line.quantity}
                  onChange={(e) => setLines((prev) => ({ ...prev, [item.id]: { ...line, quantity: e.target.value } }))}
                />
                <Select
                  className="flex-1"
                  label="Reason"
                  value={line.reason}
                  onChange={(e) => setLines((prev) => ({ ...prev, [item.id]: { ...line, reason: e.target.value as ReturnReason } }))}
                >
                  {returnReasons.map((r) => (
                    <option key={r} value={r}>
                      {r.replace('_', ' ')}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          );
        })}
      </div>
      <Textarea label="Notes (optional)" rows={2} className="mt-3" value={notes} onChange={(e) => setNotes(e.target.value)} />
    </Modal>
  );
}
