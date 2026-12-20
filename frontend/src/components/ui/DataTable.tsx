import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface Column<T> {
  header: string;
  accessor: (row: T) => ReactNode;
  className?: string;
  headerClassName?: string;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
}

/**
 * A table from md upwards, a stack of cards on phones - so no page needs sideways scrolling.
 * On a card the first column is the title and a column with an empty header holds the actions.
 */
export function DataTable<T>({ columns, data, rowKey, onRowClick }: DataTableProps<T>) {
  const [title, ...rest] = columns;
  const fields = rest.filter((c) => c.header);
  const actions = rest.filter((c) => !c.header);

  return (
    <>
      <ul className="divide-y divide-slate-100 md:hidden">
        {data.map((row) => (
          <li key={rowKey(row)} className={cn('px-4 py-3.5', onRowClick && 'cursor-pointer active:bg-slate-50')} onClick={() => onRowClick?.(row)}>
            <div className="min-w-0 text-[15px] font-semibold text-slate-900">{title.accessor(row)}</div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2">
              {fields.map((col, i) => (
                <div key={i} className="min-w-0">
                  <dt className="text-xs text-slate-400">{col.header}</dt>
                  <dd className="break-words text-sm text-slate-700">{col.accessor(row)}</dd>
                </div>
              ))}
            </dl>
            {actions.map((col, i) => (
              <div key={i} className="mt-2 flex justify-end empty:hidden [&_button]:min-h-10 [&_button]:min-w-10 [&_button]:justify-center">
                {col.accessor(row)}
              </div>
            ))}
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70">
              {columns.map((col, i) => (
                <th key={i} className={cn('px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500', col.headerClassName)}>
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.map((row) => (
              <tr
                key={rowKey(row)}
                className={cn('transition-colors hover:bg-slate-50', onRowClick && 'cursor-pointer')}
                onClick={() => onRowClick?.(row)}
              >
                {columns.map((col, i) => (
                  <td key={i} className={cn('px-4 py-3 text-slate-700', col.className)}>
                    {col.accessor(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
