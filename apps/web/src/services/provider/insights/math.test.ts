import { coverageFromEpochs, epochAt, epochStart, fillRecentEpochs, toWindowPerformance, windowEpochs } from './math';

// V6 mainnet: genesis 1791612059, 32 slots × 72 s
const V6 = { genesisTime: 1791612059, slotSeconds: 72, epochSeconds: 2304 };

describe('provider insight math', () => {
  it('maps time to epochs and back', () => {
    const t = epochStart(V6, 2332);
    expect(epochAt(V6, t)).toBe(2332);
    expect(epochAt(V6, t + 2303)).toBe(2332);
    expect(new Date(epochStart(V6, 607) * 1000).toISOString().slice(0, 10)).toBe('2026-10-26');
  });

  it('computes the epoch range of a window', () => {
    const now = epochStart(V6, 2332) + 100;
    const { fromEpoch, toEpoch } = windowEpochs(V6, '7d', now);
    expect(toEpoch).toBe(2332);
    expect(toEpoch - fromEpoch).toBe(263); // 7 × 86400 / 2304 = 262.5, the first epoch is partial
  });

  it('computes rates from sums; proposer duties = mined + checkpoint missed + blocks missed', () => {
    const p = toWindowPerformance({
      attestationsSuccessful: 990, attestationsMissed: 10, checkpointsMined: 45, checkpointsMissed: 2, blocksMissed: 3,
    });
    expect(p.attestationRate).toBe(99);
    expect(p.proposerDuties).toBe(50);
    expect(p.proposalRate).toBe(90);
    expect(p.missedProposals).toBe(5);
    // the rate and the missed count describe the same slots
    expect(p.proposerDuties - p.checkpointsMined).toBe(p.missedProposals);
    expect(toWindowPerformance({ attestationsSuccessful: 0, attestationsMissed: 0, checkpointsMined: 0, checkpointsMissed: 0, blocksMissed: 0 }).attestationRate).toBeNull();
  });

  it('turns missing epochs into date gaps', () => {
    const complete = coverageFromEpochs(V6, 2000, 2010, Array.from({ length: 11 }, (_, i) => 2000 + i));
    expect(complete.complete).toBe(true);
    const gap = coverageFromEpochs(V6, 2000, 2010, [2000, 2001, 2005, 2006, 2007, 2008, 2009, 2010]);
    expect(gap.complete).toBe(false);
    expect(gap.gaps).toHaveLength(1);
  });

  it('fills recent epochs oldest first with zero-duty epochs', () => {
    const r = fillRecentEpochs(100, 4, [{ epoch: 98, done: 3, total: 4 }]);
    expect(r.map((e) => e.epoch)).toEqual([97, 98, 99, 100]);
    expect(r[1]).toEqual({ epoch: 98, done: 3, total: 4 });
    expect(r[0].total).toBe(0);
  });
});
