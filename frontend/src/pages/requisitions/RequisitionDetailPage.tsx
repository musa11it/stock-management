import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ShoppingCart } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { PageSpinner } from '@/components/ui/Spinner';
import { ErrorState } from '@/components/ui/ErrorState';
import { Can } from '@/components/common/Can';
import { requisitionCrud, decideRequisition, cancelRequisition } from '@/services/requisition.service';
import { getErrorMessage } from '@/lib/apiClient';
import type { RequisitionStatus } from '@/types';
import { ConvertToPurchaseModal } from './ConvertToPurchaseModal';
import { date } from '@/lib/format';

const statusTone: Record<RequisitionStatus, 'slate' | 'amber' | 'green' | 'blue' | 'red' | 'purple'> = {
  DRAFT: 'slate',
  SUBMITTED: 'amber',
  APPROVED: 'blue',
  REJECTED: 'red',
  PARTIALLY_PURCHASED: 'purple',
  FULLY_PURCHASED: 'green',
  PARTIALLY_FULFILLED: 'purple',
  FULFILLED: 'green',
  CLOSED: 'slate',
  CANCELLED: 'red',
};

export default function RequisitionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [isConvertOpen, setIsConvertOpen] = useState(false);

  const {
    data: requisition,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['requisitions', id],
    queryFn: () => requisitionCrud.get(id!),
    enabled: !!id,
  });

  const decideMutation = useMutation({
    mutationFn: (approve: boolean) => decideRequisition(id!, approve),
    onSuccess: (_, approve) => {
      toast.success(approve ? 'Requisition approved' : 'Requisition rejected');
      queryClient.invalidateQueries({ queryKey: ['requisitions'] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const cancelMutation = useMutation({
    mutationFn: () => cancelRequisition(id!),
    onSuccess: () => {
      toast.success('Requisition cancelled');
      queryClient.invalidateQueries({ queryKey: ['requisitions'] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (isLoading) return <PageSpinner />;
  if (isError || !requisition) return <ErrorState message={getErrorMessage(error)} onRetry={refetch} />;

  const outstandingItems = requisition.items.filter((i) => Number(i.purchasedQty) + Number(i.issuedQty) < Number(i.quantity));
  const canConvert = ['APPROVED', 'PARTIALLY_PURCHASED', 'PARTIALLY_FULFILLED'].includes(requisition.status) && outstandingItems.length > 0;
  const canDecide = requisition.status === 'SUBMITTED';
  const canCancel = ['DRAFT', 'SUBMITTED', 'APPROVED'].includes(requisition.status);

  return (
    <div>
      <button onClick={() => navigate('/requisitions')} className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ArrowLeft className="h-4 w-4" /> Back to requisitions
      </button>

      <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold text-slate-900">{requisition.requisitionNumber}</h1>
            <Badge tone={statusTone[requisition.status]}>{requisition.status.replace(/_/g, ' ')}</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Requested by {requisition.requestedBy.firstName} {requisition.requestedBy.lastName} · {requisition.warehouse.name} ·{' '}
            {date(requisition.createdAt)}
          </p>
        </div>
        <div className="flex gap-2">
          {canDecide && (
            <Can permission="requisitions.approve">
              <Button variant="outline" onClick={() => decideMutation.mutate(false)} isLoading={decideMutation.isPending}>
                Reject
              </Button>
              <Button onClick={() => decideMutation.mutate(true)} isLoading={decideMutation.isPending}>
                Approve
              </Button>
            </Can>
          )}
          {canConvert && (
            <Can permission="purchases.create">
              <Button onClick={() => setIsConvertOpen(true)}>
                <ShoppingCart className="h-4 w-4" /> Convert to Purchase Order
              </Button>
            </Can>
          )}
          {canCancel && !canDecide && (
            <Can permission="requisitions.update">
              <Button variant="outline" onClick={() => cancelMutation.mutate()} isLoading={cancelMutation.isPending}>
                Cancel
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
                  <th className="px-5 py-2.5 font-medium">Requested</th>
                  <th className="px-5 py-2.5 font-medium">Purchased</th>
                  <th className="px-5 py-2.5 font-medium">From stock</th>
                  <th className="px-5 py-2.5 font-medium">Remaining</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requisition.items.map((item) => {
                  const remaining = Number(item.quantity) - Number(item.purchasedQty) - Number(item.issuedQty);
                  return (
                    <tr key={item.id}>
                      <td className="px-5 py-3 font-medium text-slate-900">{item.product.name}</td>
                      <td className="px-5 py-3">
                        {Number(item.quantity)} {item.product.unit.abbreviation}
                      </td>
                      <td className="px-5 py-3">
                        <Badge tone={Number(item.purchasedQty) >= Number(item.quantity) ? 'green' : Number(item.purchasedQty) > 0 ? 'blue' : 'slate'}>
                          {Number(item.purchasedQty)} {item.product.unit.abbreviation}
                        </Badge>
                      </td>
                      <td className="px-5 py-3">
                        {Number(item.issuedQty) > 0 ? (
                          <div>
                            <Badge tone="green">
                              {Number(item.issuedQty)} {item.product.unit.abbreviation}
                            </Badge>
                            {(item.issues ?? []).map((issue) => (
                              <p key={issue.id} className="mt-0.5 text-xs text-slate-500">
                                {Number(issue.quantity)} {issue.mode === 'ISSUE' ? 'issued from' : 'transferred from'} {issue.fromWarehouse.name} ·{' '}
                                {issue.issuedBy.firstName} · {date(issue.createdAt)}
                              </p>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-slate-600">
                        {remaining} {item.product.unit.abbreviation}
                      </td>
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
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-slate-600">
            {requisition.reason && <p>Reason: {requisition.reason}</p>}
            {requisition.notes && <p>Notes: {requisition.notes}</p>}
            {requisition.neededByDate && <p>Needed by: {date(requisition.neededByDate)}</p>}
            {requisition.approvedBy && (
              <p>
                Decided by {requisition.approvedBy.firstName} {requisition.approvedBy.lastName}
                {requisition.approvedAt && ` · ${date(requisition.approvedAt)}`}
              </p>
            )}
            {requisition.rejectedReason && <p className="text-red-600">Rejected: {requisition.rejectedReason}</p>}
          </CardContent>
        </Card>
      </div>

      {isConvertOpen && <ConvertToPurchaseModal warehouseId={requisition.warehouseId} requisitions={[requisition]} onClose={() => setIsConvertOpen(false)} />}
    </div>
  );
}
