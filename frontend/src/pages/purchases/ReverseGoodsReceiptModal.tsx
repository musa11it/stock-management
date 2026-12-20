import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Trash2 } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { getGoodsReceiptDeletable, reverseGoodsReceipt } from '@/services/goodsReceipt.service';
import { getErrorMessage } from '@/lib/apiClient';
import { cn } from '@/lib/cn';
import type { GoodsReceipt, GoodsReceiptDeletableLine } from '@/types';
import { money } from '@/lib/format';

type GrnItem = GoodsReceipt['items'][number];

/**
 * "Delete" items received by mistake, item by item (full or partial quantity) or the whole GRN.
 * Shown to users as delete; underneath it is a reversal - the stock, PO and cost are undone, but
 * the deleted lines stay on the GRN (crossed out) as history, and once nothing is left on it the
 * GRN is marked CANCELLED (shown as DELETED).
 *
 * Quantities come from the server (GET /goods-receipts/:id/deletable), so every line starts at
 * exactly what can really be deleted - anything on a supplier return or already used is shown
 * and left out up front, instead of failing on save.
 */
export function ReverseGoodsReceiptModal({ grn, onClose, onDone }: { grn: GoodsReceipt; onClose: () => void; onDone?: (updated: GoodsReceipt) => void }) {
  const { data: deletable, isLoading } = useQuery({
    queryKey: ['goods-receipts', grn.id, 'deletable'],
    queryFn: () => getGoodsReceiptDeletable(grn.id),
  });

  return (
    <Modal isOpen onClose={onClose} title={`Delete items from ${grn.grnNumber}`} size="lg">
      {isLoading || !deletable ? (
        <p className="text-sm text-slate-500">Checking what can be deleted...</p>
      ) : (
        <DeleteForm grn={grn} deletable={deletable} onClose={onClose} onDone={onDone} />
      )}
    </Modal>
  );
}

