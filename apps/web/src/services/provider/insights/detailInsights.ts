import prisma from '@/lib/prisma';
import {
  createNetworkEpochSumsQuery,
  createProviderEpochSumsQuery,
  createProviderSlashesQuery,
  createProviderStatusCountsQuery,
  createSequencerRecentDutiesQuery,
  createSequencerWindowSumsQuery,
  createSplitContractsQuery,
  createValidatorRollupsQuery,
  type ValidatorRollupRow,
  type EpochSumsRow,
  type ProviderSlashRow,
  type SequencerDutyRow,
  type SequencerSumsRow,
  type SplitRow,
  type StatusCountRow,
} from '@/db/queries/providerInsights';
import { createNetworkAggregatesQuery } from '@/db/queries/providers';
import type { NetworkAggregatesRow } from '@/types/queries/providers';
import type { ProviderDetail } from '@/types';
import type { DutyMark, ProviderLifecycle, SlashEvent } from '@/types/api/providerInsights';
import { dailyTrend, dutyMark, toWindowPerformance } from './math';
import { networkSummary, providerFlags, providerWindowPerformance, sumsFromRow, type WindowContext } from './listInsights';
import { getTakeRateHistory } from './takeRateHistory';
import { getExitableAt } from '@/services/validator/exitReadiness';
import { VALIDATOR_STATUS } from '@/utils/constants';
import { getRollupRegistry } from '@/services/rollupRegistry';

const RECENT_DUTIES = 24;

const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

/** Stake of the provider's validating sequencers — the same input as the list's >10 % flag. */
function validatingStake(detail: ProviderDetail): number {
  return detail.attesters
    .filter((a) => a.status === VALIDATOR_STATUS.ACTIVE && a.balance)
    .reduce((t, a) => t + Number(a.balance), 0);
}

const STATUS_KEY: Record<string, keyof Pick<ProviderLifecycle, 'active' | 'exiting' | 'zombie' | 'exited'>> = {
  Validating: 'active',
  Exiting: 'exiting',
  Zombie: 'zombie',
  None: 'exited',
};

/** Adds the provider-view fields (window, rates, flags, trend, lifecycle, slashes, commission) to a provider detail. */
export async function enrichProviderDetail(detail: ProviderDetail, ctx: WindowContext, isActiveRollup: boolean): Promise<ProviderDetail> {
  const id = detail.identifier;
  const attesters = detail.attesters.map((a) => a.address.toLowerCase());

  const [perfMap, aggregates, ownEpochs, netEpochs, statusRows, slashRows, seqSums, dutyRows, splits, takeRateHistory] = await Promise.all([
    providerWindowPerformance(ctx, [id]),
    prisma.$queryRaw<NetworkAggregatesRow[]>(createNetworkAggregatesQuery({ rollupAddresses: [ctx.rollup], isActiveRollup })),
    prisma.$queryRaw<EpochSumsRow[]>(createProviderEpochSumsQuery(ctx.rollup, ctx.fromEpoch, ctx.toEpoch, id)),
    prisma.$queryRaw<EpochSumsRow[]>(createNetworkEpochSumsQuery(ctx.rollup, ctx.fromEpoch, ctx.toEpoch)),
    prisma.$queryRaw<StatusCountRow[]>(createProviderStatusCountsQuery(id, ctx.since)),
    // Slashing events of the selected window (same as the Slashes tile), every rollup.
    prisma.$queryRaw<ProviderSlashRow[]>(createProviderSlashesQuery([id], ctx.since)),
    attesters.length ? prisma.$queryRaw<SequencerSumsRow[]>(createSequencerWindowSumsQuery(ctx.rollup, ctx.fromEpoch, ctx.toEpoch, attesters)) : Promise.resolve([]),
    attesters.length
      ? prisma.$queryRaw<SequencerDutyRow[]>(createSequencerRecentDutiesQuery(ctx.rollup, attesters, RECENT_DUTIES))
      : Promise.resolve([]),
    prisma.$queryRaw<SplitRow[]>(createSplitContractsQuery(id)),
    getTakeRateHistory(id),
  ]);

  // Exiting sequencers: when their withdrawal can be finalized (live from their own rollup).
  const exitingAddresses = detail.attesters.filter((a) => a.status?.toLowerCase() === 'exiting').map((a) => a.address.toLowerCase());
  const exitableAt = exitingAddresses.length
    ? await getExitableAt(
        (await prisma.$queryRaw<ValidatorRollupRow[]>(createValidatorRollupsQuery(exitingAddresses))).map((v) => ({
          address: v.address,
          rollupAddress: v.rollup_address,
        })),
      )
    : new Map<string, number>();

  const agg = aggregates[0];
  const network = await networkSummary(ctx, n(agg?.active_sequencers));
  const flags = await providerFlags(
    ctx,
    [{ identifier: id, registeredAt: Math.floor(new Date(detail.createdAt).getTime() / 1000), activeStaked: validatingStake(detail) }],
    n(agg?.active_staked),
  );

  const lifecycle: ProviderLifecycle = { active: 0, queued: 0, exiting: 0, exited: 0, zombie: 0, joinedInWindow: 0, leftInWindow: 0 };
  for (const r of statusRows) {
    const key = STATUS_KEY[r.status];
    if (key) lifecycle[key] += n(r.n);
    lifecycle.joinedInWindow += n(r.joined);
    lifecycle.leftInWindow += n(r.left);
  }
  lifecycle.queued = detail.attesters.filter((a) => a.isInQueue).length;

  const registry = await getRollupRegistry();
  const rollupLabel = new Map(registry.versions.map((v) => [v.address.toLowerCase(), v.label]));
  const slashEvents: SlashEvent[] = slashRows.map((s) => ({
    date: s.slashed_date ? s.slashed_date.toISOString().slice(0, 10) : '',
    rollup: rollupLabel.get(s.rollup_address.toLowerCase()) ?? s.rollup_address.slice(0, 8),
    attester: s.attester_address,
    amount: s.amount.toFixed(0),
    txHash: s.transaction_hash,
  }));

  const sumsBy = new Map(seqSums.map((r) => [r.validator_address, r]));
  const dutiesBy = new Map<string, SequencerDutyRow[]>();
  for (const d of dutyRows) dutiesBy.set(d.validator_address, [...(dutiesBy.get(d.validator_address) ?? []), d]);
  const splitBy = new Map(splits.map((s) => [s.attesterAddress.trim(), s.coinbaseSplitContractAddress.trim()]));

  return {
    ...detail,
    window: ctx.window,
    performance: perfMap.get(id),
    networkPerformance: network.performance,
    coverage: network.coverage,
    flags: flags.get(id),
    trend: dailyTrend(ctx.timing, ownEpochs, netEpochs),
    lifecycle,
    slashEvents,
    takeRateHistory,
    attesters: detail.attesters.map((a) => {
      const key = a.address.toLowerCase();
      const marks = (dutiesBy.get(key) ?? [])
        .sort((x, y) => n(x.slot_number) - n(y.slot_number))
        .map((d) => dutyMark(d.status))
        .filter((m): m is DutyMark => m !== null);
      return {
        ...a,
        windowPerformance: toWindowPerformance(sumsFromRow(sumsBy.get(key))),
        recentDuties: marks,
        splitContract: splitBy.get(key) ?? null,
        exitableAt: exitableAt.get(key),
      };
    }),
  };
}
