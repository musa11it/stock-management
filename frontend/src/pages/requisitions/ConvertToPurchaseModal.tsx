import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useFieldArray } from 'react-hook-form';
import { formResolver } from '@/lib/zodForm';
import { z } from 'zod';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { Info, PackageOpen } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { purchaseCrud } from '@/services/purchase.service';
import { getStockAvailability, issueRequisitionFromStock } from '@/services/requisition.service';
import { useAuth } from '@/hooks/useAuth';
import { supplierService } from '@/services/catalog.service';
import { getErrorMessage } from '@/lib/apiClient';
import type { Product, Requisition, StockAvailability } from '@/types';
import { money } from '@/lib/format';

/** One requisition's contribution to a consolidated PO line - what keeps a "60kg flour" line traceable back to each requester. */
interface AllocationBreakdown {
  requisitionItemId: string;
  requisitionId: string;
  requisitionNumber: string;
  requestedByName: string;
  requested: number;
  alreadyPurchased: number;
  /** Already given from existing stock (requisition "issue from stock"). */
  alreadyIssued: number;
  outstanding: number;
}

interface ConsolidatedLine {
  productId: string;
  product: Product;
  breakdown: AllocationBreakdown[];
  totalRequested: number;
  totalAlreadyPurchased: number;
  totalAlreadyIssued: number;
  totalOutstanding: number;
}

/** Groups every selected requisition's outstanding items by product - several requisitions requesting the same product become ONE PO line. */
function buildConsolidatedLines(requisitions: Requisition[]): ConsolidatedLine[] {
  const byProduct = new Map<string, ConsolidatedLine>();
  for (const r of requisitions) {
    for (const item of r.items) {
      const outstanding = Number(item.quantity) - Number(item.purchasedQty) - Number(item.issuedQty ?? 0);
      if (outstanding <= 0) continue;
      let line = byProduct.get(item.productId);
      if (!line) {
        line = {
          productId: item.productId,
          product: item.product,
          breakdown: [],
          totalRequested: 0,
          totalAlreadyPurchased: 0,
          totalAlreadyIssued: 0,
          totalOutstanding: 0,
        };
        byProduct.set(item.productId, line);
      }
      line.breakdown.push({
        requisitionItemId: item.id,
        requisitionId: r.id,
        requisitionNumber: r.requisitionNumber,
        requestedByName: `${r.requestedBy.firstName} ${r.requestedBy.lastName}`,
        requested: Number(item.quantity),
        alreadyPurchased: Number(item.purchasedQty),
        alreadyIssued: Number(item.issuedQty ?? 0),
        outstanding,
      });
      line.totalRequested += Number(item.quantity);
      line.totalAlreadyPurchased += Number(item.purchasedQty);
      line.totalAlreadyIssued += Number(item.issuedQty ?? 0);
      line.totalOutstanding += outstanding;
    }
  }
  return [...byProduct.values()];
}

/**
 * Distributes a (possibly edited) line quantity across its constituent requisition items,
 * first-come-first-served up to each one's outstanding amount. Left untouched, this exactly
 * reproduces each requisition's outstanding qty (the default); reducing the line below the
 * combined outstanding covers earlier requisitions first and leaves the rest for a later PO -
 * partial purchasing keeps working per requisition, not just per PO.
 */
function computeAllocations(breakdown: AllocationBreakdown[], lineQuantity: number): { requisitionItemId: string; quantity: number }[] {
  let remaining = lineQuantity;
  const result: { requisitionItemId: string; quantity: number }[] = [];
  for (const b of breakdown) {
    if (remaining <= 0) break;
    const take = Math.min(b.outstanding, remaining);
    if (take > 0) result.push({ requisitionItemId: b.requisitionItemId, quantity: take });
    remaining -= take;
  }
  return result;
}

const lineSchema = z.object({
  // 0 = nothing to buy for this product (e.g. it is fully covered from stock below).
  quantity: z.coerce.number().min(0, 'Cannot be negative'),
  unitCost: z.coerce.number().min(0, 'Cannot be negative'),
});

