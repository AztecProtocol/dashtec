import { Prisma } from '@dashtec/database';

const queryRaw = jest.fn();
const findCheckpoints = jest.fn();
jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: {
    $queryRaw: (q: Prisma.Sql) => queryRaw(q),
    materializerCheckpoint: { findMany: (a: unknown) => findCheckpoints(a) },
    provider: { findMany: async () => [{ providerIdentifier: '7', providerTakeRate: 2500 }] },
    providerTakeRateChange: {
      findMany: async () => [{ providerIdentifier: '7', blockNumber: 1000n, logIndex: 0, fromTakeRate: 500, toTakeRate: 2500 }],
    },
  },
}));

const client = {
  getBlockNumber: jest.fn(),
  readContract: jest.fn(),
  getLogs: jest.fn(),
  multicall: jest.fn(),
};
jest.mock('@/lib/viemClient', () => ({ getPublicClient: async () => client }));

import { getProviderRewards } from './rewards';

const ROLLUP = '0x00000000000000000000000000000000000000aa';
const SPLIT = '0x00000000000000000000000000000000000000c1';
const WALLET = '0x00000000000000000000000000000000000000c2';
const TOKEN = '0x00000000000000000000000000000000000000ff';
const E18 = 10n ** 18n;

/** Answers each raw query by the table it reads. */
function answerQueries(claimedInDb: Record<string, bigint>, coinbases: string[] = [SPLIT, WALLET]) {
  queryRaw.mockImplementation(async (q: Prisma.Sql) => {
    const sql = q.strings.join('?');
    if (sql.includes('"L2BlockProposed"')) {
      return [
        { coinbase: SPLIT, block_number: 900n, log_index: 0 },
        { coinbase: WALLET, block_number: 900n, log_index: 1 },
        { coinbase: WALLET, block_number: 1100n, log_index: 0 },
      ].filter((p) => coinbases.includes(p.coinbase));
    }
    if (sql.includes('"RollupAssetTransfer"')) {
      return Object.entries(claimedInDb).map(([coinbase, v]) => ({ coinbase, claimed: { toFixed: () => v.toString() } }));
    }
    if (sql.includes('"StakedWithProvider"')) {
      return [{ split: SPLIT, provider_identifier: '7', created_block: 800n, created_log_index: 0 }];
    }
    throw new Error('unexpected query');
  });
}

