import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Banknote, HandCoins, Package, Plus, Receipt, ShoppingCart, TrendingUp, Wallet } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { PageSpinner } from '@/components/ui/Spinner';
import { ErrorState } from '@/components/ui/ErrorState';
import { Can } from '@/components/common/Can';
import { PeriodTabs, PERIOD_LABELS } from '@/components/common/PeriodTabs';
import { ActivityList } from '@/components/common/ActivityList';
import { useOverview } from '@/hooks/useOverview';
import { useAuth } from '@/hooks/useAuth';
import { getErrorMessage } from '@/lib/apiClient';
import { money, qty } from '@/lib/format';
import { cn } from '@/lib/cn';
import { TrendChart } from './TrendChart';

const actions = [
  { label: 'New sale', to: '/sales', icon: Receipt, permission: 'sales.create' },
  { label: 'Buy stock', to: '/purchases', icon: ShoppingCart, permission: 'purchases.create' },
  { label: 'Add product', to: '/products', icon: Plus, permission: 'products.create' },
  { label: 'Expense', to: '/expenses', icon: Wallet, permission: 'expenses.create' },
];

export default function DashboardPage() {
  const { user } = useAuth();
  const { period, setPeriod, data, isLoading, isError, error, refetch } = useOverview('TODAY');

  if (isLoading) return <PageSpinner />;
  if (isError || !data) return <ErrorState message={getErrorMessage(error)} onRetry={refetch} />;

  const { money: m, products, vendors, activity, trend } = data;
  const topSellers = products.filter((p) => p.revenue > 0).slice(0, 6);
  const low = products.filter((p) => p.lowStock);
  const best = topSellers[0]?.revenue ?? 0;

  const headline = [
    { label: 'Sales', value: m.revenue, note: `${m.salesCount} sale${m.salesCount === 1 ? '' : 's'}`, icon: Banknote, tone: 'text-brand-600' },
    {
      label: 'Net profit',
      value: m.netProfit,
      note: 'after cost, expenses and losses',
      icon: TrendingUp,
      tone: m.netProfit < 0 ? 'text-red-600' : 'text-emerald-600',
    },
    { label: 'Purchases received', value: m.purchased, note: m.produced > 0 ? `Produced ${money(m.produced)}` : 'from vendors', icon: ShoppingCart, tone: 'text-orange-600' },
    { label: 'Stock value', value: m.stockValue, note: 'on the shelves now', icon: Package, tone: 'text-slate-700' },
  ];

  const moneyRows = [
    { label: 'Money received', value: m.cashIn, hint: 'from customers' },
    { label: 'Money paid out', value: m.cashOut, hint: 'vendors and expenses' },
    { label: 'Customers owe you', value: m.customersOwe, hint: 'total outstanding', to: '/sales' },
    { label: 'You owe vendors', value: m.weOwe, hint: 'total outstanding', to: '/purchases' },
  ];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Hello, {user?.firstName}</h1>
        <p className="text-sm text-slate-500">Here is what happened in your business.</p>
      </div>

      <div className="grid grid-cols-4 gap-2 sm:flex">
        {actions.map((a) => (
          <Can key={a.to} permission={a.permission}>
            <Link
              to={a.to}
              className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 text-center text-xs font-medium text-slate-700 active:bg-slate-100 sm:min-h-11 sm:flex-row sm:gap-2 sm:px-4 sm:text-sm"
            >
              <a.icon className="h-5 w-5 text-brand-600" />
              {a.label}
            </Link>
          </Can>
        ))}
      </div>

      <div>
        <PeriodTabs value={period} onChange={setPeriod} />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {headline.map((card) => (
            <Card key={card.label}>
              <div className="p-3 sm:p-5">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-500 sm:text-sm">
                  <card.icon className={cn('h-4 w-4 shrink-0', card.tone)} />
                  {card.label}
                </div>
                <p className={cn('mt-1 break-words text-lg font-semibold sm:text-2xl', card.label === 'Net profit' ? card.tone : 'text-slate-900')}>{money(card.value)}</p>
                <p className="text-xs text-slate-400">{card.note}</p>
              </div>
            </Card>
          ))}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            <span className="flex items-center gap-2">
              <HandCoins className="h-4 w-4 text-slate-400" /> Money
            </span>
          </CardTitle>
        </CardHeader>
        <div className="grid grid-cols-2 gap-px bg-slate-100 lg:grid-cols-4">
          {moneyRows.map((row) => (
            <div key={row.label} className="bg-white p-3 sm:p-4">
              <p className="text-xs text-slate-500">{row.label}</p>
              <p className="break-words font-semibold text-slate-900">{money(row.value)}</p>
              {row.to ? (
                <Link to={row.to} className="text-xs text-brand-600">
                  {row.hint}
                </Link>
              ) : (
                <p className="text-xs text-slate-400">{row.hint}</p>
              )}
            </div>
          ))}
        </div>
      </Card>

      <TrendChart data={trend} title={period === 'TODAY' ? 'Last 7 days' : PERIOD_LABELS[period]} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <SectionTitle title="Best sellers" to="/reports" />
          </CardHeader>
          <CardContent className="space-y-3">
            {topSellers.length === 0 && <p className="text-center text-sm text-slate-400">No sales in this period yet.</p>}
            {topSellers.map((p) => (
              <div key={p.productId}>
                <div className="flex justify-between gap-3 text-sm">
                  <span className="truncate font-medium text-slate-800">{p.name}</span>
                  <span className="shrink-0 tabular-nums text-slate-700">{money(p.revenue)}</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-slate-100">
                  <div className="h-1.5 rounded-full bg-brand-600" style={{ width: `${(p.revenue / best) * 100}%` }} />
                </div>
                <p className="mt-0.5 text-xs text-slate-400">
                  {qty(p.sold, p.unit)} sold · profit {money(p.profit)}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <SectionTitle title="Vendors" to="/reports?tab=vendors" />
          </CardHeader>
          <ul className="divide-y divide-slate-100">
            {vendors.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-400">No purchases yet.</li>}
            {vendors.slice(0, 5).map((v) => (
              <li key={v.supplierId} className="px-4 py-3">
                <div className="flex justify-between gap-3 text-sm">
                  <span className="truncate font-medium text-slate-800">{v.name}</span>
                  <span className="shrink-0 tabular-nums text-slate-700">{money(v.received)}</span>
                </div>
                <p className="text-xs text-slate-400">
                  Their goods sold {money(v.soldRevenue)}
                  {v.owed > 0 && <span className="text-amber-600"> · you owe {money(v.owed)}</span>}
                </p>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader>
            <SectionTitle title={`Low stock (${low.length})`} to="/inventory" />
          </CardHeader>
          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {low.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-400">Everything is above its minimum.</li>}
            {low.map((p) => (
              <li key={p.productId} className="flex items-center gap-3 px-4 py-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
                <span className="min-w-0 flex-1 truncate text-sm text-slate-800">{p.name}</span>
                <span className="shrink-0 text-sm font-semibold tabular-nums text-red-600">{qty(p.onHand, p.unit)}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader>
            <SectionTitle title="Latest movements" to="/reports?tab=activity" />
          </CardHeader>
          <ActivityList items={activity.slice(0, 6)} />
        </Card>
      </div>
    </div>
  );
}

function SectionTitle({ title, to }: { title: string; to: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <CardTitle>{title}</CardTitle>
      <Link to={to} className="flex items-center gap-1 text-sm font-medium text-brand-600">
        View all <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}