const convertSchema = z
  .object({
    supplierId: z.string().optional(),
    invoiceNumber: z.string().optional(),
    notes: z.string().optional(),
    lines: z.array(lineSchema).min(1),
  })
  // A supplier is only needed when at least one product is actually being bought.
  .superRefine((values, ctx) => {
    if (values.lines.some((l) => l.quantity > 0) && !values.supplierId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['supplierId'], message: 'Select a vendor' });
    }
  });
type ConvertFormValues = z.infer<typeof convertSchema>;

/** Per product line: fill (part of) it from existing stock instead of buying it. */
interface StockChoice {
  enabled: boolean;
  warehouseId: string;
  quantity: string;
}

/** Usable stock for one product, the requisition's own warehouse first, then the fullest. */
function stockRowsFor(availability: StockAvailability[] | undefined, productId: string, requisitionWarehouseId: string) {
  return (availability ?? [])
    .filter((a) => a.productId === productId && Number(a.usable) > 0)
    .sort((a, b) => (a.warehouseId === requisitionWarehouseId ? -1 : b.warehouseId === requisitionWarehouseId ? 1 : Number(b.usable) - Number(a.usable)));
}

/**
 * One combined purchase order out of the outstanding items of one OR SEVERAL approved
 * requisitions. A Purchase has a single warehouseId and a single supplierId - callers must only
 * pass requisitions that already share the same warehouse (see RequisitionsPage's multi-select).
 */
