/** Failure cases of the reward history collector, with an in-memory cursor and a fake RPC client. */
const cursors = new Map<string, bigint>();
const proposals: Array<Record<string, any>> = [];
const transfers: Array<Record<string, any>> = [];
const errors: string[] = [];
let rollupRows: Array<{ instance_address: string; block_number: bigint }> = [];

jest.mock('../lib/prisma', () => ({
  prisma: {
    canonicalRollupUpdated: { findMany: async () => rollupRows },
    rollupHistoryCursor: {
      findUnique: async ({ where: { rollup_address_stream: k } }: any) => {
        const block = cursors.get(`${k.rollup_address}:${k.stream}`);
        return block === undefined ? null : { block_number: block };
      },
      upsert: ({ create: c }: any) => () => cursors.set(`${c.rollup_address}:${c.stream}`, c.block_number),
      updateMany: async ({ where, data }: any) => {
        for (const [k, v] of cursors) if (k.startsWith(where.rollup_address) && v > where.block_number.gt) cursors.set(k, data.block_number);
      },
    },
    rollupCheckpointProposer: {
      findFirst: async ({ where }: any) => proposals.filter((p) => p.rollup_address === where.rollup_address).at(-1) ?? null,
      findMany: async () => proposals.filter((p) => p.coinbase === null),
      createMany: ({ data }: any) => () => proposals.push(...data),
      updateMany: async ({ where, data }: any) => proposals.filter((p) => p.transaction_hash === where.transaction_hash).forEach((p) => Object.assign(p, data)),
    },
    rollupRewardTransfer: { createMany: ({ data }: any) => () => transfers.push(...data) },
    appErrorLog: { create: async ({ data }: any) => errors.push(data.message) },
    // the writes run only when the transaction does
    $transaction: async (writes: Array<() => void>) => writes.forEach((w) => w()),
  },
}));
jest.mock('../config/config', () => ({ config: { RPC_URLS: ['http://one.invalid', 'http://two.invalid'], NODE_ENV: 'test' } }));

/** Answers getLogs of one endpoint; the shared client has no getLogs, so every log read must name its endpoint. */
const endpointLogs = jest.fn();
const client = {
  getChainId: jest.fn(),
  getBlockNumber: jest.fn(),
  getLogs: jest.fn(),
  getTransaction: jest.fn(),
  getTransactionReceipt: jest.fn(),
  getBlock: jest.fn(),
  readContract: jest.fn(),
};
jest.mock('@dashtec/shared-utils', () => ({
  createRpcClient: ({ urls }: { urls: string[] }) =>
    urls.length > 1
      ? { ...client, getLogs: () => { throw new Error('log read without a checked endpoint'); } }
      : { ...client, getLogs: (q: unknown) => endpointLogs(urls[0], q) },
  createLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }),
}));
const decode = jest.fn();
jest.mock('../services/rollupHistory', () => ({ ...jest.requireActual('../services/rollupHistory'), decodeProposeHeader: (...a: unknown[]) => decode(...a) }));

import { numberToHex, toEventSelector } from 'viem';
import { BaseCollector } from '../lib/BaseCollector';
import { STAKE_RETURN_EVENTS } from '../services/rollupHistory';
import { RollupRewardsHistoryCollector } from '../collectors/RollupRewardsHistoryCollector';

const A = '0x00000000000000000000000000000000000000a1';
const B = '0x00000000000000000000000000000000000000a2';
const GSE = '0x00000000000000000000000000000000000000e1';
const ASSET = '0x00000000000000000000000000000000000000f1';
const COINBASE = '0x00000000000000000000000000000000000000c1';
const PROPOSER = '0x00000000000000000000000000000000000000d1';
const hash = (n: bigint) => numberToHex(n, { size: 32 });

/** Proposals on the fake chain: rollup → [checkpoint number, block]. */
let chain: Record<string, Array<[bigint, bigint]>>;
let payouts: Array<{ from: string; to: string; value: bigint; block: bigint }>;

