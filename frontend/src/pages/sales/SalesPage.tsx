import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Plus, Receipt, Ban, Search, HandCoins } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { Can } from '@/components/common/Can';
import { PaymentModal } from '@/components/common/PaymentModal';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Badge } from '@/components/ui/Badge';
import { Pagination } from '@/components/ui/Pagination';
import { ReceiptModal } from '@/components/receipt/Receipt';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { saleCrud, createSale, cancelSale, addSalePayment } from '@/services/sale.service';
import { getErrorMessage } from '@/lib/apiClient';
import { money, dateTime } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { Sale } from '@/types';
import { NewSaleModal } from './NewSaleModal';

const FILTERS = [
  { key: 'all', label: 'All', params: {} },
  { key: 'owing', label: 'Not fully paid', params: { owing: true } },
  { key: 'cancelled', label: 'Cancelled', params: { status: 'CANCELLED' } },
] as const;

const balanceOf = (s: Sale) => (s.status === 'CANCELLED' ? 0 : Number(s.total) - Number(s.amountPaid));

export default function SalesPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('all');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 400);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selected, setSelected] = useState<Sale | null>(null);
  const [paying, setPaying] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['sales', page, filter, debouncedSearch],
    queryFn: () => saleCrud.list({ page, limit: 15, search: debouncedSearch || undefined, ...FILTERS.find((f) => f.key === filter)!.params }),
    refetchInterval: 30_000,
  });

  const refreshAll = () => {
    for (const key of ['sales', 'products', 'inventory', 'stock-movements', 'overview']) {
      queryClient.invalidateQueries({ queryKey: [key] });
    }
  };
  const onError = (err: unknown) => toast.error(getErrorMessage(err));

  const createMutation = useMutation({
    mutationFn: createSale,
    onSuccess: (sale) => {
      toast.success('Sale recorded');
      refreshAll();
      setIsCreateOpen(false);
      setSelected(sale);
    },
    onError,
  });
  const payMutation = useMutation({
    mutationFn: (input: Parameters<typeof addSalePayment>[1]) => addSalePayment(selected!.id, input),
    onSuccess: (sale) => {
      toast.success('Payment recorded');
      refreshAll();
      setPaying(false);
      setSelected(sale);
    },
    onError,
  });
  const cancelMutation = useMutation({
    mutationFn: () => cancelSale(selected!.id),
    onSuccess: (sale) => {
      toast.success('Sale cancelled and stock returned');
      refreshAll();
      setConfirmCancel(false);
      setSelected(sale);
    },
    onError: (err) => {
      setConfirmCancel(false);
      onError(err);
    },
  });

  const columns: Column<Sale>[] = [
    {
      header: 'Sale',
      accessor: (s) => (
        <div>
          <p className="font-medium text-slate-900">{s.customerName || 'Walk-in customer'}</p>
          <p className="text-xs text-slate-400">{s.saleNumber}</p>
        </div>
      ),
    },
    {
      header: 'Items',
      accessor: (s) => <span className="line-clamp-2 text-slate-600">{s.items.map((i) => i.product?.name ?? i.menuItem?.name).join(', ')}</span>,
    },
    { header: 'Total', accessor: (s) => <span className="font-semibold tabular-nums">{money(s.total)}</span> },
    { header: 'Date', accessor: (s) => dateTime(s.createdAt) },
    {
      header: 'Payment',
      accessor: (s) =>
        s.status === 'CANCELLED' ? (
          <Badge tone="red">Cancelled</Badge>
        ) : balanceOf(s) > 0 ? (
          <Badge tone="amber">Owes {money(balanceOf(s))}</Badge>
        ) : (
          <Badge tone="green">Paid</Badge>
        ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Sales"
        description="Sell in any unit, take payment now or later."
        action={
          <Can permission="sales.create">
            <Button onClick={() => setIsCreateOpen(true)}>
              <Plus className="h-4 w-4" /> New sale
            </Button>
          </Can>
        }
      />

      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <div className="relative sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder="Customer or sale number"
              className="pl-9"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="no-scrollbar flex gap-2 overflow-x-auto">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                onClick={() => {
                  setFilter(f.key);
                  setPage(1);
                }}
                className={cn(
                  'whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium',
                  filter === f.key ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600',
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <TableSkeleton cols={5} />
        ) : isError ? (
          <ErrorState message={getErrorMessage(error)} onRetry={refetch} />
        ) : !data || data.data.length === 0 ? (
          <EmptyState icon={Receipt} title="No sales here" description="Tap “New sale” to record one." />
        ) : (
          <>
            <DataTable columns={columns} data={data.data} rowKey={(s) => s.id} onRowClick={setSelected} />
            <Pagination meta={data.meta} onPageChange={setPage} />
          </>
        )}
      </Card>

      {isCreateOpen && (
        <NewSaleModal isSubmitting={createMutation.isPending} onClose={() => setIsCreateOpen(false)} onSubmit={(sale) => createMutation.mutate(sale)} />
      )}

      {selected && !paying && !confirmCancel && (
        <ReceiptModal
          sale={selected}
          onClose={() => setSelected(null)}
          actions={
            selected.status !== 'CANCELLED' && (
              <>
                {balanceOf(selected) > 0 && (
                  <Can permission="sales.create">
                    <Button onClick={() => setPaying(true)}>
                      <HandCoins className="h-4 w-4" /> Add payment
                    </Button>
                  </Can>
                )}
                <Can permission="sales.update">
                  <Button variant="outline" onClick={() => setConfirmCancel(true)}>
                    <Ban className="h-4 w-4" /> Cancel sale
                  </Button>
                </Can>
              </>
            )
          }
        />
      )}

      {selected && paying && (
        <PaymentModal
          title={`Payment from ${selected.customerName ?? 'customer'}`}
          balance={balanceOf(selected)}
          isSubmitting={payMutation.isPending}
          onClose={() => setPaying(false)}
          onSubmit={(payment) => payMutation.mutate(payment)}
        />
      )}

      <ConfirmDialog
        isOpen={confirmCancel}
        title="Cancel sale"
        message={`Cancel ${selected?.saleNumber}? The goods go back into stock.${
          Number(selected?.amountPaid ?? 0) > 0 ? ` Remember to refund ${money(selected!.amountPaid)} to the customer.` : ''
        }`}
        confirmLabel="Cancel sale"
        isLoading={cancelMutation.isPending}
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => cancelMutation.mutate()}
      />
    </div>
  );
}
