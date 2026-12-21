import { Prisma } from '@dashtec/database';

const queryRaw = jest.fn();
const findCursors = jest.fn();
jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: {
    $queryRaw: (q: Prisma.Sql) => queryRaw(q),
    rollupHistoryCursor: { findMany: () => findCursors() },
    provider: { findMany: async () => [{ providerIdentifier: '7', providerTakeRate: 2500 }] },
    providerTakeRateChange: {
      findMany: async () => [{ providerIdentifier: '7', blockNumber: 1000n, logIndex: 0, fromTakeRate: 500, toTakeRate: 2500 }],
    },
  },
}));

const client = { getBlockNumber: jest.fn(), multicall: jest.fn() };
jest.mock('@/lib/viemClient', () => ({ getPublicClient: async () => client }));

const OLD = '0x00000000000000000000000000000000000000a1';
const NEW = '0x00000000000000000000000000000000000000a2';
jest.mock('@/services/rollupRegistry', () => ({
  getRollupRegistry: async () => ({
    versions: [
      { address: OLD, label: 'V4' },
      { address: NEW, label: 'V5' },
    ],
  }),
}));

import { getProviderAllRollupRewards } from './allRollupRewards';

const SPLIT = '0x00000000000000000000000000000000000000c1';
const WALLET = '0x00000000000000000000000000000000000000c2';
const E18 = 10n ** 18n;
const cursor = (rollup: string, stream: string, block: bigint) => ({ rollup_address: rollup, stream, block_number: block });
const allCursorsAt = (block: bigint) => [
  cursor(OLD, 'checkpoints', block),
  cursor(OLD, 'transfers', block),
  cursor(NEW, 'checkpoints', block),
  cursor(NEW, 'transfers', block + 5n),
];

function answerQueries() {
  queryRaw.mockImplementation(async (q: Prisma.Sql) => {
    const sql = q.strings.join('?');
    if (sql.includes('"RollupCheckpointProposer"')) {
      return [
        { rollup_address: OLD, coinbase: SPLIT, block_number: 900n, log_index: 0 },
        { rollup_address: OLD, coinbase: WALLET, block_number: 950n, log_index: 0 },
        { rollup_address: NEW, coinbase: WALLET, block_number: 1100n, log_index: 0 },
        { rollup_address: NEW, coinbase: null, block_number: 1101n, log_index: 0 },
      ];
    }
    if (sql.includes('"RollupRewardTransfer"')) {
      const paid = (rollup: string, coinbase: string, v: bigint) => ({ rollup_address: rollup, coinbase, paid: { toFixed: () => v.toString() } });
      return [paid(OLD, SPLIT, 100n * E18), paid(OLD, WALLET, 40n * E18), paid(NEW, WALLET, 60n * E18)];
    }
    if (sql.includes('"StakedWithProvider"')) {
      return [{ split: SPLIT, provider_identifier: '7', created_block: 800n, created_log_index: 0 }];
    }
    throw new Error('unexpected query');
  });
}

describe('getProviderAllRollupRewards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    answerQueries();
  });

  it('adds every rollup, reads unclaimed at each rollup transfers cursor, prices commission per coinbase', async () => {
    client.getBlockNumber.mockResolvedValue(5100n);
    findCursors.mockResolvedValue(allCursorsAt(5030n));
    client.multicall.mockImplementation(async ({ blockNumber, contracts }: { blockNumber: bigint; contracts: unknown[] }) =>
      blockNumber === 5030n
        ? [{ status: 'success', result: 10n * E18 }, { status: 'success', result: 0n }] // OLD: split, wallet
        : contracts.map(() => ({ status: 'success', result: 0n })), // NEW at 5035
    );

    const r = await getProviderAllRollupRewards('7');

    expect(client.multicall).toHaveBeenCalledWith(expect.objectContaining({ blockNumber: 5030n }));
    expect(client.multicall).toHaveBeenCalledWith(expect.objectContaining({ blockNumber: 5035n }));
    const payouts = queryRaw.mock.calls.map(([q]) => q as Prisma.Sql).find((q) => q.strings.join('?').includes('"RollupRewardTransfer"'))!;
    expect(payouts.values).toEqual([[OLD, NEW], [5030n, 5035n], [SPLIT, WALLET]]); // claimed up to the block of the unclaimed read
    // OLD: split 110 × 5% = 5.5; wallet 40 × 5% (its one proposal is before the change) = 2.
    // NEW: wallet 60 × 25% = 15.
    expect(r).toEqual({
      complete: true,
      coinbases: 2,
      unreadProposals: 1,
      earned: (210n * E18).toString(),
      claimed: (200n * E18).toString(),
      unclaimed: (10n * E18).toString(),
      commission: ((55n * E18) / 10n + 2n * E18 + 15n * E18).toString(),
      byRollup: [
        { rollupAddress: OLD, rollupLabel: 'V4', earned: (150n * E18).toString(), claimed: (140n * E18).toString(), unclaimed: (10n * E18).toString(), commission: ((75n * E18) / 10n).toString() },
        { rollupAddress: NEW, rollupLabel: 'V5', earned: (60n * E18).toString(), claimed: (60n * E18).toString(), unclaimed: '0', commission: (15n * E18).toString() },
      ],
    });
  });

  it('reports incomplete while a rollup has no cursor or trails the chain', async () => {
    client.getBlockNumber.mockResolvedValue(6000n);
    findCursors.mockResolvedValue(allCursorsAt(5900n).filter((c) => !(c.rollup_address === OLD && c.stream === 'transfers')));
    await expect(getProviderAllRollupRewards('7')).resolves.toEqual({ complete: false });

    findCursors.mockResolvedValue(allCursorsAt(5800n)); // 200 blocks behind
    await expect(getProviderAllRollupRewards('7')).resolves.toEqual({ complete: false });
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('reports incomplete when the registry lacks a rollup that has history', async () => {
    client.getBlockNumber.mockResolvedValue(6000n);
    findCursors.mockResolvedValue([...allCursorsAt(5930n), cursor('0x00000000000000000000000000000000000000a3', 'checkpoints', 5930n)]);
    await expect(getProviderAllRollupRewards('7')).resolves.toEqual({ complete: false });
  });

  it('still reports the proposals when none of them could be read', async () => {
    client.getBlockNumber.mockResolvedValue(6000n);
    findCursors.mockResolvedValue(allCursorsAt(5930n));
    queryRaw.mockResolvedValue([{ rollup_address: NEW, coinbase: null, block_number: 1101n, log_index: 0 }]);
    await expect(getProviderAllRollupRewards('7')).resolves.toEqual({ complete: true, unreadProposals: 1 });
  });

  it('shows no card where the collector never ran', async () => {
    client.getBlockNumber.mockResolvedValue(6000n);
    findCursors.mockResolvedValue([]);
    await expect(getProviderAllRollupRewards('7')).resolves.toBeNull();
  });

  it('leaves the totals out when an unclaimed read fails', async () => {
    client.getBlockNumber.mockResolvedValue(7100n);
    findCursors.mockResolvedValue(allCursorsAt(7030n));
    client.multicall.mockResolvedValue([{ status: 'failure', error: new Error('revert') }, { status: 'success', result: 0n }]);
    await expect(getProviderAllRollupRewards('7')).resolves.toBeNull();
  });
});
