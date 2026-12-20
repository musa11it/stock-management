import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Undo2 } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { Can } from '@/components/common/Can';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Badge } from '@/components/ui/Badge';
import { Pagination } from '@/components/ui/Pagination';
import { returnCrud, decideReturn } from '@/services/return.service';
import { getErrorMessage } from '@/lib/apiClient';
import type { PurchaseReturn, ReturnStatus } from '@/types';
import { date } from '@/lib/format';

// APPROVED isn't reachable from this app's flow (decideReturn jumps REQUESTED -> COMPLETED/REJECTED
// in one step - see backend return.service.ts) but the tone map stays exhaustive for the type.
const statusTone: Record<ReturnStatus, 'slate' | 'amber' | 'green' | 'blue' | 'red'> = {
  REQUESTED: 'amber',
  APPROVED: 'blue',
  COMPLETED: 'green',
  REJECTED: 'red',
};

export default function ReturnsPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState<PurchaseReturn | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['returns', page, status],
    queryFn: () => returnCrud.list({ page, limit: 15, status: status || undefined }),
  });

  const decideMutation = useMutation({
    mutationFn: ({ id, approve }: { id: string; approve: boolean }) => decideReturn(id, approve),
    onSuccess: (updated, { approve }) => {
      toast.success(approve ? 'Return approved and stock updated' : 'Return rejected');
      queryClient.invalidateQueries({ queryKey: ['returns'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
      queryClient.invalidateQueries({ queryKey: ['purchases'] });
      setSelected(updated);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const columns: Column<PurchaseReturn>[] = [
    { header: 'Return #', accessor: (r) => <span className="font-medium text-slate-900">{r.returnNumber}</span> },
    { header: 'Purchase order', accessor: (r) => r.purchase.purchaseNumber },
    { header: 'Vendor', accessor: (r) => r.supplier.name },
    { header: 'Requested by', accessor: (r) => `${r.requestedBy.firstName} ${r.requestedBy.lastName}` },
    { header: 'Date', accessor: (r) => date(r.createdAt) },
    { header: 'Items', accessor: (r) => r.items.length },
    { header: 'Status', accessor: (r) => <Badge tone={statusTone[r.status]}>{r.status}</Badge> },
  ];

  return (
    <div>
      <PageHeader title="Returns" description="Received goods sent back to vendors - damaged, expired, wrong or poor quality items." />

      <Card>
        <div className="border-b border-slate-100 p-4">
          <Select
            className="max-w-[220px]"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {(['REQUESTED', 'COMPLETED', 'REJECTED'] as const).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </div>

        {isLoading ? (
          <TableSkeleton cols={7} />
        ) : isError ? (
          <ErrorState message={getErrorMessage(error)} onRetry={refetch} />
        ) : !data || data.data.length === 0 ? (
          <EmptyState icon={Undo2} title="No returns yet" description="Returns raised from a purchase order's delivery history appear here." />
        ) : (
          <>
            <DataTable columns={columns} data={data.data} rowKey={(r) => r.id} onRowClick={setSelected} />
            <Pagination meta={data.meta} onPageChange={setPage} />
          </>
        )}
      </Card>

      {selected && (
        <Modal isOpen onClose={() => setSelected(null)} title={selected.returnNumber} size="lg">
          <div className="mb-4 grid grid-cols-2 gap-2 text-sm text-slate-600">
            <p>Purchase order: {selected.purchase.purchaseNumber}</p>
            <p>Supplier: {selected.supplier.name}</p>
            <p>Warehouse: {selected.warehouse.name}</p>
            <p>
              Requested by {selected.requestedBy.firstName} {selected.requestedBy.lastName}
            </p>
            {selected.approvedBy && (
              <p>
                Decided by {selected.approvedBy.firstName} {selected.approvedBy.lastName}
              </p>
            )}
            {selected.notes && <p className="col-span-2">Notes: {selected.notes}</p>}
          </div>
          <div className="overflow-hidden rounded-lg border border-slate-200">
            <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Product</th>
                  <th className="px-4 py-2.5 font-medium">Quantity</th>
                  <th className="px-4 py-2.5 font-medium">Reason</th>
                  <th className="px-4 py-2.5 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selected.items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{item.product.name}</td>
                    <td className="px-4 py-2.5">
                      {Number(item.quantity)} {item.product.unit.abbreviation}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500">{item.reason.replace('_', ' ')}</td>
                    <td className="px-4 py-2.5 text-slate-500">{item.notes ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>

          {selected.status === 'REQUESTED' && (
            <Can permission="returns.approve">
              <div className="mt-4 flex justify-end gap-2">
                <Button variant="outline" onClick={() => decideMutation.mutate({ id: selected.id, approve: false })} isLoading={decideMutation.isPending}>
                  Reject
                </Button>
                <Button onClick={() => decideMutation.mutate({ id: selected.id, approve: true })} isLoading={decideMutation.isPending}>
                  Approve &amp; update stock
                </Button>
              </div>
            </Can>
          )}
        </Modal>
      )}
    </div>
  );
}
