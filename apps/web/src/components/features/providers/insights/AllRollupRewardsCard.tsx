import type { ProviderAllRollupRewards } from '@/types/api/providerInsights';
import { formatBalance } from '@/utils/formatters';
import { InfoTip } from './InfoTip';

/** Reward totals of the provider's keys on every rollup since the first one. Token amounts only: no rates, no yield. */
export function AllRollupRewardsCard({ rewards }: { rewards: ProviderAllRollupRewards }) {
  const aztec = (v: string | undefined) => formatBalance(v ?? '0', 18, 'AZTEC', true);
  const items = [
    { label: 'Rewards earned', value: aztec(rewards.earned), hint: 'Claimed + unclaimed rewards of every coinbase these sequencers proposed with, on every rollup since the first one. The proposer of each checkpoint is read from its rollup. A coinbase that other sequencers also use counts in full. AZTEC.' },
    { label: 'Claimed', value: aztec(rewards.claimed), hint: 'Rewards the rollups paid out to those coinbases. Stake withdrawals and failed-deposit refunds are not included. A coinbase that is also a prover address includes its prover rewards. AZTEC.' },
    { label: 'Unclaimed', value: aztec(rewards.unclaimed), hint: 'Rewards that wait for a claim on each rollup, read from the chain about 15 to 25 minutes ago, at the same block as the claimed rewards. AZTEC.' },
    { label: 'Commission', value: aztec(rewards.commission), hint: 'Rewards paid to a split contract × the split rate, plus rewards paid to any other coinbase × the commission in force at each proposal. AZTEC.' },
  ];
  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4 mt-4">
      <div className="flex items-baseline justify-between mb-3">
        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Rewards <span className="font-normal text-slate-500 dark:text-slate-400">· all rollups since the first one</span>
        </div>
        {rewards.coinbases !== undefined && (
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {rewards.coinbases} {rewards.coinbases === 1 ? 'coinbase' : 'coinbases'}
          </span>
        )}
      </div>
      {!rewards.complete ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Not available now: the reward history of the rollups is not up to date yet.</p>
      ) : (
        <>
          {rewards.earned !== undefined && (
            <dl className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {items.map((i) => (
                <div key={i.label}>
                  <dt className="flex items-center gap-1 text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">{i.label}<InfoTip text={i.hint} /></dt>
                  <dd className="text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">{i.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {(rewards.byRollup?.length ?? 0) > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm tabular-nums">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="text-left font-semibold py-1">Rollup</th>
                    <th className="text-right font-semibold py-1">Earned</th>
                    <th className="text-right font-semibold py-1">Claimed</th>
                    <th className="text-right font-semibold py-1">Unclaimed</th>
                    <th className="text-right font-semibold py-1">Commission</th>
                  </tr>
                </thead>
                <tbody>
                  {rewards.byRollup!.map((r) => (
                    <tr key={r.rollupAddress} className="border-t border-slate-100 dark:border-slate-700 text-slate-900 dark:text-slate-100">
                      <td className="py-1">{r.rollupLabel}</td>
                      <td className="py-1 text-right">{aztec(r.earned)}</td>
                      <td className="py-1 text-right">{aztec(r.claimed)}</td>
                      <td className="py-1 text-right">{aztec(r.unclaimed)}</td>
                      <td className="py-1 text-right">{aztec(r.commission)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!!rewards.unreadProposals && (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              The coinbase of {rewards.unreadProposals} {rewards.unreadProposals === 1 ? 'proposal' : 'proposals'} could not be read. Rewards of a coinbase that only these use are not included.
            </p>
          )}
        </>
      )}
    </div>
  );
}