const run = (c: RollupRewardsHistoryCollector) => (c as unknown as { run(): Promise<boolean> }).run();

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(BaseCollector.prototype as any, 'initHealthServer').mockImplementation(() => undefined);
  cursors.clear();
  proposals.length = transfers.length = errors.length = 0;
  rollupRows = [{ instance_address: A, block_number: 100n }];
  chain = { [A]: [[1n, 110n], [2n, 120n], [3n, 1150n]] };
  payouts = [];
  client.getChainId.mockResolvedValue(1);
  client.getBlockNumber.mockResolvedValue(3000n + 64n);
  client.getLogs.mockImplementation(async ({ address, args, fromBlock, toBlock }: any) =>
    args
      ? payouts
          .filter((p) => address === ASSET && p.from === args.from && p.block >= fromBlock && p.block <= toBlock)
          .map((p) => ({ transactionHash: hash(p.block), logIndex: 0, blockNumber: p.block, args: { to: p.to, value: p.value } }))
      : (chain[address] ?? [])
          .filter(([, b]) => b >= fromBlock && b <= toBlock)
          .map(([n, b]) => ({ transactionHash: hash(b), logIndex: 0, blockNumber: b, topics: ['0x', numberToHex(n, { size: 32 })] })),
  );
  endpointLogs.mockImplementation((_url: string, q: unknown) => client.getLogs(q));
  client.getTransaction.mockResolvedValue({ input: '0x', to: A });
  client.getBlock.mockImplementation(async ({ blockNumber }: any) => ({ timestamp: blockNumber * 12n }));
  client.getTransactionReceipt.mockResolvedValue({ logs: [] });
  client.readContract.mockImplementation(async ({ address, functionName }: any) => {
    if (functionName === 'getFeeAsset') return ASSET;
    if (functionName === 'getGSE') return GSE;
    if (functionName === 'getPendingCheckpointNumber') return (chain[address] ?? []).at(-1)?.[0] ?? 0n;
    return PROPOSER;
  });
  decode.mockReturnValue({ coinbase: COINBASE, timestamp: 7n });
});

