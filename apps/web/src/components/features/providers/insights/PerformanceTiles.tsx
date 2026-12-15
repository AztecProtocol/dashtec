import type { WindowPerformance, PerformanceWindow } from '@/types/api/providerInsights';
import { formatPct, rateTone, RATE_TONE_CLASS, RATE_COLOUR_HINT, WINDOW_LABEL } from '@/utils/providerInsights';
import { formatBalance } from '@/utils/formatters';
import { InfoTip } from './InfoTip';

export function PerformanceTiles({ perf, network, window, activeSequencers }: {
  perf: WindowPerformance;
  network: WindowPerformance | undefined;
  window: PerformanceWindow;
  activeSequencers: number;
}) {
  const tiles = [
    {
      label: 'Attestation rate',
      value: formatPct(perf.attestationRate),
      tone: RATE_TONE_CLASS[rateTone(perf.attestationRate, network?.attestationRate)],
      sub: `${perf.attestationsSuccessful.toLocaleString()} done • ${perf.attestationsMissed.toLocaleString()} missed`,
      net: `Network ${formatPct(network?.attestationRate)}`,
      hint: `Share of attestation duties done by all sequencers of this provider, last ${WINDOW_LABEL[window]}. ${RATE_COLOUR_HINT}`,
    },
    {
      label: 'Proposal rate',
      value: formatPct(perf.proposalRate),
      tone: RATE_TONE_CLASS[rateTone(perf.proposalRate, network?.proposalRate)],
      sub: `${perf.checkpointsMined} of ${perf.proposerDuties} proposer slots`,
      net: `Network ${formatPct(network?.proposalRate)}`,
      hint: `Share of proposer slots where a checkpoint landed on L1, last ${WINDOW_LABEL[window]}. ${RATE_COLOUR_HINT}`,
    },
    {
      label: 'Missed proposals',
      value: String(perf.missedProposals),
      tone: perf.missedProposals > 0 ? 'text-slate-900 dark:text-slate-100' : 'text-slate-400',
      sub: `${perf.checkpointsMissed} checkpoint missed • ${perf.blocksMissed} block missed`,
      net: `All sequencers of this provider · ${activeSequencers} active now`,
      hint: 'Checkpoint missed: blocks were proposed but the checkpoint did not land. Block missed: no block proposal was sent.',
    },
    {
      label: 'Slashes',
      value: String(perf.slashes),
      tone: perf.slashes > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-400',
      sub: perf.slashes > 0 ? `${formatBalance(perf.slashedAmount, 18, 'AZTEC', true)} slashed` : 'None in this window',
      net: `Network ${network?.slashes ?? '—'}`,
      hint: `Slashing events on this provider's sequencers, last ${WINDOW_LABEL[window]}.`,
    },
  ];
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {tiles.map((t) => (
        <div key={t.label} className="bg-white/60 dark:bg-slate-700/40 border border-slate-200/70 dark:border-slate-600/40 rounded-lg p-3">
          <div className="flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-0.5">
            {t.label}
            <InfoTip text={t.hint} />
          </div>
          <div className={`text-2xl font-bold tabular-nums ${t.tone}`}>{t.value}</div>
          <div className="text-xs text-slate-600 dark:text-slate-400">{t.sub}</div>
          <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">{t.net}</div>
        </div>
      ))}
    </div>
  );
}
