/**
 * Provider-level insight types (provider view). All fields are optional on the
 * existing API types, so older responses stay valid.
 * Token and ETH amounts are base-unit strings (18 decimals). Rates are percent 0–100.
 */

export type PerformanceWindow = '7d' | '30d' | '90d';

export interface WindowPerformance {
  attestationsSuccessful: number;
  attestationsMissed: number;
  /** null when there were no attestation duties in the window */
  attestationRate: number | null;
  /** proposer slots assigned in the window */
  proposerDuties: number;
  checkpointsMined: number;
  checkpointsMissed: number;
  blocksMissed: number;
  /** checkpointsMissed + blocksMissed */
  missedProposals: number;
  /** null when there were no proposer duties in the window */
  proposalRate: number | null;
  slashes: number;
  slashedAmount: string;
}

export type ProviderFlag = 'new' | 'stake-over-10' | 'closed-to-delegation';

export interface DataGap {
  /** YYYY-MM-DD, inclusive */
  from: string;
  to: string;
}

export interface WindowCoverage {
  from: string;
  to: string;
  complete: boolean;
  gaps: DataGap[];
}

export interface TrendPoint {
  date: string;
  attestationRate: number | null;
  proposalRate: number | null;
  networkAttestationRate: number | null;
  networkProposalRate: number | null;
}

export interface ProviderLifecycle {
  active: number;
  queued: number;
  exiting: number;
  exited: number;
  zombie: number;
  joinedInWindow: number;
  leftInWindow: number;
}

export interface SlashEvent {
  date: string;
  /** rollup version label (V5, V6, …) the slash happened on */
  rollup?: string;
  attester: string;
  amount: string;
  txHash: string;
}

export interface TakeRateChange {
  date: string;
  fromBps: number;
  toBps: number;
  txHash: string;
}

/** Duties of all sequencers of one provider in one epoch. */
export interface EpochDuties {
  epoch: number;
  /** attestation + proposal duties done */
  done: number;
  /** attestation + proposal duties assigned */
  total: number;
}

export interface DutyMark {
  kind: 'attestation' | 'proposal';
  ok: boolean;
  /**
   * Proposal that was valid but did not land on L1 for a reason the node does not blame on the
   * proposer (attesters short of quorum, equivocation, no data). Not counted as missed.
   */
  neutral?: boolean;
}

export interface NetworkWindowSummary {
  window: PerformanceWindow;
  performance: WindowPerformance;
  coverage: WindowCoverage;
  activeSequencers: number;
}

/** Reward totals of a provider's sequencers on one rollup, in AZTEC wei. No rates, no yield. */
export interface ProviderRewards {
  /** label of the rollup the totals are for (V6, ...) */
  rollupLabel?: string;
  /** coinbases the sequencers proposed with on the rollup */
  coinbases: number;
  /** claimed + unclaimed */
  earned: string;
  /** fee asset the rollup sent to those coinbases */
  claimed: string;
  /** live from the rollup */
  unclaimed: string;
  /** per coinbase: a split's fixed rate, or the provider's rate in force at each proposal */
  commission: string;
}

/** Reward totals of one rollup inside ProviderAllRollupRewards, in AZTEC wei. */
export interface RollupRewardTotals {
  rollupAddress: string;
  rollupLabel: string;
  earned: string;
  claimed: string;
  unclaimed: string;
  commission: string;
}

/**
 * Reward totals of a provider's keys on every rollup since the first one, in AZTEC wei.
 * complete is false while the reward history of a rollup is not up to date; the totals are left out then,
 * and also when no proposal of the keys could be read.
 */
export interface ProviderAllRollupRewards {
  complete: boolean;
  coinbases?: number;
  /** proposals whose coinbase could not be read: their rewards are not in the totals */
  unreadProposals?: number;
  earned?: string;
  claimed?: string;
  unclaimed?: string;
  commission?: string;
  /** rollups where the keys proposed, oldest first */
  byRollup?: RollupRewardTotals[];
}

/** L1 gas the provider's sequencers paid for proposal transactions in the window, in ETH wei. */
export interface ProviderL1Gas {
  gasWei: string;
  proposals: number;
  perProposalWei: string | null;
  perActiveSequencerWei: string | null;
}
