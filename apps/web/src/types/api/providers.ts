/**
 * Provider API types
 */

import { BaseApiResponse } from './base';
import type {
  PerformanceWindow,
  WindowPerformance,
  ProviderFlag,
  WindowCoverage,
  TrendPoint,
  ProviderLifecycle,
  SlashEvent,
  TakeRateChange,
  EpochDuties,
  DutyMark,
  NetworkWindowSummary,
  ProviderRewards,
  ProviderAllRollupRewards,
  ProviderL1Gas,
} from './providerInsights';

/**
 * Provider metadata
 */
export interface ProviderMetadata {
  name: string | null;
  description: string | null;
  website: string | null;
  logoUrl: string | null;
  email: string | null;
  discord: string | null;
}

/**
 * Provider list item - used in providers table/list view
 */
export interface ProviderListItem {
  id: string;
  identifier: string;
  name: string;
  admin: string;
  takeRate: number;
  rewardsRecipient: string;
  totalAttesters: number;
  activeAttesters: number;
  queuedAttesters: number;
  totalStaked: number;
  activeStaked: number;
  metadata: ProviderMetadata;
  window?: PerformanceWindow;
  performance?: WindowPerformance;
  flags?: ProviderFlag[];
  /** last epochs, oldest first; duties of all sequencers combined */
  recentEpochs?: EpochDuties[];
}

/**
 * Performance history entry for an epoch
 */
export interface PerformanceHistoryEntry {
  validator_address: string;
  epoch_number: string;
  attestations_successful: number;
  attestations_missed: number;
  checkpoints_proposed: number;
  checkpoints_mined: number;
  checkpoints_missed: number;
  blocks_missed: number;
}

/**
 * Individual attester under a provider
 */
export interface ProviderAttester {
  address: string;
  name: string | null;
  status: string;
  balance: string | null;
  xHandle: string | null;
  xImageUrl: string | null;
  discordUsername: string | null;
  discordAvatar: string | null;
  attestationsSuccessful: number;
  attestationsMissed: number;
  attestationRate: string;
  checkpointsProposed: number;
  checkpointsMined: number;
  checkpointsMissed: number;
  blocksMissed: number;
  blockSuccessRate: string;
  performanceHistory?: PerformanceHistoryEntry[];
  isInQueue: boolean;
  windowPerformance?: WindowPerformance;
  recentDuties?: DutyMark[];
  splitContract?: string | null;
  /** Exiting only: unix seconds from which the withdrawal can be finalized (live from the rollup and Governance). */
  exitableAt?: number;
  /** Active rollup only: ETH wei paid for this sequencer's proposals in the window. */
  l1GasWei?: string | null;
}

/**
 * Provider detail - includes full attester list
 */
export interface ProviderDetail {
  id: string;
  identifier: string;
  admin: string;
  takeRate: number;
  rewardsRecipient: string;
  createdAt: Date;
  blockNumber: string;
  txHash: string;
  totalAttesters: number;
  activeAttesters: number;
  totalStaked: string;
  attestationRate: string;
  attestationsSuccessful: number;
  attestationsMissed: number;
  blockSuccessRate: string;
  checkpointsSuccessful: number;
  checkpointsProposed: number;
  checkpointsMined: number;
  checkpointsMissed: number;
  blocksMissed: number;
  attesters: ProviderAttester[];
  metadata: ProviderMetadata;
  rollupBreakdown?: Array<{
    rollupAddress: string;
    remainingCount: number;
  }>;
  window?: PerformanceWindow;
  performance?: WindowPerformance;
  networkPerformance?: WindowPerformance;
  flags?: ProviderFlag[];
  coverage?: WindowCoverage;
  trend?: TrendPoint[];
  lifecycle?: ProviderLifecycle;
  slashEvents?: SlashEvent[];
  takeRateHistory?: TakeRateChange[];
  /** Selected rollup, since the first proposal. Null when there is nothing to show or the live read failed. */
  rewards?: ProviderRewards | null;
  /** reward totals on every rollup since the first one */
  allRollupRewards?: ProviderAllRollupRewards | null;
  /** Active rollup only, selected window. */
  l1Gas?: ProviderL1Gas | null;
}

/**
 * Network-wide aggregates for providers
 */
export interface ProviderAggregates {
  totalSequencers: number;
  activeSequencers: number;
  totalStaked: number;
  activeStaked: number;
}

/**
 * Response type for GET /api/providers
 */
export interface ProvidersApiResponse extends BaseApiResponse {
  data: ProviderListItem[];
  pagination?: {
    page: number;
    limit: number;
    totalCount: number;
    totalPages: number;
  };
  aggregates?: ProviderAggregates;
  network?: NetworkWindowSummary;
}

/**
 * Response type for GET /api/providers/[identifier]
 */
export interface ProviderDetailApiResponse extends BaseApiResponse {
  data: ProviderDetail;
}

