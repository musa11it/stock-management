import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useFieldArray } from 'react-hook-form';
import { formResolver } from '@/lib/zodForm';
import { z } from 'zod';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { ClipboardList, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { Can } from '@/components/common/Can';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { Modal } from '@/components/ui/Modal';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Badge } from '@/components/ui/Badge';
import { Pagination } from '@/components/ui/Pagination';
import { requisitionCrud } from '@/services/requisition.service';
import { productService, warehouseService } from '@/services/catalog.service';
import { getErrorMessage } from '@/lib/apiClient';
import { useAuth } from '@/hooks/useAuth';
import { useProductAssignments, filterProductsForWarehouse } from '@/hooks/useProductAssignments';
import type { Product, Requisition, RequisitionStatus } from '@/types';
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

/** Convertible = approved (fully or partially purchased so far) and still has something outstanding. */
function isConvertible(r: Requisition): boolean {
  return (
    ['APPROVED', 'PARTIALLY_PURCHASED', 'PARTIALLY_FULFILLED'].includes(r.status) &&
    r.items.some((i) => Number(i.purchasedQty) + Number(i.issuedQty) < Number(i.quantity))
  );
}

const itemSchema = z.object({
  productId: z.string().uuid('Select a product'),
  quantity: z.coerce.number().positive('Must be > 0'),
  notes: z.string().optional(),
});

const schema = z.object({
  warehouseId: z.string().uuid('Select a warehouse'),
  reason: z.string().optional(),
  notes: z.string().optional(),
  items: z.array(itemSchema).min(1, 'Add at least one item'),
});
type FormValues = z.infer<typeof schema>;

