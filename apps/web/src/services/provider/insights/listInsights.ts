import prisma from '@/lib/prisma';
import {
  createLatestEpochQuery,
  createNetworkWindowSumsQuery,
  createPresentEpochsQuery,
  createProviderRecentEpochsQuery,
  createProviderSlashesQuery,
  createProviderWindowSumsQuery,
  type NetworkSumsRow,
  type ProviderEpochRow,
  type ProviderSlashRow,
  type ProviderSumsRow,
} from '@/db/queries/providerInsights';
import type {
  EpochDuties,
  NetworkWindowSummary,
  PerformanceWindow,
  ProviderFlag,
  WindowPerformance,
} from '@/types/api/providerInsights';
import { windowDays } from '@/utils/providerInsights';
import {
  coverageFromEpochs,
  EMPTY_SUMS,
  fillRecentEpochs,
  toWindowPerformance,
  windowEpochs,
  type PerformanceSums,
  type RollupTiming,
} from './math';
import { getRollupTiming } from './timing';
import { getProviderQueueLengths } from './delegationQueue';

export const RECENT_EPOCHS = 24;
const STAKE_FLAG_SHARE = 0.1;

const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

export function sumsFromRow(r: Omit<ProviderSumsRow, 'providerIdentifier'> | NetworkSumsRow | undefined): PerformanceSums {
  if (!r) return { ...EMPTY_SUMS };
  return {
    attestationsSuccessful: n(r.attestations_successful),
    attestationsMissed: n(r.attestations_missed),
    checkpointsMined: n(r.checkpoints_mined),
    checkpointsMissed: n(r.checkpoints_missed),
    blocksMissed: n(r.blocks_missed),
  };
}

/** The one rollup the provider view reads: the selected one, or the active one if several are selected. */
export function insightRollup(rollupAddresses: string[], activeRollup: string): string {
  return (rollupAddresses.length === 1 ? rollupAddresses[0] : activeRollup).toLowerCase();
}

export interface WindowContext {
  rollup: string;
  window: PerformanceWindow;
  timing: RollupTiming;
  fromEpoch: number;
  toEpoch: number;
  since: Date;
}

export async function windowContext(rollup: string, window: PerformanceWindow, nowMs = Date.now()): Promise<WindowContext> {
  const timing = await getRollupTiming(rollup);
  const { fromEpoch, toEpoch } = windowEpochs(timing, window, Math.floor(nowMs / 1000));
  return { rollup, window, timing, fromEpoch, toEpoch, since: new Date(nowMs - windowDays(window) * 86400 * 1000) };
}

/** Window performance (with slashes) per provider. `providerIds` = null for every provider (used to sort). */
export async function providerWindowPerformance(
  ctx: WindowContext,
  providerIds: string[] | null,
): Promise<Map<string, WindowPerformance>> {
  const [sums, slashes] = await Promise.all([
    prisma.$queryRaw<ProviderSumsRow[]>(createProviderWindowSumsQuery(ctx.rollup, ctx.fromEpoch, ctx.toEpoch, providerIds)),
    prisma.$queryRaw<ProviderSlashRow[]>(createProviderSlashesQuery(providerIds, ctx.since)),
  ]);
  const slashBy = new Map<string, { count: number; amount: bigint }>();
  for (const s of slashes) {
    const cur = slashBy.get(s.providerIdentifier) ?? { count: 0, amount: 0n };
    cur.count += 1;
    cur.amount += BigInt(s.amount.toFixed(0));
    slashBy.set(s.providerIdentifier, cur);
  }
  const out = new Map<string, WindowPerformance>();
  const ids = providerIds ?? Array.from(new Set([...sums.map((r) => r.providerIdentifier), ...slashBy.keys()]));
  const sumsBy = new Map(sums.map((r) => [r.providerIdentifier, r]));
  for (const id of ids) {
    const sl = slashBy.get(id);
    out.set(id, toWindowPerformance({ ...sumsFromRow(sumsBy.get(id)), slashes: sl?.count ?? 0, slashedAmount: (sl?.amount ?? 0n).toString() }));
  }
  return out;
}