function DeleteForm({
  grn,
  deletable,
  onClose,
  onDone,
}: {
  grn: GoodsReceipt;
  deletable: GoodsReceiptDeletableLine[];
  onClose: () => void;
  onDone?: (updated: GoodsReceipt) => void;
}) {
  const queryClient = useQueryClient();
  const infoOf = (item: GrnItem) => deletable.find((d) => d.goodsReceiptItemId === item.id);
  const maxOf = (item: GrnItem) => Number(infoOf(item)?.deletable ?? 0);
  const deletableItems = grn.items.filter((item) => maxOf(item) > 0);

  // item id -> quantity to delete (present only for items marked for deletion)
  const [marked, setMarked] = useState<Record<string, string>>(() =>
    deletableItems.length === 1 ? { [deletableItems[0].id]: String(maxOf(deletableItems[0])) } : {},
  );
  const [reason, setReason] = useState('');

  const toggle = (item: GrnItem) =>
    setMarked((prev) => {
      const next = { ...prev };
      if (item.id in next) delete next[item.id];
      else next[item.id] = String(maxOf(item));
      return next;
    });

  const lines = deletableItems.filter((item) => item.id in marked).map((item) => ({ goodsReceiptItemId: item.id, quantity: Number(marked[item.id]) || 0 }));
  const invalidLine = deletableItems.some((item) => item.id in marked && ((Number(marked[item.id]) || 0) <= 0 || Number(marked[item.id]) > maxOf(item)));
  const reasonOk = reason.trim().length >= 3;
  // Some quantity will stay on the GRN whatever happens (returned or already used).
  const blocked = grn.items.filter((item) => {
    const info = infoOf(item);
    return info && Number(info.remaining) > Number(info.deletable);
  });

  const mutation = useMutation({
    mutationFn: (mode: 'selected' | 'all') => reverseGoodsReceipt(grn.id, { items: mode === 'all' ? undefined : lines, reason: reason.trim() }),
    onSuccess: (updated) => {
      toast.success(updated.status === 'CANCELLED' ? `${grn.grnNumber} deleted - stock removed from inventory` : 'Selected items deleted');
      queryClient.invalidateQueries({ queryKey: ['goods-receipts'] });
      queryClient.invalidateQueries({ queryKey: ['purchases'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
      queryClient.invalidateQueries({ queryKey: ['overview'] });
      onDone?.(updated);
      onClose();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <div>
      <p className="mb-3 text-sm text-slate-500">
        Delete the items received by mistake - lower the quantity to delete only part of an item - or delete the whole GRN. The stock is removed from inventory
        and the purchase order goes back to &quot;not yet received&quot; for that amount, so you can receive it again correctly. Deleted items stay visible
        (crossed out) for history.
      </p>

      <div className="space-y-2">
        {grn.items.map((item) => {
          const info = infoOf(item);
          const max = maxOf(item);
          const fullyDeleted = Number(item.receivedQty) - Number(item.reversedQty) <= 0;
          const isMarked = item.id in marked;
          const qty = Number(marked[item.id]) || 0;
          const unit = item.product.unit.abbreviation;
          return (
            <div
              key={item.id}
              className={cn(
                'flex items-center gap-3 rounded-lg border p-2.5',
                max <= 0 ? 'border-slate-100 bg-slate-50' : isMarked ? 'border-red-300 bg-red-50' : 'border-slate-200',
              )}
            >
              <div className="flex-[2] text-sm">
                <p className={cn('font-medium text-slate-900', fullyDeleted && 'line-through opacity-60')}>{item.product.name}</p>
                <p className="text-xs text-slate-500">
                  Received {Number(item.receivedQty)} {unit} @ {money(item.unitCost)}
                </p>
                {info && !fullyDeleted && (
                  <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs">
                    <span className={max > 0 ? 'font-medium text-slate-700' : 'text-slate-400'}>
                      Can delete: {max} {unit}
                    </span>
                    {Number(item.reversedQty) > 0 && (
                      <span className="text-red-600">
                        · already deleted {Number(item.reversedQty)} {unit}
                      </span>
                    )}
                    {Number(info.onReturn) > 0 && (
                      <span className="text-amber-700">
                        · {Number(info.onReturn)} {unit} on supplier return
                      </span>
                    )}
                    {Number(info.used) > 0 && (
                      <span className="text-amber-700">
                        · {Number(info.used)} {unit} already used
                      </span>
                    )}
                  </p>
                )}
              </div>

              {fullyDeleted ? (
                <span className="text-xs font-medium text-slate-500">Deleted</span>
              ) : max <= 0 ? (
                <span className="max-w-[140px] text-right text-xs text-slate-500">Nothing left to delete</span>
              ) : (
                <>
                  {isMarked && (
                    <Input
                      className="w-32"
                      type="number"
                      step="0.001"
                      min={0}
                      max={max}
                      aria-label={`Quantity of ${item.product.name} to delete`}
                      value={marked[item.id]}
                      error={qty > max ? `Max ${max}` : qty <= 0 ? 'Enter a quantity' : undefined}
                      onChange={(e) => setMarked((prev) => ({ ...prev, [item.id]: e.target.value }))}
                    />
                  )}
                  <Button
                    size="sm"
                    variant={isMarked ? 'ghost' : 'outline'}
                    className={isMarked ? '' : 'text-red-600 hover:bg-red-50'}
                    onClick={() => toggle(item)}
                  >
                    {isMarked ? (
                      'Keep'
                    ) : (
                      <>
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </>
                    )}
                  </Button>
                </>
              )}
            </div>
          );
        })}
      </div>

      {blocked.length > 0 && deletableItems.length > 0 && (
        <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
          &quot;Delete whole GRN&quot; deletes everything that can be deleted. Stock on a supplier return or already used stays on the GRN - finish or reject
          the return first, or correct used stock with a stock adjustment.
        </p>
      )}
      {deletableItems.length === 0 && (
        <p className="mt-3 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Nothing on this GRN can be deleted any more - what is left is on a supplier return or has already been used.
        </p>
      )}

      {deletableItems.length > 0 && (
        <div className="mt-3">
          <Textarea
            label="Reason (required)"
            rows={2}
            placeholder="Why? e.g. Received on the wrong PO / counted 3 KG, not 4"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      )}

      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
        {deletableItems.length > 1 && (
          <Button
            variant="outline"
            className="border-red-300 text-red-600 hover:bg-red-50"
            disabled={!reasonOk || mutation.isPending}
            onClick={() => mutation.mutate('all')}
          >
            <Trash2 className="h-4 w-4" /> Delete whole GRN
          </Button>
        )}
        {deletableItems.length > 0 && (
          <Button
            variant="danger"
            disabled={lines.length === 0 || invalidLine || !reasonOk}
            isLoading={mutation.isPending}
            onClick={() => mutation.mutate('selected')}
          >
            <Trash2 className="h-4 w-4" /> Delete {lines.length === 1 ? '1 item' : `${lines.length} items`}
          </Button>
        )}
      </div>
    </div>
  );
}
