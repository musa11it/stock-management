import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Search } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { PeriodTabs, PERIOD_LABELS } from '@/components/common/PeriodTabs';
import { ActivityList } from '@/components/common/ActivityList';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { PageSpinner } from '@/components/ui/Spinner';
import { ErrorState } from '@/components/ui/ErrorState';
import { useOverview } from '@/hooks/useOverview';
import { getErrorMessage } from '@/lib/apiClient';
import { money, qty } from '@/lib/format';
import { downloadCsv } from '@/lib/csv';
import { cn } from '@/lib/cn';
import type { Overview, ProductSummary, VendorSummary } from '@/services/analytics.service';

const TABS = [
  { key: 'products', label: 'Products' },
  { key: 'vendors', label: 'Vendors' },
  { key: 'money', label: 'Profit & money' },
  { key: 'activity', label: 'Activity' },
] as const;
type Tab = (typeof TABS)[number]['key'];

const productColumns: Column<ProductSummary>[] = [
  {
    header: 'Product',
    accessor: (p) => (
      <div>
        <p className="font-medium text-slate-900">{p.name}</p>
        <p className="text-xs text-slate-400">{[p.category, ...p.vendors].join(' · ')}</p>
      </div>
    ),
  },
  { header: 'Bought', accessor: (p) => qty(p.purchased, p.unit) },
  { header: 'Produced', accessor: (p) => qty(p.produced, p.unit) },
  { header: 'Sold', accessor: (p) => qty(p.sold, p.unit) },
  { header: 'Used / lost', accessor: (p) => qty(p.used + p.wasted, p.unit) },
  { header: 'In stock', accessor: (p) => <span className={p.lowStock ? 'font-semibold text-red-600' : ''}>{qty(p.onHand, p.unit)}</span> },
  { header: 'Sales', accessor: (p) => money(p.revenue) },
  { header: 'Profit', accessor: (p) => <span className={p.profit < 0 ? 'text-red-600' : ''}>{money(p.profit)}</span> },
];

const vendorColumns: Column<VendorSummary>[] = [
  { header: 'Vendor', accessor: (v) => <span className="font-medium text-slate-900">{v.name}</span> },
  { header: 'Orders', accessor: (v) => v.orders },
  { header: 'Products', accessor: (v) => v.productCount },
  { header: 'Received', accessor: (v) => money(v.received) },
  { header: 'Paid', accessor: (v) => money(v.paid) },
  { header: 'You owe', accessor: (v) => <span className={v.owed > 0 ? 'font-semibold text-amber-600' : ''}>{money(v.owed)}</span> },
  { header: 'Their goods sold', accessor: (v) => money(v.soldRevenue) },
];

const moneySections = (m: Overview['money']): { title: string; rows: [string, number, boolean?][] }[] => [
  {
    title: 'Profit',
    rows: [
      ['Sales', m.revenue],
      ['Cost of goods sold', -m.cogs],
      ['Gross profit', m.grossProfit, true],
      ['Expenses', -m.expenses],
      ['Damage & loss', -m.wastage],
      ['Used in the business', -m.used],
      ['Stock count corrections', m.adjustments],
      ['Net profit', m.netProfit, true],
    ],
  },
  {
    title: 'Cash',
    rows: [
      ['Received from customers', m.cashIn],
      ['Paid to vendors', -m.paidVendors],
      ['Expenses paid', -m.expenses],
      ['Cash left over', m.cashIn - m.cashOut, true],
    ],
  },
  {
    title: 'Right now',
    rows: [
      ['Stock on hand (at cost)', m.stockValue],
      ['Customers owe you', m.customersOwe],
      ['You owe vendors', m.weOwe],
    ],
  },
];