export default function RequisitionsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { user, hasRole } = useAuth();
  const isApprover = hasRole('MANAGER', 'SUPER_ADMIN');
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [mineOnly, setMineOnly] = useState(!isApprover);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selected, setSelected] = useState<Requisition[]>([]);
  const [isConvertOpen, setIsConvertOpen] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['requisitions', page, status, mineOnly],
    queryFn: () => requisitionCrud.list({ page, limit: 15, status: status || undefined, requestedById: mineOnly ? user?.id : undefined }),
  });

  const { data: warehouses } = useQuery({ queryKey: ['warehouses', 'all'], queryFn: () => warehouseService.list({ limit: 100 }) });
  const { data: products } = useQuery({ queryKey: ['products', 'all'], queryFn: () => productService.list({ limit: 200 }) });

  const createMutation = useMutation({
    mutationFn: (values: FormValues) => requisitionCrud.create(values),
    onSuccess: () => {
      toast.success('Requisition submitted for approval');
      queryClient.invalidateQueries({ queryKey: ['requisitions'] });
      setIsCreateOpen(false);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const toggleSelected = (requisition: Requisition) => {
    setSelected((prev) => {
      const already = prev.some((r) => r.id === requisition.id);
      if (already) return prev.filter((r) => r.id !== requisition.id);
      if (prev.length > 0 && prev[0].warehouseId !== requisition.warehouseId) {
        toast.error('A single purchase order can only cover one warehouse - deselect the others first, or convert them separately.');
        return prev;
      }
      return [...prev, requisition];
    });
  };

  const columns: Column<Requisition>[] = [
    {
      header: '',
      headerClassName: 'w-8',
      accessor: (r) =>
        isConvertible(r) ? (
          <input type="checkbox" checked={selected.some((s) => s.id === r.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggleSelected(r)} />
        ) : null,
    },
    { header: 'Requisition #', accessor: (r) => <span className="font-medium text-slate-900">{r.requisitionNumber}</span> },
    { header: 'Requested by', accessor: (r) => `${r.requestedBy.firstName} ${r.requestedBy.lastName}` },
    { header: 'Warehouse', accessor: (r) => r.warehouse.name },
    { header: 'Items', accessor: (r) => r.items.length },
    { header: 'Date', accessor: (r) => date(r.createdAt) },
    { header: 'Status', accessor: (r) => <Badge tone={statusTone[r.status]}>{r.status.replace(/_/g, ' ')}</Badge> },
  ];

  return (
    <div>
      <PageHeader
        title="Requisitions"
        description="Staff requests for products, awaiting approval and purchase."
        action={
          <div className="flex gap-2">
            {selected.length > 0 && (
              <Can permission="purchases.create">
                <Button variant="outline" onClick={() => setIsConvertOpen(true)}>
                  <ShoppingCart className="h-4 w-4" /> Convert Selected ({selected.length}) to PO
                </Button>
              </Can>
            )}
            <Can permission="requisitions.create">
              <Button onClick={() => setIsCreateOpen(true)}>
                <Plus className="h-4 w-4" /> New Requisition
              </Button>
            </Can>
          </div>
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <Select
            className="max-w-[220px]"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {(
              [
                'DRAFT',
                'SUBMITTED',
                'APPROVED',
                'PARTIALLY_PURCHASED',
                'FULLY_PURCHASED',
                'PARTIALLY_FULFILLED',
                'FULFILLED',
                'REJECTED',
                'CLOSED',
                'CANCELLED',
              ] as const
            ).map((s) => (
              <option key={s} value={s}>
                {s.replace(/_/g, ' ')}
              </option>
            ))}
          </Select>
          {isApprover && (
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input
                type="checkbox"
                checked={mineOnly}
                onChange={(e) => {
                  setMineOnly(e.target.checked);
                  setPage(1);
                }}
              />
              My requisitions only
            </label>
          )}
          {selected.length > 0 && (
            <p className="text-xs text-slate-500">
              {selected.length} selected (all from {selected[0].warehouse.name}) ·{' '}
              <button type="button" className="text-brand-600 hover:underline" onClick={() => setSelected([])}>
                clear
              </button>
            </p>
          )}
        </div>

        {isLoading ? (
          <TableSkeleton cols={7} />
        ) : isError ? (
          <ErrorState message={getErrorMessage(error)} onRetry={refetch} />
        ) : !data || data.data.length === 0 ? (
          <EmptyState icon={ClipboardList} title="No requisitions yet" description="Submit a requisition to request products you need." />
        ) : (
          <>
            <DataTable columns={columns} data={data.data} rowKey={(r) => r.id} onRowClick={(r) => navigate(`/requisitions/${r.id}`)} />
            <Pagination meta={data.meta} onPageChange={setPage} />
          </>
        )}
      </Card>

      {isCreateOpen && (
        <CreateRequisitionModal
          warehouses={warehouses?.data ?? []}
          products={products?.data ?? []}
          isSubmitting={createMutation.isPending}
          onClose={() => setIsCreateOpen(false)}
          onSubmit={(values) => createMutation.mutate(values)}
        />
      )}

      {isConvertOpen && selected.length > 0 && (
        <ConvertToPurchaseModal
          warehouseId={selected[0].warehouseId}
          requisitions={selected}
          onClose={() => {
            setIsConvertOpen(false);
            setSelected([]);
          }}
        />
      )}
    </div>
  );
}

function CreateRequisitionModal({
  warehouses,
  products,
  isSubmitting,
  onClose,
  onSubmit,
}: {
  warehouses: { id: string; name: string }[];
  products: Product[];
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (values: FormValues) => void;
}) {
  const {
    register,
    handleSubmit,
    control,
    watch,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: formResolver(schema),
    defaultValues: { items: [{ productId: '', quantity: 1, notes: '' }] },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const items = watch('items');

  // Mirrors CreatePurchaseModal (PurchasesPage.tsx): a requisition can only usefully turn into a
  // purchase for a product already assigned to this warehouse, or never assigned anywhere yet -
  // otherwise converting it later hits "not assigned to this warehouse" at PO-creation time.
  const assignments = useProductAssignments();
  const warehouseId = watch('warehouseId');
  const productOptions = filterProductsForWarehouse(products, warehouseId, assignments, true);

  useEffect(() => {
    items?.forEach((item, index) => {
      if (item.productId && warehouseId && !productOptions.some((p) => p.id === item.productId)) {
        setValue(`items.${index}.productId`, '');
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warehouseId]);

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="New requisition"
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button form="requisition-form" type="submit" isLoading={isSubmitting}>
            Submit for approval
          </Button>
        </>
      }
    >
      <form id="requisition-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <Select label="Warehouse" error={errors.warehouseId?.message} {...register('warehouseId')}>
          <option value="">Select warehouse</option>
          {warehouses.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </Select>
        <Input label="Reason (optional)" placeholder="e.g. Running low ahead of the weekend" {...register('reason')} />

        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-medium text-slate-700">Items</p>
            <Button type="button" size="sm" variant="outline" onClick={() => append({ productId: '', quantity: 1, notes: '' })}>
              <Plus className="h-3.5 w-3.5" /> Add item
            </Button>
          </div>
          {errors.items?.message && <p className="mb-2 text-xs text-red-600">{errors.items.message}</p>}
          {warehouseId && productOptions.length === 0 && <p className="mb-2 text-xs text-amber-600">No products are assigned to this warehouse yet.</p>}
          <div className="space-y-2">
            {fields.map((field, index) => (
              <div key={field.id} className="flex items-end gap-2 rounded-lg border border-slate-200 p-2">
                <Select className="flex-[2]" label={index === 0 ? 'Product' : undefined} {...register(`items.${index}.productId` as const)}>
                  <option value="">Select product</option>
                  {productOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
                <Input
                  className="flex-1"
                  label={index === 0 ? 'Quantity' : undefined}
                  type="number"
                  step="0.01"
                  {...register(`items.${index}.quantity` as const)}
                />
                <Button type="button" variant="ghost" size="sm" onClick={() => remove(index)} disabled={fields.length === 1}>
                  <Trash2 className="h-4 w-4 text-red-500" />
                </Button>
              </div>
            ))}
          </div>
        </div>

        <Textarea label="Notes (optional)" rows={2} {...register('notes')} />
      </form>
    </Modal>
  );
}
