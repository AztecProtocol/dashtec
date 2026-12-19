import type { Address } from 'viem';
import prisma from '@/lib/prisma';
import { getPublicClient } from '@/lib/viemClient';
import { getRollupRegistry } from '@/services/rollupRegistry';
import {
  createAllRollupPayoutsQuery,
  createAllRollupProposalsQuery,
  type AllRollupPayoutRow,
  type AllRollupProposalRow,
} from '@/db/queries/providerRewards';
import type { ProviderAllRollupRewards, RollupRewardTotals } from '@/types/api/providerInsights';
import { coinbaseCommissions, unclaimedRewards, ZERO_ADDRESS } from './rewards';
import { rewardTotals, type ChainPosition } from './rewardsMath';

/**
 * How far the reward history may trail the chain and still count as complete. The collector stays
 * about 64 blocks behind; unclaimed rewards are read at its cursor, which any full node still serves.
 */
const MAX_LAG_BLOCKS = 120n;

/**
 * Reward totals of a provider's keys on every rollup since the first one, from the reward history
 * collector. Per rollup, claimed rewards are the payouts stored up to the transfers cursor and unclaimed
 * rewards are read at that same block, so both describe one chain state. Commission as on the
 * single-rollup card. Only { complete, unreadProposals } when no proposal of the keys could be read. { complete: false } while the history of a rollup is not up to date; null when the
 * collector does not run here (it has no cursor at all), the keys never proposed or a chain read fails.
 */
export async function getProviderAllRollupRewards(providerId: string): Promise<ProviderAllRollupRewards | null> {
  const client = await getPublicClient();
  if (!client) return null;
  const [registry, cursors, latest] = await Promise.all([
    getRollupRegistry(),
    prisma.rollupHistoryCursor.findMany(),
    client.getBlockNumber(),
  ]);

  if (cursors.length === 0) return null;
  // The registry can lack a rollup (it falls back to the configured one): the totals would then lack it too.
  if (cursors.some((c) => !registry.versions.some((v) => v.address === c.rollup_address.trim()))) return { complete: false };

  const readAt = new Map<string, bigint>();
  for (const version of registry.versions) {
    const own = cursors.filter((c) => c.rollup_address.trim() === version.address);
    const checkpoints = own.find((c) => c.stream === 'checkpoints');
    const transfers = own.find((c) => c.stream === 'transfers');
    if (!checkpoints || !transfers || latest - checkpoints.block_number > MAX_LAG_BLOCKS || latest - transfers.block_number > MAX_LAG_BLOCKS) {
      return { complete: false };
    }
    readAt.set(version.address, transfers.block_number);
  }

  // rollup → coinbase → proposals
  const proposals = new Map<string, Map<string, ChainPosition[]>>();
  let unreadProposals = 0;
  for (const p of await prisma.$queryRaw<AllRollupProposalRow[]>(createAllRollupProposalsQuery(providerId))) {
    const rollup = p.rollup_address.trim();
    if (!readAt.has(rollup)) continue;
    if (p.coinbase === null) {
      unreadProposals++;
      continue;
    }
    const coinbase = p.coinbase.trim();
    if (coinbase === ZERO_ADDRESS) continue;
    const byCoinbase = proposals.get(rollup) ?? new Map<string, ChainPosition[]>();
    proposals.set(rollup, byCoinbase);
    const list = byCoinbase.get(coinbase) ?? [];
    byCoinbase.set(coinbase, list);
    list.push({ block: BigInt(p.block_number), logIndex: Number(p.log_index) });
  }
  if (proposals.size === 0) return unreadProposals > 0 ? { complete: true, unreadProposals } : null;

  const allCoinbases = [...new Set([...proposals.values()].flatMap((m) => [...m.keys()]))];
  const upTo = [...readAt].map(([rollup, block]) => ({ rollup, block }));
  const paid = new Map<string, bigint>();
  for (const r of await prisma.$queryRaw<AllRollupPayoutRow[]>(createAllRollupPayoutsQuery(allCoinbases, upTo))) {
    paid.set(`${r.rollup_address.trim()}:${r.coinbase.trim()}`, BigInt(r.paid?.toFixed(0) ?? '0'));
  }

  const rollups = registry.versions.filter((v) => proposals.has(v.address));
  const unclaimed = await Promise.all(
    rollups.map((v) => unclaimedRewards(v.address as Address, [...proposals.get(v.address)!.keys()], readAt.get(v.address)!)),
  );
  if (unclaimed.some((u) => u === null)) return null;

  const items = rollups.flatMap((v, i) =>
    [...proposals.get(v.address)!.entries()].map(([coinbase, positions]) => {
      const claimed = paid.get(`${v.address}:${coinbase}`) ?? 0n;
      const unclaimedNow = unclaimed[i]!.get(coinbase) ?? 0n;
      return { rollup: v.address, coinbase, claimed, unclaimed: unclaimedNow, earned: claimed + unclaimedNow, proposals: positions };
    }),
  );
  const commissions = await coinbaseCommissions(providerId, items);
  const withCommission = items.map((item, i) => ({ ...item, commission: commissions[i] }));

  const byRollup: RollupRewardTotals[] = rollups.map((v) => {
    const t = rewardTotals(withCommission.filter((x) => x.rollup === v.address));
    return { rollupAddress: v.address, rollupLabel: v.label, earned: t.earned, claimed: t.claimed, unclaimed: t.unclaimed, commission: t.commission };
  });
  const total = rewardTotals(withCommission);
  return {
    complete: true,
    coinbases: allCoinbases.length,
    unreadProposals,
    earned: total.earned,
    claimed: total.claimed,
    unclaimed: total.unclaimed,
    commission: total.commission,
    byRollup,
  };
}