describe('getProviderRewards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    findCheckpoints.mockResolvedValue([{ blockNumber: '5001' }]);
    client.getBlockNumber.mockResolvedValue(5012n); // head rounds down to 5000
    // The service caches per head; each test uses its own head so no result carries over.
    client.readContract.mockResolvedValue(TOKEN);
  });

  it('counts a claim made after the database cursor once: from the chain, not twice and not zero', async () => {
    // Cursor at block 4991: that block can be partly written, so the database answers up to 4990 and the
    // chain covers 4991..5000. The wallet claimed 40 in that span; unclaimed at 5000 no longer has it.
    findCheckpoints.mockResolvedValue([{ blockNumber: '4991' }]);
    answerQueries({ [SPLIT]: 100n * E18, [WALLET]: 60n * E18 });
    client.getLogs.mockImplementation(async (a: { address: string; fromBlock: bigint; toBlock: bigint }) => {
      expect(a.fromBlock).toBe(4991n);
      expect(a.toBlock).toBe(5000n);
      if (a.address === TOKEN) {
        return [
          { args: { from: ROLLUP, to: WALLET, value: 40n * E18 }, transactionHash: '0x01' },
          { args: { from: ROLLUP, to: WALLET, value: 200_000n * E18 }, transactionHash: '0x02' },
        ];
      }
      return [{ transactionHash: '0x02' }]; // a stake withdrawal: its transfer is not a reward
    });
    client.multicall.mockResolvedValue([
      { status: 'success', result: 10n * E18 },
      { status: 'success', result: 0n },
    ]);

    const r = await getProviderRewards(ROLLUP, '7');

    const claimedSql = queryRaw.mock.calls.map(([q]) => q as Prisma.Sql).find((q) => q.strings.join('?').includes('"RollupAssetTransfer"'))!;
    expect(claimedSql.values).toContain(4990n);
    expect(client.multicall).toHaveBeenCalledWith(expect.objectContaining({ blockNumber: 5000n }));
    expect(r).toEqual({
      coinbases: 2,
      claimed: (200n * E18).toString(), // 100 + 60 from the database + 40 from the chain
      unclaimed: (10n * E18).toString(),
      earned: (210n * E18).toString(),
      // split: 110 × 5% (rate at its first stake, block 800) = 5.5
      // wallet: 100 × (5% + 25%) / 2 = 15 (one proposal before the change at block 1000, one after)
      commission: ((55n * E18) / 10n + 15n * E18).toString(),
    });
  });

  it('leaves the totals out when one unclaimed read fails', async () => {
    client.getBlockNumber.mockResolvedValue(6012n);
    answerQueries({});
    client.getLogs.mockResolvedValue([]);
    client.multicall.mockResolvedValue([
      { status: 'success', result: 1n },
      { status: 'failure', error: new Error('revert') },
    ]);
    await expect(getProviderRewards(ROLLUP, '7')).resolves.toBeNull();
  });

  it('leaves the totals out when the transfer data has no cursor', async () => {
    client.getBlockNumber.mockResolvedValue(7012n);
    answerQueries({});
    findCheckpoints.mockResolvedValue([]);
    await expect(getProviderRewards(ROLLUP, '7')).resolves.toBeNull();
    expect(client.multicall).not.toHaveBeenCalled();
  });

  it('uses the furthest transfer cursor of any rollup: one cursor covers every indexed rollup', async () => {
    client.getBlockNumber.mockResolvedValue(8012n); // head 8000
    // Stored under the rollups that were active when the materializer ran, not under the selected one.
    findCheckpoints.mockResolvedValue([{ blockNumber: '7001' }, { blockNumber: '7991' }]);
    answerQueries({});
    client.getLogs.mockResolvedValue([]);
    client.multicall.mockResolvedValue([
      { status: 'success', result: 1n },
      { status: 'success', result: 2n },
    ]);

    await expect(getProviderRewards(ROLLUP, '7')).resolves.not.toBeNull();
    expect(findCheckpoints).toHaveBeenCalledWith({ where: { checkpointName: 'rollup_asset_transfer' }, select: { blockNumber: true } });
    expect(client.getLogs).toHaveBeenCalledWith(expect.objectContaining({ fromBlock: 7991n, toBlock: 8000n }));
  });

  it('keeps its own unclaimed values when a request at a newer head finishes during its read', async () => {
    findCheckpoints.mockResolvedValue([{ blockNumber: '8991' }]);
    client.getLogs.mockResolvedValue([]);

    // 1) Head 9000: only the split is read and cached.
    answerQueries({}, [SPLIT]);
    client.getBlockNumber.mockResolvedValueOnce(9012n);
    client.multicall.mockResolvedValueOnce([{ status: 'success', result: 5n }]);
    await getProviderRewards(ROLLUP, '7');

    // 2) Request A at head 9000 has the split cached and waits for the wallet. Request B at head 9025
    //    reads both and replaces the cache before A's read returns.
    answerQueries({});
    let releaseA!: (v: unknown) => void;
    client.multicall.mockImplementation(({ blockNumber }: { blockNumber: bigint }) =>
      blockNumber === 9000n
        ? new Promise((resolve) => { releaseA = resolve; })
        : Promise.resolve([{ status: 'success', result: 50n }, { status: 'success', result: 70n }]),
    );
    client.getBlockNumber.mockResolvedValueOnce(9012n).mockResolvedValueOnce(9037n);
    const a = getProviderRewards(ROLLUP, '7');
    const b = getProviderRewards(ROLLUP, '7');
    expect((await b)?.unclaimed).toBe('120');
    releaseA([{ status: 'success', result: 7n }]);
    expect((await a)?.unclaimed).toBe('12'); // 5 from the cache + 7 read, not 0 + 7
  });
});