export function ConvertToPurchaseModal({ warehouseId, requisitions, onClose }: { warehouseId: string; requisitions: Requisition[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const { data: suppliers } = useQuery({ queryKey: ['suppliers', 'all'], queryFn: () => supplierService.list({ limit: 100 }) });

  const consolidatedLines = useMemo(() => buildConsolidatedLines(requisitions), [requisitions]);

  // "Use stock instead of buying" - only for users allowed to issue requisitions from stock.
  const canUseStock = hasPermission('requisitions.issue');
  const { data: availability } = useQuery({
    queryKey: [
      'requisitions',
      'stock-availability',
      consolidatedLines
        .map((l) => l.productId)
        .sort()
        .join(','),
    ],
    queryFn: () => getStockAvailability(consolidatedLines.map((l) => l.productId)),
    enabled: canUseStock && consolidatedLines.length > 0,
  });
  const [stock, setStock] = useState<Record<number, StockChoice>>({});

  const {
    register,
    handleSubmit,
    control,
    watch,
    setValue,
    formState: { errors },
  } = useForm<ConvertFormValues>({
    resolver: formResolver(convertSchema),
    defaultValues: {
      lines: consolidatedLines.map((line) => ({ quantity: line.totalOutstanding, unitCost: Number(line.product.costPrice) || 0 })),
    },
  });
  const { fields } = useFieldArray({ control, name: 'lines' });
  const watchedLines = watch('lines');
  const total = useMemo(() => watchedLines?.reduce((sum, l) => sum + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0), 0) ?? 0, [watchedLines]);

  const rowsFor = (index: number) => stockRowsFor(availability, consolidatedLines[index].productId, warehouseId);
  const usableIn = (index: number, whId: string) => Number(rowsFor(index).find((r) => r.warehouseId === whId)?.usable ?? 0);
  const stockQtyOf = (index: number) => (stock[index]?.enabled ? Number(stock[index].quantity) || 0 : 0);
  const stockErrorOf = (index: number) => {
    const choice = stock[index];
    if (!choice?.enabled) return undefined;
    const qty = Number(choice.quantity) || 0;
    if (qty <= 0) return 'Enter a quantity';
    if (qty > usableIn(index, choice.warehouseId)) return `Only ${usableIn(index, choice.warehouseId)} in stock there`;
    if (qty > consolidatedLines[index].totalOutstanding) return `Max ${consolidatedLines[index].totalOutstanding} (outstanding)`;
    return undefined;
  };

  /** Set how much of a line comes from stock; the PO quantity follows (outstanding minus stock), still editable. */
  const applyStock = (index: number, choice: StockChoice) => {
    setStock((prev) => ({ ...prev, [index]: choice }));
    const fromStock = choice.enabled ? Number(choice.quantity) || 0 : 0;
    setValue(`lines.${index}.quantity`, Math.max(consolidatedLines[index].totalOutstanding - fromStock, 0), { shouldValidate: true });
  };
  const enableStock = (index: number) => {
    const best = rowsFor(index)[0];
    if (!best) return;
    applyStock(index, {
      enabled: true,
      warehouseId: best.warehouseId,
      quantity: String(Math.min(consolidatedLines[index].totalOutstanding, Number(best.usable))),
    });
  };
  const disableStock = (index: number) => applyStock(index, { enabled: false, warehouseId: '', quantity: '' });
  const linesWithStock = consolidatedLines.map((_, index) => index).filter((index) => rowsFor(index).length > 0);
  const usingStock = consolidatedLines.some((_, index) => stockQtyOf(index) > 0);
  const buying = (watchedLines ?? []).some((l) => (Number(l.quantity) || 0) > 0);
  const stockInvalid = consolidatedLines.some((_, index) => stockErrorOf(index));

  const createMutation = useMutation({
    mutationFn: async (values: ConvertFormValues) => {
      // Stock first (split across requisitions first-come-first-served, like the PO), then the PO
      // for whatever is still missing - allocated against what is left after the stock.
      const issueLines: { requisitionItemId: string; fromWarehouseId: string; quantity: number }[] = [];
      const poItems: { productId: string; quantity: number; unitCost: number; requisitionAllocations: { requisitionItemId: string; quantity: number }[] }[] =
        [];
      consolidatedLines.forEach((line, index) => {
        const fromStock = stockQtyOf(index);
        const stockAllocations = fromStock > 0 ? computeAllocations(line.breakdown, fromStock) : [];
        for (const a of stockAllocations)
          issueLines.push({ requisitionItemId: a.requisitionItemId, fromWarehouseId: stock[index].warehouseId, quantity: a.quantity });

        const poQty = values.lines[index].quantity;
        if (poQty > 0) {
          const leftAfterStock = line.breakdown.map((b) => ({
            ...b,
            outstanding: b.outstanding - (stockAllocations.find((a) => a.requisitionItemId === b.requisitionItemId)?.quantity ?? 0),
          }));
          poItems.push({
            productId: line.productId,
            quantity: poQty,
            unitCost: values.lines[index].unitCost,
            requisitionAllocations: computeAllocations(leftAfterStock, poQty),
          });
        }
      });
      if (issueLines.length === 0 && poItems.length === 0) throw new Error('Nothing to do - set a PO quantity or use stock for at least one product.');

      let issued = false;
      try {
        if (issueLines.length > 0) {
          await issueRequisitionFromStock({ lines: issueLines, notes: values.notes || undefined });
          issued = true;
        }
        const purchase =
          poItems.length > 0
            ? await purchaseCrud.create({
                supplierId: values.supplierId!,
                warehouseId,
                invoiceNumber: values.invoiceNumber,
                notes: values.notes,
                items: poItems,
              })
            : null;
        return { purchase, issued };
      } catch (err) {
        if (issued) throw new Error(`Stock was issued, but the purchase order could not be created: ${getErrorMessage(err)}`);
        throw err;
      }
    },
    onSuccess: ({ purchase, issued }) => {
      if (purchase) {
        toast.success(
          issued
            ? 'Stock issued and purchase order created for the rest'
            : requisitions.length > 1
              ? 'Purchase order created from the selected requisitions'
              : 'Purchase order created from this requisition',
        );
      } else {
        toast.success('Issued from stock - no purchase order needed');
      }
      queryClient.invalidateQueries({ queryKey: ['requisitions'] });
      queryClient.invalidateQueries({ queryKey: ['purchases'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
      queryClient.invalidateQueries({ queryKey: ['overview'] });
      onClose();
      if (purchase) navigate(`/purchases/${purchase.id}`);
    },
    onError: (err) => {
      toast.error(err instanceof Error && !('isAxiosError' in err) ? err.message : getErrorMessage(err));
      queryClient.invalidateQueries({ queryKey: ['requisitions'] });
    },
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Convert to purchase order"
      size="xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button form="convert-form" type="submit" isLoading={createMutation.isPending} disabled={stockInvalid}>
            {usingStock ? (buying ? 'Issue stock & create purchase order' : 'Issue from stock') : 'Create purchase order'}
          </Button>
        </>
      }
    >
      <form id="convert-form" onSubmit={handleSubmit((values) => createMutation.mutate(values))} className="space-y-4">
        <div className="rounded-lg border border-slate-200 p-3">
          <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">
            {requisitions.length > 1 ? `${requisitions.length} requisitions` : '1 requisition'} · {requisitions[0]?.warehouse.name}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {requisitions.map((r) => (
              <Badge key={r.id} tone="slate">
                {r.requisitionNumber} · {r.requestedBy.firstName} {r.requestedBy.lastName}
              </Badge>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Select label="Vendor" error={errors.supplierId?.message} {...register('supplierId')}>
            <option value="">Select vendor</option>
            {(suppliers?.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Input label="Invoice number (optional)" {...register('invoiceNumber')} />
        </div>
        <p className="flex items-start gap-1.5 text-xs text-slate-500">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          This purchase order bills every line below to one vendor. If different products here should go to different vendors, close this and convert those
          requisitions into separate purchase orders instead.
        </p>

        {canUseStock && linesWithStock.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            <span className="flex items-center gap-1.5">
              <PackageOpen className="h-4 w-4" />
              {linesWithStock.length} of {consolidatedLines.length} product{consolidatedLines.length > 1 ? 's are' : ' is'} already in stock - you can give them
              from inventory instead of buying.
            </span>
            <Button type="button" size="sm" variant="outline" onClick={() => linesWithStock.forEach((index) => !stock[index]?.enabled && enableStock(index))}>
              Use available stock for all
            </Button>
          </div>
        )}

        <div className="space-y-3">
          {fields.map((field, index) => {
            const line = consolidatedLines[index];
            const lineQty = Number(watchedLines?.[index]?.quantity) || 0;
            const lineCost = Number(watchedLines?.[index]?.unitCost) || 0;
            return (
              <div key={field.id} className="rounded-lg border border-slate-200 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <p className="font-medium text-slate-900">{line.product.name}</p>
                  <div className="flex gap-1.5 text-xs">
                    <Badge tone="slate">Requested {line.totalRequested}</Badge>
                    <Badge tone="blue">Purchased {line.totalAlreadyPurchased}</Badge>
                    {line.totalAlreadyIssued > 0 && <Badge tone="green">From stock {line.totalAlreadyIssued}</Badge>}
                    <Badge tone="amber">Outstanding {line.totalOutstanding}</Badge>
                  </div>
                </div>

                {line.breakdown.length > 1 ? (
                  <div className="overflow-x-auto">
                  <table className="mb-2 w-full text-left text-xs text-slate-600">
                    <thead>
                      <tr className="text-slate-400">
                        <th className="py-1 font-medium">Requisition</th>
                        <th className="py-1 font-medium">Requester</th>
                        <th className="py-1 font-medium">Requested</th>
                        <th className="py-1 font-medium">Purchased</th>
                        <th className="py-1 font-medium">Outstanding</th>
                      </tr>
                    </thead>
                    <tbody>
                      {line.breakdown.map((b) => (
                        <tr key={b.requisitionItemId}>
                          <td className="py-0.5">{b.requisitionNumber}</td>
                          <td className="py-0.5">{b.requestedByName}</td>
                          <td className="py-0.5">{b.requested}</td>
                          <td className="py-0.5">{b.alreadyPurchased}</td>
                          <td className="py-0.5">{b.outstanding}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                ) : (
                  <p className="mb-2 text-xs text-slate-500">
                    {line.breakdown[0].requisitionNumber} · {line.breakdown[0].requestedByName}
                  </p>
                )}

                {canUseStock &&
                  (() => {
                    const rows = rowsFor(index);
                    const choice = stock[index];
                    const unit = line.product.unit.abbreviation;
                    if (rows.length === 0) {
                      return availability ? <p className="mb-2 text-xs text-slate-400">Not in stock in any warehouse - buy it below.</p> : null;
                    }
                    const source = rows.find((r) => r.warehouseId === choice?.warehouseId);
                    return (
                      <div className="mb-2 rounded-md border border-emerald-100 bg-emerald-50/50 p-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                          <span className="font-medium text-emerald-800">In stock:</span>
                          {rows.map((r) => (
                            <Badge key={r.warehouseId} tone="green">
                              {r.warehouseName}
                              {r.warehouseId === warehouseId && ' (this warehouse)'}: {Number(r.usable)} {unit}
                            </Badge>
                          ))}
                          {choice?.enabled ? (
                            <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={() => disableStock(index)}>
                              Don&apos;t use stock
                            </Button>
                          ) : (
                            <Button type="button" size="sm" className="ml-auto bg-emerald-600 hover:bg-emerald-700" onClick={() => enableStock(index)}>
                              <PackageOpen className="h-3.5 w-3.5" /> Use stock instead of buying
                            </Button>
                          )}
                        </div>
                        {choice?.enabled && (
                          <div className="mt-2 flex flex-wrap items-end gap-3">
                            <Select
                              className="w-60"
                              label="Take from"
                              value={choice.warehouseId}
                              onChange={(e) =>
                                applyStock(index, {
                                  ...choice,
                                  warehouseId: e.target.value,
                                  quantity: String(Math.min(line.totalOutstanding, usableIn(index, e.target.value))),
                                })
                              }
                            >
                              {rows.map((r) => (
                                <option key={r.warehouseId} value={r.warehouseId}>
                                  {r.warehouseName} ({Number(r.usable)} {unit})
                                </option>
                              ))}
                            </Select>
                            <Input
                              className="w-32"
                              label={`From stock (${unit})`}
                              type="number"
                              step="0.01"
                              min={0}
                              value={choice.quantity}
                              error={stockErrorOf(index)}
                              onChange={(e) => applyStock(index, { ...choice, quantity: e.target.value })}
                            />
                            <p className="pb-2 text-xs text-slate-500">
                              {choice.warehouseId === warehouseId
                                ? `Handed out of ${source?.warehouseName ?? 'this warehouse'} - stock goes down.`
                                : `Moved from ${source?.warehouseName ?? 'that warehouse'} into ${requisitions[0]?.warehouse.name}.`}
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                <div className="flex items-end gap-3">
                  <Input
                    className="w-32"
                    label={`PO quantity (${line.product.unit.abbreviation})`}
                    type="number"
                    step="0.01"
                    {...register(`lines.${index}.quantity` as const)}
                  />
                  <Input className="w-32" label="Unit cost" type="number" step="0.01" {...register(`lines.${index}.unitCost` as const)} />
                  <p className="pb-2 text-sm text-slate-500">= {money(lineQty * lineCost)}</p>
                </div>
                {lineQty === 0 && stockQtyOf(index) >= line.totalOutstanding && (
                  <p className="mt-1 text-xs text-emerald-700">Fully covered from stock - not added to the purchase order.</p>
                )}
                {lineQty === 0 && stockQtyOf(index) < line.totalOutstanding && (
                  <p className="mt-1 text-xs text-slate-500">Not buying this product now - it stays outstanding.</p>
                )}
                {lineQty > 0 && lineQty + stockQtyOf(index) < line.totalOutstanding && (
                  <p className="mt-1 text-xs text-amber-600">
                    Below combined outstanding ({line.totalOutstanding}) - covers each requisition in order until this quantity runs out; the rest stays
                    outstanding for a later PO.
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <Textarea label="Notes (optional)" rows={2} {...register('notes')} />

        <div className="rounded-lg bg-slate-50 p-3 text-sm">
          <div className="flex justify-between font-semibold text-slate-900">
            <span>Total</span>
            <span>{money(total)}</span>
          </div>
        </div>
      </form>
    </Modal>
  );
}
