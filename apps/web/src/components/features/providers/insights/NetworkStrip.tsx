import type { NetworkWindowSummary } from '@/types/api/providerInsights';
import { formatPct, WINDOW_LABEL } from '@/utils/providerInsights';
import { InfoTip } from './InfoTip';

export function NetworkStrip({ network }: { network: NetworkWindowSummary | undefined }) {
  if (!network) return null;
  const p = network.performance;
  const tiles = [
    { label: 'Active sequencers', value: network.activeSequencers.toLocaleString(), hint: 'Sequencers in the validating set now, all operators.' },
    { label: 'Attestation rate', value: formatPct(p.attestationRate), hint: `Network-wide share of attestation duties done, last ${WINDOW_LABEL[network.window]}.` },
    { label: 'Proposal rate', value: formatPct(p.proposalRate), hint: `Network-wide share of proposer slots with a checkpoint on L1, last ${WINDOW_LABEL[network.window]}.` },
    { label: 'Slashes', value: String(p.slashes), hint: `Slashing events for all sequencers on every rollup, last ${WINDOW_LABEL[network.window]}.` },
  ];
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full lg:w-auto">
      {tiles.map((t) => (
        <div key={t.label} className="rounded-lg bg-white/70 dark:bg-slate-800/70 border border-white/40 dark:border-slate-700/60 px-3 py-2 min-w-[120px]">
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {t.label}
            <InfoTip text={t.hint} />
          </div>
          <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums">{t.value}</div>
        </div>
      ))}
    </div>
  );
}
