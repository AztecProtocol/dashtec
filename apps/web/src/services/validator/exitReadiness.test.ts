const client = { multicall: jest.fn(), readContract: jest.fn() };
jest.mock('@/lib/viemClient', () => ({ getPublicClient: async () => client }));

import { getExitableAt } from './exitReadiness';

const GSE = '0x00000000000000000000000000000000000000e1';
const GOVERNANCE = '0x00000000000000000000000000000000000000e2';
const address = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const exitAt = (withdrawalId: bigint, exitableAt: bigint, exists = true) => ({ status: 'success', result: { withdrawalId, exitableAt, exists } });

/** Governance unlock time per withdrawal; an id that is not here fails. */
let unlocksAt: Record<string, bigint>;
let exits: Record<string, ReturnType<typeof exitAt>>;

beforeEach(() => {
  jest.clearAllMocks();
  unlocksAt = {};
  exits = {};
  client.readContract.mockImplementation(async ({ functionName }: any) => (functionName === 'getGSE' ? GSE : GOVERNANCE));
  client.multicall.mockImplementation(async ({ contracts }: any) =>
    contracts.map((c: any) => {
      if (c.functionName === 'getExit') return exits[c.args[0]];
      const at = c.address === GOVERNANCE ? unlocksAt[String(c.args[0])] : undefined;
      return at === undefined ? { status: 'failure', error: new Error('revert') } : { status: 'success', result: { unlocksAt: at } };
    }),
  );
});

describe('getExitableAt', () => {
  const at = (rollup: number, ...n: number[]) => n.map((i) => ({ address: address(i), rollupAddress: address(rollup) }));

  it('gives the later of the exit delay of the rollup and the unlock time in Governance', async () => {
    exits = { [address(1)]: exitAt(11n, 400n), [address(2)]: exitAt(12n, 900n) };
    unlocksAt = { '11': 960n, '12': 500n };
    const r = await getExitableAt(at(0xa1, 1, 2));
    expect([...r]).toEqual([[address(1), 960], [address(2), 900]]);
  });

  it('leaves out a sequencer without an exit, and one whose unlock time cannot be read, and reads that one again', async () => {
    exits = { [address(3)]: exitAt(0n, 0n, false), [address(4)]: exitAt(14n, 400n) };
    expect([...(await getExitableAt(at(0xa1, 3, 4)))]).toEqual([]);
    unlocksAt = { '14': 960n };
    expect([...(await getExitableAt(at(0xa1, 3, 4)))]).toEqual([[address(4), 960]]);
  });

  it('gives no time when Governance cannot be found', async () => {
    client.readContract.mockRejectedValue(new Error('rpc down'));
    exits = { [address(5)]: exitAt(15n, 400n) };
    unlocksAt = { '15': 960n };
    expect([...(await getExitableAt(at(0xa5, 5)))]).toEqual([]);
  });
});
