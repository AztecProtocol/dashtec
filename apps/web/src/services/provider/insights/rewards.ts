import { parseAbi, type Address } from 'viem';
import prisma from '@/lib/prisma';
import { getPublicClient } from '@/lib/viemClient';
import { createLogger, serializeError } from '@dashtec/shared-utils';
import { ERC20ABI, RollupABI } from '@dashtec/shared-types';
import {
  createClaimedRewardsQuery,
  createProposalCoinbasesQuery,
  createSequencerL1GasQuery,
  createSplitCoinbasesQuery,
  type ClaimedRow,
  type CoinbaseProposalRow,
  type SequencerGasRow,
  type SplitCoinbaseRow,
} from '@/db/queries/providerRewards';
import type { ProviderL1Gas, ProviderRewards } from '@/types/api/providerInsights';
import {
  claimsByRecipient,
  commissionForCoinbase,
  l1GasTotals,
  rateAtBlock,
  rewardTotals,
  type ChainPosition,
  type RateHistory,
} from './rewardsMath';

const logger = createLogger('service:provider-rewards');

const ROLLUP_VIEWS_ABI = parseAbi([
  'function getSequencerRewards(address) view returns (uint256)',
  'function getFeeAsset() view returns (address)',
]);
const TRANSFER_EVENT = ERC20ABI.find((i) => i.type === 'event' && i.name === 'Transfer')!;
const STAKE_RETURN_EVENTS = RollupABI.filter(
  (i) => i.type === 'event' && (i.name === 'WithdrawFinalized' || i.name === 'FailedDeposit'),
);
/** Multicall3, same address on every EVM chain. */
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11' as Address;
export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
/** Materializer cursor of RollupAssetTransfer, per rollup. */
const TRANSFER_CHECKPOINT = 'rollup_asset_transfer';
/**
 * Reads use a head rounded down to this many L1 blocks (~5 min), so every request in that span shares
 * one chain state and the caches below hold for it. The head stays well inside what any node keeps.
 */
const HEAD_STEP = 25n;
/** eth_getLogs range per call (common provider limit). */
const LOG_CHUNK = 10_000n;
/** Beyond this many blocks of transfers not yet in the database (~14 days) the totals are left out. */
const MAX_GAP_BLOCKS = 100_000n;

interface ChainView {
  /** L1 block of the live reads. */
  head: bigint;
  /** Claimed rewards come from the database up to this block, and from the chain after it. */
  dbUpTo: bigint;
  /** Rewards paid out in (dbUpTo, head], per recipient. */
  gapClaims: Map<string, bigint>;
}

const feeAssets = new Map<string, Address>();
const views = new Map<string, Promise<ChainView | null>>();
/** Unclaimed rewards per coinbase, kept for the newest head read on each rollup only. */
const unclaimedCache = new Map<string, { head: bigint; values: Map<string, bigint> }>();

/**
 * One consistent view of a rollup's payouts at a recent head. The database holds transfers only up to
 * the materializer's cursor, while unclaimed rewards are read live: transfers between the two are read
 * from the chain, so a claim never counts twice (unclaimed before, claimed after) or not at all.
 */
async function buildChainView(rollupAddress: Address, head: bigint): Promise<ChainView | null> {
  const client = await getPublicClient();
  if (!client) return null;
  // One cursor covers the transfers of every indexed rollup. It is stored under the rollup that was active
  // when the materializer ran, so after an upgrade an older row can be the furthest one.
  const cursors = await prisma.materializerCheckpoint.findMany({
    where: { checkpointName: TRANSFER_CHECKPOINT },
    select: { blockNumber: true },
  });
  if (cursors.length === 0) {
    logger.warn('No transfer cursor; rewards left out', { rollupAddress });
    return null;
  }
  const cursorAt = cursors.reduce((max, c) => (BigInt(c.blockNumber) > max ? BigInt(c.blockNumber) : max), 0n);
  // Rows of the cursor's own block can be only partly written, so that block is read from the chain.
  const cursorBlock = cursorAt - 1n;
  const dbUpTo = cursorBlock < head ? cursorBlock : head;
  if (head - dbUpTo > MAX_GAP_BLOCKS) {
    logger.warn('Transfer data is too far behind the chain; rewards left out', { rollupAddress, dbUpTo: dbUpTo.toString(), head: head.toString() });
    return null;
  }
  let feeAsset = feeAssets.get(rollupAddress);
  if (!feeAsset) {
    feeAsset = (await client.readContract({ address: rollupAddress, abi: ROLLUP_VIEWS_ABI, functionName: 'getFeeAsset' })).toLowerCase() as Address;
    feeAssets.set(rollupAddress, feeAsset);
  }
  const transfers: Array<{ to: string; value: bigint; transactionHash: string }> = [];
  const stakeReturnTxs = new Set<string>();
  for (let from = dbUpTo + 1n; from <= head; from += LOG_CHUNK) {
    const to = from + LOG_CHUNK - 1n < head ? from + LOG_CHUNK - 1n : head;
    const [paid, returns] = await Promise.all([
      client.getLogs({ address: feeAsset, event: TRANSFER_EVENT, args: { from: rollupAddress }, fromBlock: from, toBlock: to, strict: true }),
      client.getLogs({ address: rollupAddress, events: STAKE_RETURN_EVENTS, fromBlock: from, toBlock: to }),
    ]);
    for (const l of paid) transfers.push({ to: l.args.to, value: l.args.value, transactionHash: l.transactionHash });
    for (const l of returns) stakeReturnTxs.add(l.transactionHash.toLowerCase());
  }
  return { head, dbUpTo, gapClaims: claimsByRecipient(transfers, stakeReturnTxs) };
}

