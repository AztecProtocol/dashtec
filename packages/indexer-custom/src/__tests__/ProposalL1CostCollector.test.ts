/** The collector must reach new proposals past receipts that the node cannot return. */
let pending: Array<{ transaction_hash: string; block_number: bigint }> = [];
const stored: string[] = [];
const errors: string[] = [];
jest.mock('../lib/prisma', () => ({
  prisma: {
    // the query orders by (block, hash), starts after the given position and takes one batch
    $queryRaw: async (_s: TemplateStringsArray, ...v: any[]) => {
      const [afterBlock, afterHash] = v.length > 2 ? [v[1], v[2]] : [-1n, ''];
      return pending
        .filter((p) => !stored.includes(p.transaction_hash) && (p.block_number > afterBlock || (p.block_number === afterBlock && p.transaction_hash > afterHash)))
        .slice(0, v.at(-1));
    },
    proposalL1Cost: { createMany: async ({ data }: any) => (stored.push(...data.map((d: any) => d.transaction_hash)), { count: data.length }) },
    appErrorLog: { create: async ({ data }: any) => errors.push(data.message) },
  },
}));
jest.mock('../config/config', () => ({ config: { RPC_URLS: ['http://rpc.invalid'], ROLLUP_CONTRACT_ADDRESS: '0xA1', NODE_ENV: 'test' } }));
const getTransactionReceipt = jest.fn();
jest.mock('@dashtec/shared-utils', () => ({
  createRpcClient: () => ({ getTransactionReceipt }),
  createLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }),
}));
jest.mock('../services/proposalL1Cost', () => ({ proposalL1CostFromReceipt: (r: any) => r }));

import { BaseCollector } from '../lib/BaseCollector';
import { ProposalL1CostCollector } from '../collectors/ProposalL1CostCollector';

const tx = (n: number, kind: string) => ({ transaction_hash: `${kind}${String(n).padStart(6, '0')}`, block_number: BigInt(n) });
const run = (c: ProposalL1CostCollector) => (c as unknown as { collectData(): Promise<void> }).collectData();

beforeEach(() => {
  jest.spyOn(BaseCollector.prototype as any, 'initHealthServer').mockImplementation(() => undefined);
  stored.length = errors.length = 0;
  getTransactionReceipt.mockReset().mockImplementation(async ({ hash }: any) => {
    if (hash.startsWith('gone')) throw new Error('receipt not found');
    return { transaction_hash: hash };
  });
});

describe('ProposalL1CostCollector', () => {
  it('stores new proposals when more than a batch of old receipts is gone, and asks for each receipt once per run', async () => {
    pending = [...Array.from({ length: 1200 }, (_, i) => tx(i, 'gone')), tx(5000, 'new'), tx(5001, 'new')];
    await run(new ProposalL1CostCollector());
    expect(stored).toEqual(['new005000', 'new005001']);
    expect(getTransactionReceipt).toHaveBeenCalledTimes(1202);
    expect(errors.join()).toContain('No receipt for any of 1000 ');
  });

  it('goes on in the next run from where the batch limit stopped, then starts over', async () => {
    pending = [...Array.from({ length: 10_000 }, (_, i) => tx(i, 'gone')), tx(20_000, 'new')];
    const collector = new ProposalL1CostCollector();
    await run(collector);
    expect(stored).toEqual([]);
    await run(collector);
    expect(stored).toEqual(['new020000']);
    getTransactionReceipt.mockImplementation(async ({ hash }: any) => ({ transaction_hash: hash }));
    await run(collector); // the receipts are back: the old ones are asked for again
    expect(stored).toContain('gone000000');
  });

  it('reports no error for a single missing receipt', async () => {
    pending = [tx(1, 'gone'), tx(2, 'new')];
    await run(new ProposalL1CostCollector());
    expect(stored).toEqual(['new000002']);
    expect(errors).toEqual([]);
  });
});