export default function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.find((t) => t.key === params.get('tab'))?.key ?? 'products';
  const [search, setSearch] = useState('');
  const { period, setPeriod, data, isLoading, isError, error, refetch } = useOverview('MONTH');

  if (isLoading) return <PageSpinner />;
  if (isError || !data) return <ErrorState message={getErrorMessage(error)} onRetry={refetch} />;

  const term = search.trim().toLowerCase();
  const products = data.products.filter((p) => !term || [p.name, p.category, ...p.vendors].join(' ').toLowerCase().includes(term));
  const file = (name: string) => `${name}-${PERIOD_LABELS[period].toLowerCase().replace(' ', '-')}.csv`;

  const exportTab = () => {
    if (tab === 'products') {
      downloadCsv(
        file('products'),
        ['Product', 'Category', 'Vendors', 'Unit', 'Bought', 'Bought value', 'Produced', 'Sold', 'Used', 'Damaged', 'Returned', 'In stock', 'Stock value', 'Sales', 'Cost', 'Profit'],
        products.map((p) => [p.name, p.category, p.vendors.join('; '), p.unit, p.purchased, p.purchasedValue, p.produced, p.sold, p.used, p.wasted, p.returned, p.onHand, p.stockValue, p.revenue, p.cost, p.profit]),
      );
    } else if (tab === 'vendors') {
      downloadCsv(
        file('vendors'),
        ['Vendor', 'Orders', 'Products', 'Received', 'Paid', 'Owed', 'Their goods sold'],
        data.vendors.map((v) => [v.name, v.orders, v.productCount, v.received, v.paid, v.owed, v.soldRevenue]),
      );
    } else if (tab === 'money') {
      downloadCsv(file('money'), ['Item', 'Amount'], moneySections(data.money).flatMap((s) => s.rows.map(([name, value]) => [name, value])));
    } else {
      downloadCsv(
        file('activity'),
        ['Date', 'Movement', 'Product', 'Quantity', 'Unit', 'Location', 'By'],
        data.activity.map((a) => [new Date(a.at).toLocaleString(), a.type, a.product, a.quantity, a.unit, a.location, a.by]),
      );
    }
  };

  return (
    <div>
      <PageHeader
        title="Reports"
        description="What you bought, sold, used and earned."
        action={
          <Button variant="outline" onClick={exportTab}>
            <Download className="h-4 w-4" /> Export to Excel
          </Button>
        }
      />
      <PeriodTabs value={period} onChange={setPeriod} />

      <div className="no-scrollbar mb-4 flex gap-4 overflow-x-auto border-b border-slate-200">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setParams({ tab: t.key }, { replace: true })}
            className={cn('min-h-11 whitespace-nowrap border-b-2 px-1 text-sm font-medium', tab === t.key ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500')}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'products' && (
        <Card>
          <div className="relative border-b border-slate-100 p-3 sm:w-80">
            <Search className="pointer-events-none absolute left-6 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input placeholder="Product, category or vendor" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <DataTable columns={productColumns} data={products} rowKey={(p) => p.productId} />
          {products.length === 0 && <p className="p-6 text-center text-sm text-slate-400">No product matches.</p>}
        </Card>
      )}

      {tab === 'vendors' && (
        <Card>
          <DataTable columns={vendorColumns} data={data.vendors} rowKey={(v) => v.supplierId} />
          {data.vendors.length === 0 && <p className="p-6 text-center text-sm text-slate-400">No purchases yet.</p>}
        </Card>
      )}

      {tab === 'money' && (
        <div className="grid items-start gap-4 lg:grid-cols-3">
          {moneySections(data.money).map((section) => (
            <Card key={section.title}>
              <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">{section.title}</h2>
              <dl className="divide-y divide-slate-100 text-sm">
                {section.rows.map(([name, value, strong]) => (
                  <div key={name} className={cn('flex justify-between gap-3 px-4 py-2.5', strong && 'bg-slate-50 font-semibold')}>
                    <dt className="text-slate-600">{name}</dt>
                    <dd className={cn('tabular-nums', value < 0 && strong ? 'text-red-600' : 'text-slate-900')}>{money(value)}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          ))}
        </div>
      )}

      {tab === 'activity' && (
        <Card>
          <ActivityList items={data.activity} />
          {data.activity.length === 40 && (
            <p className="border-t border-slate-100 p-3 text-center text-xs text-slate-400">Showing the latest 40. The full history is under Stock Movements.</p>
          )}
        </Card>
      )}
    </div>
  );
}
