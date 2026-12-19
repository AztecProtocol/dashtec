import { claimsByRecipient, commissionForCoinbase, l1GasTotals, rateAtBlock, rewardTotals } from './rewardsMath';

const at = (block: bigint, logIndex = Number.MAX_SAFE_INTEGER) => ({ block, logIndex });

const E18 = 10n ** 18n;

describe('rewardTotals', () => {
  it('adds claimed and unclaimed and sums the commission of each coinbase', () => {
    const r = rewardTotals([
      { claimed: 700n * E18, unclaimed: 300n * E18, commission: 50n * E18 },
      { claimed: 0n, unclaimed: 100n * E18, commission: 25n * E18 },
    ]);
    expect(r).toEqual({
      coinbases: 2,
      earned: (1100n * E18).toString(),
      claimed: (700n * E18).toString(),
      unclaimed: (400n * E18).toString(),
      commission: (75n * E18).toString(),
    });
  });
});

describe('rateAtBlock', () => {
  // 5% at registration, 25% from block 100, 10% from block 200 (same block as another change: log order wins)
  const history = {
    currentBps: 1000,
    changes: [
      { block: 100n, logIndex: 1, fromBps: 500, toBps: 2500 },
      { block: 200n, logIndex: 3, fromBps: 1500, toBps: 1000 },
      { block: 200n, logIndex: 2, fromBps: 2500, toBps: 1500 },
    ],
  };

  it('uses the rate before the first change for earlier blocks', () => {
    expect(rateAtBlock(history, at(99n))).toBe(500);
  });

  it('uses the last change at or before the block', () => {
    expect(rateAtBlock(history, at(100n))).toBe(2500);
    expect(rateAtBlock(history, at(199n))).toBe(2500);
    expect(rateAtBlock(history, at(200n))).toBe(1000);
    expect(rateAtBlock(history, at(10_000n))).toBe(1000);
  });

  it('orders a change and the position inside the same block by log index', () => {
    expect(rateAtBlock(history, at(100n, 0))).toBe(500);
    expect(rateAtBlock(history, at(100n, 1))).toBe(2500);
    expect(rateAtBlock(history, at(200n, 2))).toBe(1500);
  });

  it('uses the current rate when the provider never changed it', () => {
    expect(rateAtBlock({ currentBps: 700, changes: [] }, at(5n))).toBe(700);
  });
});

describe('commissionForCoinbase', () => {
  const history = { currentBps: 2500, changes: [{ block: 100n, logIndex: 0, fromBps: 500, toBps: 2500 }] };

  it('uses the split rate for a split coinbase, whatever the rate at the proposals', () => {
    expect(commissionForCoinbase(1000n * E18, { splitBps: 500, proposals: [at(150n), at(160n)], history })).toBe(50n * E18);
  });

  it('uses the rate at each proposal for any other coinbase, weighted by proposal count', () => {
    // 1 proposal at 5% + 3 proposals at 25% → average 20%
    expect(commissionForCoinbase(1000n * E18, { splitBps: null, proposals: [at(50n), at(150n), at(160n), at(170n)], history })).toBe(200n * E18);
  });

  it('gives zero when there is no proposal to weight by', () => {
    expect(commissionForCoinbase(1000n * E18, { splitBps: null, proposals: [], history })).toBe(0n);
  });
});

describe('claimsByRecipient', () => {
  it('sums transfers per recipient in lowercase and leaves out stake-return transactions', () => {
    const m = claimsByRecipient(
      [
        { to: '0xAbC', value: 5n, transactionHash: '0x01' },
        { to: '0xabc', value: 7n, transactionHash: '0x02' },
        { to: '0xabc', value: 200n, transactionHash: '0x0F' },
        { to: '0xdef', value: 1n, transactionHash: '0x03' },
      ],
      new Set(['0x0f']),
    );
    expect([...m.entries()]).toEqual([['0xabc', 12n], ['0xdef', 1n]]);
  });
});

describe('l1GasTotals', () => {
  it('sums every sequencer, also one that has left, and takes the average over those validating now', () => {
    const g = l1GasTotals([{ address: 'a', proposals: 3, feeWei: 300n }, { address: 'left', proposals: 1, feeWei: 100n }], ['a', 'b']);
    expect(g).toEqual({ gasWei: '400', proposals: 4, perProposalWei: '100', perActiveSequencerWei: '150' });
  });

  it('leaves the averages out when there is nothing to divide by', () => {
    expect(l1GasTotals([], [])).toEqual({ gasWei: '0', proposals: 0, perProposalWei: null, perActiveSequencerWei: null });
  });
});
