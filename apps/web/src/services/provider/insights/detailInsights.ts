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
import { createNetworkActiveQuery } from '@/db/queries/providers';
import type { NetworkActiveRow } from '@/types/queries/providers';
import type { ProviderDetail } from '@/types';
import type { DutyMark, ProviderLifecycle, SlashEvent } from '@/types/api/providerInsights';
import { dailyTrend, dutyMark, toWindowPerformance } from './math';
import { networkSummary, providerFlags, providerWindowPerformance, sumsFromRow, type WindowContext } from './listInsights';
import { getTakeRateHistory } from './takeRateHistory';
import { getProviderL1Gas, getProviderRewards } from './rewards';
import { getProviderAllRollupRewards } from './allRollupRewards';
import { getExitableAt } from '@/services/validator/exitReadiness';
import { VALIDATOR_STATUS } from '@/utils/constants';
import { getRollupRegistry } from '@/services/rollupRegistry';
import { createLogger, serializeError } from '@dashtec/shared-utils';

const logger = createLogger('service:provider-detail-insights');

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

/** Adds the provider-view fields (window, rates, flags, trend, lifecycle, slashes, commission, rewards, L1 gas) to a provider detail. */
export async function enrichProviderDetail(detail: ProviderDetail, ctx: WindowContext, isActiveRollup: boolean): Promise<ProviderDetail> {
  const id = detail.identifier;
  const attesters = detail.attesters.map((a) => a.address.toLowerCase());

  const validating = detail.attesters.filter((a) => a.status === VALIDATOR_STATUS.ACTIVE).map((a) => a.address.toLowerCase());
  const [perfMap, networkActive, ownEpochs, netEpochs, statusRows, slashRows, seqSums, dutyRows, splits, takeRateHistory, rewards, l1Gas, allRollupRewards] = await Promise.all([
    providerWindowPerformance(ctx, [id]),
    prisma.$queryRaw<NetworkActiveRow[]>(createNetworkActiveQuery({ rollupAddresses: [ctx.rollup], isActiveRollup })),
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
    // A failure here leaves out only these cards, not the rest of the provider view.
    getProviderRewards(ctx.rollup, id).catch((error: unknown) => {
      logger.warn('Provider rewards failed', { provider: id, error: serializeError(error) });
      return null;
    }),
    // Proposal costs are collected for the active rollup only.
    (isActiveRollup ? getProviderL1Gas(ctx.rollup, ctx.fromEpoch, ctx.toEpoch, id, validating) : Promise.resolve(null)).catch(
      (error: unknown) => {
        logger.warn('Provider L1 gas failed', { provider: id, error: serializeError(error) });
        return null;
      },
    ),
    getProviderAllRollupRewards(id).catch((error: unknown) => {
      logger.warn('Provider all-rollup rewards failed', { provider: id, error: serializeError(error) });
      return null;
    }),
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

  const active = networkActive[0];
  const network = await networkSummary(ctx, n(active?.active_sequencers));
  const flags = await providerFlags(
    ctx,
    [{ identifier: id, registeredAt: Math.floor(new Date(detail.createdAt).getTime() / 1000), activeStaked: validatingStake(detail) }],
    n(active?.active_staked),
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
    rewards: rewards ? { ...rewards, rollupLabel: rollupLabel.get(ctx.rollup) ?? ctx.rollup.slice(0, 8) } : null,
    l1Gas: l1Gas?.provider ?? null,
    allRollupRewards,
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
        l1GasWei: l1Gas ? (l1Gas.bySequencer.get(key)?.feeWei ?? '0') : null,
      };
    }),
  };
}