export async function networkSummary(ctx: WindowContext, activeSequencers: number): Promise<NetworkWindowSummary> {
  const [rows, present, slashes, latest] = await Promise.all([
    prisma.$queryRaw<NetworkSumsRow[]>(createNetworkWindowSumsQuery(ctx.rollup, ctx.fromEpoch, ctx.toEpoch)),
    prisma.$queryRaw<Array<{ epoch_number: bigint }>>(createPresentEpochsQuery(ctx.rollup, ctx.fromEpoch, ctx.toEpoch)),
    // Slashes on every rollup in the window (same rule as the provider counts).
    prisma.$queryRaw<Array<{ n: bigint }>>`SELECT COUNT(*) AS n FROM "SlashSlashed" WHERE slashed_date >= ${ctx.since}`,
    prisma.$queryRaw<Array<{ epoch: bigint | null; first: bigint | null }>>(createLatestEpochQuery(ctx.rollup)),
  ]);
  // Epochs after the newest stored one are not written yet (in progress / indexer lag), and epochs
  // before the first stored one are before this rollup version went live: neither is a gap.
  const coverageTo = Math.min(ctx.toEpoch, latest[0]?.epoch == null ? ctx.toEpoch : n(latest[0].epoch));
  const coverageFrom = Math.max(ctx.fromEpoch, latest[0]?.first == null ? ctx.fromEpoch : n(latest[0].first));
  return {
    window: ctx.window,
    performance: toWindowPerformance({ ...sumsFromRow(rows[0]), slashes: n(slashes[0]?.n) }),
    coverage:
      coverageFrom > coverageTo
        ? // No stored epoch inside the window (e.g. an old rollup): the whole window has no data.
          coverageFromEpochs(ctx.timing, ctx.fromEpoch, ctx.toEpoch, [])
        : coverageFromEpochs(ctx.timing, coverageFrom, coverageTo, present.map((p) => n(p.epoch_number))),
    activeSequencers,
  };
}

/** Last RECENT_EPOCHS complete epochs per provider (the newest epoch in the DB can still be in progress). */
export async function recentEpochs(rollup: string, providerIds: string[]): Promise<Map<string, EpochDuties[]>> {
  const latest = await prisma.$queryRaw<Array<{ epoch: bigint | null }>>(createLatestEpochQuery(rollup));
  const out = new Map<string, EpochDuties[]>();
  if (latest[0]?.epoch == null || providerIds.length === 0) return out;
  const last = n(latest[0].epoch) - 1;
  const rows = await prisma.$queryRaw<ProviderEpochRow[]>(
    createProviderRecentEpochsQuery(rollup, last - RECENT_EPOCHS + 1, last, providerIds),
  );
  const by = new Map<string, Array<{ epoch: number; done: number; total: number }>>();
  for (const r of rows) {
    const list = by.get(r.providerIdentifier) ?? [];
    list.push({ epoch: n(r.epoch_number), done: n(r.done), total: n(r.total) });
    by.set(r.providerIdentifier, list);
  }
  for (const id of providerIds) out.set(id, fillRecentEpochs(last, RECENT_EPOCHS, by.get(id) ?? []));
  return out;
}

export interface FlagInput {
  identifier: string;
  /** registration time, unix seconds */
  registeredAt: number | null;
  activeStaked: number;
}

/**
 * Flags from current state: registered inside the window, more than 10 % of the active stake,
 * and no sequencer keys left in the StakingRegistry queue (new delegations are not possible).
 */
export async function providerFlags(
  ctx: WindowContext,
  providers: FlagInput[],
  networkActiveStaked: number,
): Promise<Map<string, ProviderFlag[]>> {
  const queues = await getProviderQueueLengths(providers.map((p) => p.identifier));
  const sinceSec = Math.floor(ctx.since.getTime() / 1000);
  const out = new Map<string, ProviderFlag[]>();
  for (const p of providers) {
    const flags: ProviderFlag[] = [];
    if (p.registeredAt !== null && p.registeredAt >= sinceSec) flags.push('new');
    if (networkActiveStaked > 0 && p.activeStaked / networkActiveStaked > STAKE_FLAG_SHARE) flags.push('stake-over-10');
    if (queues.get(p.identifier) === 0) flags.push('closed-to-delegation');
    out.set(p.identifier, flags);
  }
  return out;
}
