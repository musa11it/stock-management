import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { money, compact } from '@/lib/format';
import type { TrendPoint } from '@/services/analytics.service';

// Fixed series order and colors (checked for colour-blind separation).
const SERIES = [
  { key: 'sales', name: 'Sales', color: '#257de0' },
  { key: 'purchases', name: 'Purchases', color: '#f47230' },
  { key: 'expenses', name: 'Expenses', color: '#00b894' },
] as const;

/** "2026-12-20" -> "20 Dec", "2026-12" -> "Dec 26" */
function tick(date: string) {
  const d = new Date(date.length === 7 ? `${date}-01T00:00:00` : `${date}T00:00:00`);
  return d.toLocaleDateString('en-GB', date.length === 7 ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' });
}

export function TrendChart({ data, title }: { data: TrendPoint[]; title: string }) {
  const [asTable, setAsTable] = useState(false);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle>{title}</CardTitle>
          <button className="text-sm font-medium text-brand-600" onClick={() => setAsTable((v) => !v)}>
            {asTable ? 'Show chart' : 'Show figures'}
          </button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
          {SERIES.map((s) => (
            <span key={s.key} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
              {s.name}
            </span>
          ))}
        </div>
        {asTable ? (
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-right text-xs tabular-nums">
              <thead className="sticky top-0 bg-white text-slate-500">
                <tr>
                  <th className="py-1.5 text-left font-medium">Date</th>
                  {SERIES.map((s) => (
                    <th key={s.key} className="py-1.5 pl-2 font-medium">
                      {s.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...data].reverse().map((point) => (
                  <tr key={point.date}>
                    <td className="py-1.5 text-left">{tick(point.date)}</td>
                    {SERIES.map((s) => (
                      <td key={s.key} className="py-1.5 pl-2">
                        {compact(point[s.key])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="h-56 sm:h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 4, right: 0, left: -12, bottom: 0 }} barGap={2}>
                <CartesianGrid vertical={false} stroke="#eef2f6" />
                <XAxis dataKey="date" tickFormatter={tick} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} minTickGap={16} />
                <YAxis tickFormatter={compact} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} width={56} />
                <Tooltip formatter={(value) => money(Number(value))} labelFormatter={(d) => tick(String(d))} cursor={{ fill: '#f1f5f9' }} />
                {SERIES.map((s) => (
                  <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={18} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
