import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { qty, dateTime, label } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { Activity } from '@/services/analytics.service';

const NAMES: Partial<Record<Activity['type'], string>> = {
  PURCHASE: 'Bought',
  SALE: 'Sold',
  CONSUMPTION: 'Used',
  WASTAGE: 'Damaged / lost',
  PRODUCTION_CONSUME: 'Used in production',
  PRODUCTION_YIELD: 'Produced',
  RETURN_TO_SUPPLIER: 'Returned to vendor',
};

export function ActivityList({ items }: { items: Activity[] }) {
  if (items.length === 0) return <p className="px-4 py-6 text-center text-sm text-slate-400">No stock movement in this period.</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((a) => {
        const incoming = a.quantity > 0;
        const Icon = incoming ? ArrowDownLeft : ArrowUpRight;
        return (
          <li key={a.id} className="flex items-center gap-3 px-4 py-2.5">
            <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full', incoming ? 'bg-emerald-50 text-emerald-600' : 'bg-blue-50 text-blue-600')}>
              <Icon className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-800">{a.product}</p>
              <p className="truncate text-xs text-slate-400">
                {NAMES[a.type] ?? label(a.type)} · {a.by} · {dateTime(a.at)}
              </p>
            </div>
            <span className={cn('shrink-0 text-sm font-semibold tabular-nums', incoming ? 'text-emerald-600' : 'text-slate-700')}>
              {incoming ? '+' : ''}
              {qty(a.quantity, a.unit)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
