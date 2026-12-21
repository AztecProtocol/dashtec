import type { ProviderL1Gas, ProviderRewards } from '@/types/api/providerInsights';

/** A provider's commission history: the rate now and every on-chain change (any order). Rates in basis points. */
export interface RateHistory {
  currentBps: number;
  changes: Array<{ block: bigint; logIndex: number; fromBps: number; toBps: number }>;
}

/** A position on L1: block, then log index inside the block. */
export interface ChainPosition {
  block: bigint;
  logIndex: number;
}

/**
 * The provider's rate in force at an L1 position: the last change at or before it; before the first
 * change, the rate that change replaced (the rate set at registration); with no change, the rate now.
 */
export function rateAtBlock(history: RateHistory, at: ChainPosition): number {
  const ordered = [...history.changes].sort((a, b) => (a.block === b.block ? a.logIndex - b.logIndex : a.block < b.block ? -1 : 1));
  if (ordered.length === 0) return history.currentBps;
  let rate = ordered[0].fromBps;
  for (const c of ordered) {
    if (c.block > at.block || (c.block === at.block && c.logIndex > at.logIndex)) break;
    rate = c.toBps;
  }
  return rate;
}

/**
 * Commission on one coinbase's earned rewards.
 * A split contract pays its creator its fixed split rate, so that rate applies to everything it earned.
 * Any other coinbase (a provider address) is charged the provider's rate in force at each proposal:
 * the chain gives rewards per coinbase, not per proposal, so each proposal weighs the same.
 */
export function commissionForCoinbase(
  earned: bigint,
  coinbase: { splitBps: number | null; proposals: ChainPosition[]; history: RateHistory },
): bigint {
  if (coinbase.splitBps !== null) return (earned * BigInt(coinbase.splitBps)) / 10_000n;
  if (coinbase.proposals.length === 0) return 0n;
  const rateSum = coinbase.proposals.reduce((t, p) => t + BigInt(rateAtBlock(coinbase.history, p)), 0n);
  return (earned * rateSum) / (BigInt(coinbase.proposals.length) * 10_000n);
}

/**
 * Rewards the rollup paid out per recipient, from Transfer logs (rollup → recipient). Transfers in a
 * transaction that finalizes a withdrawal or refunds a failed deposit return stake and are left out.
 */
export function claimsByRecipient(
  transfers: Array<{ to: string; value: bigint; transactionHash: string }>,
  stakeReturnTxs: Set<string>,
): Map<string, bigint> {
  const out = new Map<string, bigint>();
  for (const t of transfers) {
    if (stakeReturnTxs.has(t.transactionHash.toLowerCase())) continue;
    const to = t.to.toLowerCase();
    out.set(to, (out.get(to) ?? 0n) + t.value);
  }
  return out;
}

/** Totals over the provider's coinbases; earned = claimed + unclaimed. */
export function rewardTotals(coinbases: Array<{ claimed: bigint; unclaimed: bigint; commission: bigint }>): ProviderRewards {
  const claimed = coinbases.reduce((t, c) => t + c.claimed, 0n);
  const unclaimed = coinbases.reduce((t, c) => t + c.unclaimed, 0n);
  const commission = coinbases.reduce((t, c) => t + c.commission, 0n);
  return {
    coinbases: coinbases.length,
    earned: (claimed + unclaimed).toString(),
    claimed: claimed.toString(),
    unclaimed: unclaimed.toString(),
    commission: commission.toString(),
  };
}

/** Totals of the per-sequencer rows; per active sequencer uses the validating count now. */
export function l1GasTotals(rows: Array<{ address: string; proposals: number; feeWei: bigint }>, validating: string[]): ProviderL1Gas {
  const gas = rows.reduce((t, r) => t + r.feeWei, 0n);
  const proposals = rows.reduce((t, r) => t + r.proposals, 0);
  const now = new Set(validating);
  const gasNow = rows.reduce((t, r) => (now.has(r.address) ? t + r.feeWei : t), 0n);
  return {
    gasWei: gas.toString(),
    proposals,
    perProposalWei: proposals > 0 ? (gas / BigInt(proposals)).toString() : null,
    perActiveSequencerWei: now.size > 0 ? (gasNow / BigInt(now.size)).toString() : null,
  };
}

