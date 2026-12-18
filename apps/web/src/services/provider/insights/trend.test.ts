import { dailyTrend, dutyMark } from './math';

const V6 = { genesisTime: 1791612059, slotSeconds: 72, epochSeconds: 2304 };
const row = (epoch: number, as: number, am: number, cm: number, cx: number, bm = 0) => ({
  epoch_number: BigInt(epoch),
  attestations_successful: BigInt(as),
  attestations_missed: BigInt(am),
  checkpoints_mined: BigInt(cm),
  checkpoints_missed: BigInt(cx),
  blocks_missed: BigInt(bm),
});

describe('provider detail insights', () => {
  it('maps per-slot statuses to duty marks', () => {
    expect(dutyMark('attestation-sent')).toEqual({ kind: 'attestation', ok: true });
    expect(dutyMark('attestation-missed')).toEqual({ kind: 'attestation', ok: false });
    expect(dutyMark('checkpoint-mined')).toEqual({ kind: 'proposal', ok: true });
    expect(dutyMark('checkpoint-valid')).toEqual({ kind: 'proposal', ok: true, neutral: true });
    expect(dutyMark('blocks-missed')).toEqual({ kind: 'proposal', ok: false });
    expect(dutyMark('something-new')).toBeNull();
  });

  it('groups epochs into days for the provider and the network', () => {
    // epochs 2300 and 2301 fall on the same UTC day; a provider without duties that day gets null rates
    const trend = dailyTrend(V6, [row(2300, 9, 1, 1, 0)], [row(2300, 99, 1, 10, 0), row(2301, 100, 0, 10, 0)]);
    expect(trend).toHaveLength(1);
    expect(trend[0].attestationRate).toBe(90);
    expect(trend[0].networkAttestationRate).toBe(99.5);
    const withBlocksMissed = dailyTrend(V6, [row(2300, 1, 0, 3, 0, 1)], [row(2300, 1, 0, 3, 0, 1)]);
    expect(withBlocksMissed[0].proposalRate).toBe(75);
    const noDuty = dailyTrend(V6, [], [row(2300, 1, 0, 0, 0)]);
    expect(noDuty[0].attestationRate).toBeNull();
  });
});