/** The shared view for the current rounded head; a failed build is not kept, so the next request retries. */
async function chainView(rollupAddress: Address): Promise<ChainView | null> {
  const client = await getPublicClient();
  if (!client) return null;
  try {
    const latest = await client.getBlockNumber();
    const head = latest - (latest % HEAD_STEP);
    const key = `${rollupAddress}:${head}`;
    let view = views.get(key);
    if (!view) {
      for (const k of views.keys()) if (k.startsWith(`${rollupAddress}:`)) views.delete(k);
      view = buildChainView(rollupAddress, head).catch((error: unknown) => {
        logger.warn('Failed to read recent rollup payouts', { rollupAddress, error: serializeError(error) });
        return null;
      });
      views.set(key, view);
    }
    const result = await view;
    if (!result) views.delete(key);
    return result;
  } catch (error: unknown) {
    logger.warn('Failed to read the L1 head', { error: serializeError(error) });
    return null;
  }
}

/**
 * Unclaimed rewards of each coinbase at the view's head, in one multicall, cached per head.
 * Returns null when any read fails, so the caller can leave the totals out instead of showing a low number.
 */
export async function unclaimedRewards(rollupAddress: Address, coinbases: string[], head: bigint): Promise<Map<string, bigint> | null> {
  // Values are copied out before any await: a request at a newer head can replace the cache meanwhile.
  const cached = unclaimedCache.get(rollupAddress);
  const out = new Map<string, bigint>();
  if (cached?.head === head) for (const c of coinbases) { const v = cached.values.get(c); if (v !== undefined) out.set(c, v); }
  const missing = coinbases.filter((c) => !out.has(c));
  if (missing.length === 0) return out;

  const client = await getPublicClient();
  if (!client) return null;
  try {
    const results = await client.multicall({
      multicallAddress: MULTICALL3,
      allowFailure: true,
      blockNumber: head,
      contracts: missing.map((c) => ({
        address: rollupAddress,
        abi: ROLLUP_VIEWS_ABI,
        functionName: 'getSequencerRewards' as const,
        args: [c as Address] as const,
      })),
    });
    for (const [i, r] of results.entries()) {
      if (r.status !== 'success') {
        logger.warn('Unclaimed rewards read failed for a coinbase; rewards left out', { rollupAddress, coinbase: missing[i] });
        return null;
      }
      out.set(missing[i], r.result as bigint);
    }
  } catch (error: unknown) {
    logger.warn('Failed to read unclaimed rewards', { error: serializeError(error) });
    return null;
  }
  // Keep the results only for the newest head. The all-rollups card reads an older one (its collector's
  // cursor), so on the active rollup its values are read each time.
  const current = unclaimedCache.get(rollupAddress);
  if (!current || current.head < head) unclaimedCache.set(rollupAddress, { head, values: new Map(out) });
  else if (current.head === head) for (const [c, v] of out) current.values.set(c, v);
  return out;
}

/** Commission histories of the given providers: the rate now and every change. */
async function rateHistories(providerIds: string[]): Promise<Map<string, RateHistory>> {
  const [providers, changes] = await Promise.all([
    prisma.provider.findMany({ where: { providerIdentifier: { in: providerIds } }, select: { providerIdentifier: true, providerTakeRate: true } }),
    prisma.providerTakeRateChange.findMany({ where: { providerIdentifier: { in: providerIds } } }),
  ]);
  const histories = new Map<string, RateHistory>(
    providers.map((p) => [p.providerIdentifier, { currentBps: p.providerTakeRate, changes: [] }]),
  );
  for (const c of changes) {
    const h = histories.get(c.providerIdentifier) ?? { currentBps: c.toTakeRate, changes: [] };
    h.changes.push({ block: c.blockNumber, logIndex: c.logIndex, fromBps: c.fromTakeRate, toBps: c.toTakeRate });
    histories.set(c.providerIdentifier, h);
  }
  return histories;
}

