'use client';

import { useEffect, useState } from 'react';
import type { PerformanceWindow, SlashEvent } from '@/types/api/providerInsights';
import { WINDOW_LABEL } from '@/utils/providerInsights';
import { formatBalance } from '@/utils/formatters';
import { getTxUrl } from '@/utils/blockExplorer';

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const PAGE_SIZE = 10;

/** Slashing events of the selected window (newest first), 10 per page. */
export function SlashEventsCard({ events, window }: { events: SlashEvent[]; window: PerformanceWindow }) {
  const [page, setPage] = useState(0);
  // A new window (or provider) gives a new list: start again at the first page.
  useEffect(() => setPage(0), [events]);

  const hasRollup = events.some((e) => e.rollup);
  const pages = Math.max(1, Math.ceil(events.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const rows = events.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);

  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
      <div className="flex items-baseline justify-between mb-3">
        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Slashing events <span className="font-normal text-slate-500 dark:text-slate-400">· last {WINDOW_LABEL[window]}</span>
        </div>
        {events.length > 0 && <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{events.length} total</span>}
      </div>
      {events.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">No slashing events in the last {WINDOW_LABEL[window]}.</p>
      ) : (
        <>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="text-left py-1">Date</th>
                {hasRollup && <th className="text-left py-1">Rollup</th>}
                <th className="text-left py-1">Sequencer</th>
                <th className="text-right py-1">Amount</th>
                <th className="text-right py-1">Tx</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={`${e.txHash}-${e.attester}`} className="border-t border-slate-100 dark:border-slate-700/50">
                  <td className="py-1.5 tabular-nums">{e.date}</td>
                  {hasRollup && <td className="py-1.5 text-xs text-slate-500 dark:text-slate-400">{e.rollup ?? '—'}</td>}
                  <td className="py-1.5 font-mono text-xs">{short(e.attester)}</td>
                  <td className="py-1.5 text-right tabular-nums text-red-600 dark:text-red-400">{formatBalance(e.amount, 18, 'AZTEC', true)}</td>
                  <td className="py-1.5 text-right font-mono text-xs">
                    <a href={getTxUrl(e.txHash)} target="_blank" rel="noopener noreferrer" className="text-brand-violet hover:underline">{short(e.txHash)} ↗</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {pages > 1 && (
            <div className="flex items-center justify-end gap-2 mt-3 text-xs">
              <button
                type="button"
                onClick={() => setPage(current - 1)}
                disabled={current === 0}
                className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-600 disabled:opacity-40"
              >
                ← Newer
              </button>
              <span className="tabular-nums text-slate-500 dark:text-slate-400">Page {current + 1} of {pages}</span>
              <button
                type="button"
                onClick={() => setPage(current + 1)}
                disabled={current >= pages - 1}
                className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-600 disabled:opacity-40"
              >
                Older →
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
