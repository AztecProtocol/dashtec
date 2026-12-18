import type { TakeRateChange } from '@/types/api/providerInsights';
import { InfoTip } from './InfoTip';
import { getTxUrl } from '@/utils/blockExplorer';

const pct = (bps: number) => `${(bps / 100).toFixed(2)}%`;

export function CommissionHistoryCard({ history, current }: { history: TakeRateChange[]; current: number }) {
  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
      <div className="flex items-center gap-1 text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
        Commission history
        <InfoTip text="Changes of the on-chain take rate in the StakingRegistry. Existing delegations keep the rate of their split contract." />
      </div>
      {history.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">No change since registration. Current rate {pct(current)}.</p>
      ) : (
        <ul className="space-y-1.5 text-sm">
          {history.map((h, i) => (
            <li key={`${h.txHash}-${i}`} className="flex items-center justify-between gap-3 tabular-nums">
              <span className="text-slate-500 dark:text-slate-400">{h.date}</span>
              <span className="ml-auto font-medium text-slate-900 dark:text-slate-100">{pct(h.fromBps)} → {pct(h.toBps)}</span>
              <a href={getTxUrl(h.txHash)} target="_blank" rel="noopener noreferrer" className="font-mono text-xs text-brand-violet hover:underline">tx ↗</a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