/**
 * Commission on each coinbase's earned rewards for a provider: a split contract at its fixed rate (its
 * creator's rate at its first stake), any other coinbase at the provider's rate in force at each proposal.
 */
export async function coinbaseCommissions(
  providerId: string,
  items: Array<{ coinbase: string; earned: bigint; proposals: ChainPosition[] }>,
): Promise<bigint[]> {
  const splitRows = items.length
    ? await prisma.$queryRaw<SplitCoinbaseRow[]>(createSplitCoinbasesQuery([...new Set(items.map((i) => i.coinbase))]))
    : [];
  // A sequencer can propose with a split that another provider created: that split still pays its creator
  // the creator's rate, so the creator's history prices it.
  const splits = new Map(
    splitRows.map((r) => [
      r.split.trim(),
      { providerId: r.provider_identifier, created: { block: BigInt(r.created_block), logIndex: Number(r.created_log_index) } },
    ]),
  );
  const histories = await rateHistories([...new Set([providerId, ...[...splits.values()].map((s) => s.providerId)])]);
  const noHistory: RateHistory = { currentBps: 0, changes: [] };
  return items.map((i) => {
    const split = splits.get(i.coinbase);
    return commissionForCoinbase(i.earned, {
      splitBps: split ? rateAtBlock(histories.get(split.providerId) ?? noHistory, split.created) : null,
      proposals: i.proposals,
      history: histories.get(providerId) ?? noHistory,
    });
  });
}

/**
 * Reward totals of a provider's sequencers on one rollup, over every coinbase they proposed with, at one
 * recent L1 head. Commission per coinbase: see coinbaseCommissions. Null when they never proposed there
 * or a chain read fails.
 */
export async function getProviderRewards(rollupAddress: string, providerId: string): Promise<ProviderRewards | null> {
  const rollup = rollupAddress.toLowerCase() as Address;
  const proposals = await prisma.$queryRaw<CoinbaseProposalRow[]>(createProposalCoinbasesQuery(rollup, providerId));
  const proposalsBy = new Map<string, ChainPosition[]>();
  for (const p of proposals) {
    const coinbase = p.coinbase.trim();
    if (coinbase === ZERO_ADDRESS) continue;
    const position = { block: BigInt(p.block_number), logIndex: Number(p.log_index) };
    const list = proposalsBy.get(coinbase);
    if (list) list.push(position);
    else proposalsBy.set(coinbase, [position]);
  }
  const coinbases = [...proposalsBy.keys()];
  if (coinbases.length === 0) return null;

  const view = await chainView(rollup);
  if (!view) return null;
  const [claimedRows, unclaimed] = await Promise.all([
    prisma.$queryRaw<ClaimedRow[]>(createClaimedRewardsQuery(rollup, coinbases, view.dbUpTo)),
    unclaimedRewards(rollup, coinbases, view.head),
  ]);
  if (unclaimed === null) return null;
  const claimedInDb = new Map(claimedRows.map((r) => [r.coinbase.trim(), BigInt(r.claimed?.toFixed(0) ?? '0')]));

  const amounts = coinbases.map((coinbase) => {
    const claimed = (claimedInDb.get(coinbase) ?? 0n) + (view.gapClaims.get(coinbase) ?? 0n);
    const unclaimedNow = unclaimed.get(coinbase) ?? 0n;
    return { coinbase, claimed, unclaimed: unclaimedNow, earned: claimed + unclaimedNow, proposals: proposalsBy.get(coinbase) ?? [] };
  });
  const commissions = await coinbaseCommissions(providerId, amounts);
  return rewardTotals(amounts.map((a, i) => ({ claimed: a.claimed, unclaimed: a.unclaimed, commission: commissions[i] })));
}

export interface L1GasResult {
  provider: ProviderL1Gas;
  bySequencer: Map<string, { proposals: number; feeWei: string }>;
}

/** L1 gas the provider's sequencers paid for their proposals in the epoch range. */
export async function getProviderL1Gas(
  rollupAddress: string,
  fromEpoch: number,
  toEpoch: number,
  providerId: string,
  validating: string[],
): Promise<L1GasResult> {
  const rows = await prisma.$queryRaw<SequencerGasRow[]>(createSequencerL1GasQuery(rollupAddress, fromEpoch, toEpoch, providerId));
  const parsed = rows.map((r) => ({
    address: r.validator_address.trim(),
    proposals: Number(r.proposals),
    feeWei: BigInt(r.fee_wei?.toFixed(0) ?? '0'),
  }));
  return {
    provider: l1GasTotals(parsed, validating),
    bySequencer: new Map(parsed.map((r) => [r.address, { proposals: r.proposals, feeWei: r.feeWei.toString() }])),
  };
}
