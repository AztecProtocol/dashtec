import type { PerformanceWindow, ProviderL1Gas } from '@/types/api/providerInsights';
import { formatEth, WINDOW_LABEL } from '@/utils/providerInsights';
import { InfoTip } from './InfoTip';

/** ETH the provider's sequencers paid for proposal transactions on L1 in the window. No conversion to any currency. */
export function L1GasCard({ gas, window }: { gas: ProviderL1Gas; window: PerformanceWindow }) {
  const rows = [
    { label: 'L1 gas spent', value: formatEth(gas.gasWei), hint: `ETH paid for successful proposal transactions on L1, last ${WINDOW_LABEL[window]}. Some of these transactions also include a slashing vote or a governance signal.` },
    { label: 'Per proposal', value: formatEth(gas.perProposalWei, 5), hint: `Average ETH per proposal transaction (${gas.proposals.toLocaleString()} with a known cost).` },
    { label: 'Per sequencer', value: formatEth(gas.perActiveSequencerWei, 5), hint: 'L1 gas spent by the sequencers validating now ÷ their number.' },
  ];
  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
        L1 gas <span className="font-normal text-slate-500 dark:text-slate-400">· last {WINDOW_LABEL[window]}</span>
      </div>
      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {rows.map((r) => (
          <div key={r.label}>
            <dt className="flex items-center gap-1 text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">{r.label}<InfoTip text={r.hint} /></dt>
            <dd className="text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">{r.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
