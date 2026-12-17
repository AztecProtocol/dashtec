import type { ProviderRewards } from '@/types/api/providerInsights';
import { formatBalance } from '@/utils/formatters';
import { InfoTip } from './InfoTip';

/** Reward totals of the provider's sequencers on the selected rollup only (earlier rollups are not included). Token amounts only: no rates, no yield. */
export function RewardsCard({ rewards }: { rewards: ProviderRewards }) {
  const aztec = (v: string) => formatBalance(v, 18, 'AZTEC', true);
  const items = [
    { label: 'Rewards earned', value: aztec(rewards.earned), hint: 'Claimed + unclaimed rewards of every coinbase these sequencers proposed with on this rollup, since it went live. Rewards from earlier rollups are not included. A coinbase that other sequencers also use counts in full. AZTEC.' },
    { label: 'Claimed', value: aztec(rewards.claimed), hint: 'Rewards the rollup paid out to those coinbases. A coinbase that is also a prover address includes its prover rewards. AZTEC.' },
    { label: 'Unclaimed now', value: aztec(rewards.unclaimed), hint: 'Rewards that wait for a claim on the rollup, read from the chain within the last few minutes. AZTEC.' },
    { label: 'Commission', value: aztec(rewards.commission), hint: 'Rewards paid to a split contract × the split rate, plus rewards paid to any other coinbase × the commission in force at each proposal. AZTEC.' },
  ];
  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
      <div className="flex items-baseline justify-between mb-3">
        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Rewards <span className="font-normal text-slate-500 dark:text-slate-400">· {rewards.rollupLabel ? `${rewards.rollupLabel} rollup only` : 'this rollup only'}</span>
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {rewards.coinbases} {rewards.coinbases === 1 ? 'coinbase' : 'coinbases'}
        </span>
      </div>
      <dl className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {items.map((i) => (
          <div key={i.label}>
            <dt className="flex items-center gap-1 text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">{i.label}<InfoTip text={i.hint} /></dt>
            <dd className="text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">{i.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