describe('RollupRewardsHistoryCollector', () => {
  it('goes back to the last stored proposal when an RPC answer left proposals out, and then stores them', async () => {
    const full = client.getLogs.getMockImplementation()!;
    // blocks 1100-2099 come back empty: proposal 2 is missing, and proposal 3 shows the gap
    chain[A] = [[1n, 110n], [2n, 1150n], [3n, 2150n]];
    client.getLogs.mockImplementation(async (q: any) => (!q.args && q.fromBlock === 1100n ? [] : full(q)));
    const collector = new RollupRewardsHistoryCollector();
    await run(collector);
    expect(errors[0]).toContain('Proposals missing before checkpoint 3');
    expect(proposals.map((p) => p.checkpoint_number)).toEqual([1n]);
    expect(cursors.get(`${A}:checkpoints`)).toBe(109n);

    client.getLogs.mockImplementation(full);
    await run(collector);
    expect([...new Set(proposals.map((p) => p.checkpoint_number))]).toEqual([1n, 2n, 3n]);
    expect(cursors.get(`${A}:checkpoints`)).toBe(3000n);
  });

  it('accepts a number that falls back after a prune', async () => {
    chain[A] = [[1n, 110n], [2n, 120n], [3n, 130n], [2n, 1150n], [3n, 1160n]];
    await run(new RollupRewardsHistoryCollector());
    expect(errors).toEqual([]);
    expect(proposals).toHaveLength(5);
  });

  it('stores an unreadable proposal without a coinbase, and fills it in after a restart', async () => {
    decode.mockImplementation(() => { throw new Error('found 0'); });
    await run(new RollupRewardsHistoryCollector());
    expect(proposals.map((p) => [p.coinbase, p.proposer])).toEqual([[null, PROPOSER], [null, PROPOSER], [null, PROPOSER]]);
    expect(client.readContract).toHaveBeenCalledWith(expect.objectContaining({ functionName: 'getProposerAt', args: [110n * 12n] }));
    expect(cursors.get(`${A}:checkpoints`)).toBe(3000n);

    decode.mockReturnValue({ coinbase: COINBASE, timestamp: 7n });
    await run(new RollupRewardsHistoryCollector());
    expect(proposals.every((p) => p.coinbase === COINBASE)).toBe(true);
  });

  it('keeps the cursor when a read fails, and still reads the other stream and the other rollups', async () => {
    rollupRows.push({ instance_address: B, block_number: 200n });
    chain[B] = [[1n, 210n]];
    proposals.push({ rollup_address: A, checkpoint_number: 1n, block_number: 110n, log_index: 0, transaction_hash: hash(110n), coinbase: COINBASE, proposer: PROPOSER });
    cursors.set(`${A}:checkpoints`, 110n);
    const full = client.readContract.getMockImplementation()!;
    client.readContract.mockImplementation(async (q: any) => {
      if (q.functionName === 'getProposerAt' && q.address === A) throw new Error('rate limited');
      return full(q);
    });
    await run(new RollupRewardsHistoryCollector());
    expect(errors).toHaveLength(1);
    expect(cursors.get(`${A}:checkpoints`)).toBe(110n);
    expect(cursors.get(`${A}:transfers`)).toBe(3000n);
    expect(cursors.get(`${B}:checkpoints`)).toBe(3000n);
    expect(proposals.map((p) => p.rollup_address)).toEqual([A, B]);
  });

  it('finds proposals left out at the start of a rollup', async () => {
    const full = client.getLogs.getMockImplementation()!;
    payouts = [{ from: A, to: COINBASE, value: 5n, block: 300n }];
    client.getLogs.mockImplementation(async (q: any) => (q.fromBlock < 1100n ? [] : full(q)));
    const collector = new RollupRewardsHistoryCollector();
    await run(collector);
    expect(errors[0]).toContain('Proposals missing before checkpoint 3');
    expect(proposals).toEqual([]);

    client.getLogs.mockImplementation(full);
    await run(collector);
    expect(proposals.map((p) => p.checkpoint_number)).toEqual([1n, 2n, 3n]);
    expect(transfers).toHaveLength(1);
  });

  it('finds proposals left out at the end of a stopped rollup', async () => {
    const full = client.getLogs.getMockImplementation()!;
    client.getLogs.mockImplementation(async (q: any) => (!q.args && q.fromBlock === 1100n ? [] : full(q)));
    const collector = new RollupRewardsHistoryCollector();
    await run(collector);
    expect(errors[0]).toContain('the rollup is at 3');
    expect(cursors.get(`${A}:checkpoints`)).toBe(119n);

    client.getLogs.mockImplementation(full);
    await run(collector);
    expect([...new Set(proposals.map((p) => p.checkpoint_number))]).toEqual([1n, 2n, 3n]);
  });

  it('does not take logs from an endpoint that has no old logs or trails the head', async () => {
    payouts = [{ from: A, to: COINBASE, value: 5n, block: 300n }];
    proposals.push({ rollup_address: A, checkpoint_number: 1n, block_number: 110n, log_index: 0, transaction_hash: hash(110n), coinbase: COINBASE, proposer: PROPOSER });
    cursors.set(`${A}:checkpoints`, 110n);
    endpointLogs.mockImplementation(async (url: string, q: unknown) => (url.includes('one') ? [] : client.getLogs(q)));
    await run(new RollupRewardsHistoryCollector());
    expect(errors).toEqual([]);
    expect(transfers).toHaveLength(1);

    // no endpoint has the old logs: nothing is stored as read
    transfers.length = 0;
    cursors.delete(`${A}:transfers`);
    endpointLogs.mockResolvedValue([]);
    await run(new RollupRewardsHistoryCollector());
    expect(errors.at(-1)).toContain('does not have the logs');
    expect(cursors.has(`${A}:transfers`)).toBe(false);

    // the endpoint trails the block that the run reads up to
    client.getBlockNumber.mockResolvedValueOnce(3064n).mockResolvedValue(2000n);
    endpointLogs.mockImplementation((_url: string, q: unknown) => client.getLogs(q));
    await run(new RollupRewardsHistoryCollector());
    expect(errors.at(-1)).toContain('trails');
    expect(cursors.has(`${A}:transfers`)).toBe(false);
  });

  it('reads no transfers before the first proposal of a rollup is stored', async () => {
    const full = client.readContract.getMockImplementation()!;
    client.readContract.mockImplementation(async (q: any) => {
      if (q.functionName === 'getProposerAt') throw new Error('rate limited');
      return full(q);
    });
    await run(new RollupRewardsHistoryCollector());
    expect(cursors.size).toBe(0);
  });

  it('is up to date on a new rollup without proposals', async () => {
    chain[A] = [];
    await run(new RollupRewardsHistoryCollector());
    expect(errors).toEqual([]);
    expect(cursors.get(`${A}:transfers`)).toBe(3000n);
  });

  it('a stored proposal that cannot be read again stops nothing, and is tried again on the next run', async () => {
    rollupRows.push({ instance_address: B, block_number: 200n });
    chain[B] = [[1n, 210n]];
    proposals.push({ rollup_address: A, checkpoint_number: 1n, block_number: 110n, log_index: 0, transaction_hash: hash(110n), coinbase: null, proposer: PROPOSER });
    cursors.set(`${A}:checkpoints`, 110n);
    const failing = async ({ hash: h }: any) => {
      if (h === hash(110n)) throw new Error('not found');
      return { input: '0x', to: A };
    };
    client.getTransaction.mockImplementation(failing);
    const collector = new RollupRewardsHistoryCollector();
    await run(collector);
    expect(cursors.get(`${B}:checkpoints`)).toBe(3000n);
    expect(proposals[0].coinbase).toBeNull();

    client.getTransaction.mockResolvedValue({ input: '0x', to: A });
    await run(collector);
    expect(proposals[0].coinbase).toBe(COINBASE);
  });

  it('a slow failure of one rollup does not keep the others from being read', async () => {
    rollupRows.push({ instance_address: B, block_number: 200n });
    chain[B] = [[1n, 210n]];
    let now = 1_000_000;
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
    const full = client.getLogs.getMockImplementation()!;
    client.getLogs.mockImplementation(async (q: any) => {
      if (q.address === A) {
        now += 120_000;
        throw new Error('timeout');
      }
      return full(q);
    });
    await run(new RollupRewardsHistoryCollector());
    clock.mockRestore();
    expect(cursors.get(`${B}:checkpoints`)).toBe(3000n);
    expect(cursors.get(`${B}:transfers`)).toBe(3000n);
  });

  it('goes on at once when its time is used up, but takes the normal pause after an error', async () => {
    let now = 1_000_000;
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
    const full = client.getLogs.getMockImplementation()!;
    client.getLogs.mockImplementation(async (q: any) => {
      if (q.address === B) throw new Error('timeout');
      now += 11_000;
      return full(q);
    });
    const collector = new RollupRewardsHistoryCollector();
    expect(await run(collector)).toBe(true);
    expect(cursors.get(`${A}:checkpoints`)).toBe(1099n); // one chunk of 1,000 blocks

    rollupRows.push({ instance_address: B, block_number: 200n });
    expect(await run(collector)).toBe(false);
    expect(cursors.get(`${A}:checkpoints`)).toBe(2099n);
    clock.mockRestore();
  });

  it('takes the kind of a transfer from the receipt, and counts only events of the rollup itself', async () => {
    const [withdrawn, refunded] = STAKE_RETURN_EVENTS.map((e) => toEventSelector(e));
    payouts = [300n, 301n, 302n, 303n, 304n].map((block) => ({ from: A, to: block === 304n ? GSE : COINBASE, value: 5n, block }));
    client.getTransactionReceipt.mockImplementation(async ({ hash: h }: any) => ({
      logs: { [hash(301n)]: [{ address: A.toUpperCase().replace('0X', '0x'), topics: [withdrawn] }], [hash(302n)]: [{ address: A, topics: [refunded] }], [hash(303n)]: [{ address: B, topics: [withdrawn] }] }[h as string] ?? [],
    }));
    await run(new RollupRewardsHistoryCollector());
    expect(transfers.map((t) => t.kind)).toEqual(['payout', 'withdrawal', 'refund', 'payout', 'stake']);
  });

  it('reads nothing on a chain other than mainnet', async () => {
    client.getChainId.mockResolvedValue(11155111);
    await run(new RollupRewardsHistoryCollector());
    expect(client.getLogs).not.toHaveBeenCalled();
    expect(cursors.size).toBe(0);
    expect(errors).toEqual([]);
  });
});
