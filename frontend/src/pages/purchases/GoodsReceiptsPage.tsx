import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { PackageCheck, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { Card } from '@/components/ui/Card';
import { Can } from '@/components/common/Can';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Pagination } from '@/components/ui/Pagination';
import { goodsReceiptCrud } from '@/services/goodsReceipt.service';
import { warehouseService } from '@/services/catalog.service';
import { getErrorMessage } from '@/lib/apiClient';
import type { GoodsReceipt, GrnStatus } from '@/types';
import { ReverseGoodsReceiptModal } from './ReverseGoodsReceiptModal';
import { date, dateTime, money } from '@/lib/format';

const statusTone: Record<GrnStatus, 'green' | 'red' | 'slate'> = { POSTED: 'green', CANCELLED: 'red', DRAFT: 'slate' };
/** User-facing wording: a CANCELLED GRN is shown as DELETED (it is kept for history, but no longer counts). */
const statusLabel: Record<GrnStatus, string> = { POSTED: 'POSTED', CANCELLED: 'DELETED', DRAFT: 'DRAFT' };

/** A POSTED GRN with some items deleted (reversed) still counts as POSTED - flag it so it isn't mistaken for untouched. */
function hasReversals(g: GoodsReceipt) {
  return g.status === 'POSTED' && g.items.some((i) => Number(i.reversedQty) > 0);
}

export default function GoodsReceiptsPage() {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [warehouseId, setWarehouseId] = useState('');
  const [selected, setSelected] = useState<GoodsReceipt | null>(null);
  const [reversing, setReversing] = useState<GoodsReceipt | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['goods-receipts', page, warehouseId],
    queryFn: () => goodsReceiptCrud.list({ page, limit: 15, warehouseId: warehouseId || undefined }),
  });
  const { data: warehouses } = useQuery({ queryKey: ['warehouses', 'all'], queryFn: () => warehouseService.list({ limit: 100 }) });

  const columns: Column<GoodsReceipt>[] = [
    { header: 'GRN #', accessor: (g) => <span className="font-medium text-slate-900">{g.grnNumber}</span> },
    {
      header: 'Purchase order',
      accessor: (g) => (
        <button
          className="text-brand-600 hover:underline"
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/purchases/${g.purchase.id}`);
          }}
        >
          {g.purchase.purchaseNumber}
        </button>
      ),
    },
    { header: 'Vendor', accessor: (g) => g.supplier.name },
    { header: 'Warehouse', accessor: (g) => g.warehouse.name },
    { header: 'Received by', accessor: (g) => `${g.receivedBy.firstName} ${g.receivedBy.lastName}` },
    { header: 'Date', accessor: (g) => dateTime(g.receivedDate) },
    { header: 'Items', accessor: (g) => g.items.length },
    {
      header: 'Status',
      accessor: (g) => <Badge tone={hasReversals(g) ? 'amber' : statusTone[g.status]}>{hasReversals(g) ? 'SOME ITEMS DELETED' : statusLabel[g.status]}</Badge>,
    },
  ];

  return (
    <div>
      <PageHeader title="Receiving History" description="Every goods receipt note (GRN) recorded against a purchase order." />

      <Card>
        <div className="border-b border-slate-100 p-4">
          <Select
            className="max-w-[220px]"
            value={warehouseId}
            onChange={(e) => {
              setWarehouseId(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All warehouses</option>
            {(warehouses?.data ?? []).map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </Select>
        </div>

        {isLoading ? (
          <TableSkeleton cols={7} />
        ) : isError ? (
          <ErrorState message={getErrorMessage(error)} onRetry={refetch} />
        ) : !data || data.data.length === 0 ? (
          <EmptyState icon={PackageCheck} title="No deliveries recorded yet" description="Receiving stock against a purchase order creates a GRN here." />
        ) : (
          <>
            <DataTable columns={columns} data={data.data} rowKey={(g) => g.id} onRowClick={setSelected} />
            <Pagination meta={data.meta} onPageChange={setPage} />
          </>
        )}
      </Card>

      {selected && (
        <Modal isOpen onClose={() => setSelected(null)} title={selected.grnNumber} size="lg">
          <div className="mb-4 grid grid-cols-2 gap-2 text-sm text-slate-600">
            <p>Purchase order: {selected.purchase.purchaseNumber}</p>
            <p>Supplier: {selected.supplier.name}</p>
            <p>Warehouse: {selected.warehouse.name}</p>
            <p>
              Received by {selected.receivedBy.firstName} {selected.receivedBy.lastName}
            </p>
            <p>Date: {dateTime(selected.receivedDate)}</p>
            <p>
              Status:{' '}
              <Badge tone={hasReversals(selected) ? 'amber' : statusTone[selected.status]}>
                {hasReversals(selected) ? 'SOME ITEMS DELETED' : statusLabel[selected.status]}
              </Badge>
            </p>
            {selected.notes && <p className="col-span-2">Notes: {selected.notes}</p>}
            {selected.status === 'CANCELLED' && (
              <p className="col-span-2 rounded-md bg-red-50 px-3 py-2 text-red-700">
                Deleted
                {selected.cancelledBy && ` by ${selected.cancelledBy.firstName} ${selected.cancelledBy.lastName}`}
                {selected.cancelledAt && ` on ${dateTime(selected.cancelledAt)}`}
                {selected.cancelReason && ` - ${selected.cancelReason}`}
              </p>
            )}
          </div>
          <div className="overflow-hidden rounded-lg border border-slate-200">
            <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Product</th>
                  <th className="px-4 py-2.5 font-medium">Received</th>
                  <th className="px-4 py-2.5 font-medium">Deleted</th>
                  <th className="px-4 py-2.5 font-medium">Unit cost</th>
                  <th className="px-4 py-2.5 font-medium">Batch</th>
                  <th className="px-4 py-2.5 font-medium">Expiry</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selected.items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{item.product.name}</td>
                    <td className="px-4 py-2.5">
                      {Number(item.receivedQty)} {item.product.unit.abbreviation}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {Number(item.reversedQty) > 0 ? (
                        <span className="text-red-600">
                          -{Number(item.reversedQty)} {item.product.unit.abbreviation}
                        </span>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="px-4 py-2.5">{money(item.unitCost)}</td>
                    <td className="px-4 py-2.5 text-slate-500">{item.batchNumber ?? '-'}</td>
                    <td className="px-4 py-2.5 text-slate-500">{item.expiryDate ? date(item.expiryDate) : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
          {selected.status === 'POSTED' && selected.items.some((i) => Number(i.receivedQty) > Number(i.reversedQty)) && (
            <Can permission="goods_receipts.cancel">
              <div className="mt-4 flex justify-end">
                <Button variant="outline" onClick={() => setReversing(selected)}>
                  <Trash2 className="h-4 w-4" /> Received by mistake? Delete items
                </Button>
              </div>
            </Can>
          )}
        </Modal>
      )}

      {reversing && <ReverseGoodsReceiptModal grn={reversing} onClose={() => setReversing(null)} onDone={setSelected} />}
    </div>
  );
}
