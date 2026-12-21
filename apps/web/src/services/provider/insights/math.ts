import type {
  DataGap,
  DutyMark,
  TrendPoint,
  EpochDuties,
  PerformanceWindow,
  WindowCoverage,
  WindowPerformance,
} from '@/types/api/providerInsights';
import { windowDays } from '@/utils/providerInsights';

/** Epoch timing of one rollup. */
export interface RollupTiming {
  genesisTime: number;
  slotSeconds: number;
  /** slot duration × epoch duration in slots */
  epochSeconds: number;
}

export function epochAt(timing: RollupTiming, unixSeconds: number): number {
  return Math.floor((unixSeconds - timing.genesisTime) / timing.epochSeconds);
}

export function epochStart(timing: RollupTiming, epoch: number): number {
  return timing.genesisTime + epoch * timing.epochSeconds;
}

export function isoDate(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toISOString().slice(0, 10);
}

/** First and last epoch of a time window that ends now. */
export function windowEpochs(
  timing: RollupTiming,
  window: PerformanceWindow,
  nowSeconds: number,
): { fromEpoch: number; toEpoch: number } {
  const toEpoch = epochAt(timing, nowSeconds);
  const fromEpoch = Math.max(0, epochAt(timing, nowSeconds - windowDays(window) * 86400));
  return { fromEpoch, toEpoch };
}

/** Raw sums from ValidatorEpochPerformance or Epoch totals. */
export interface PerformanceSums {
  attestationsSuccessful: number;
  attestationsMissed: number;
  checkpointsMined: number;
  checkpointsMissed: number;
  blocksMissed: number;
  slashes?: number;
  slashedAmount?: string;
}

const pct = (done: number, total: number): number | null =>
  total > 0 ? Math.round((done / total) * 10000) / 100 : null;

/**
 * Proposer duties = checkpoints mined + checkpoints missed + blocks missed: the node gives each
 * proposer slot exactly one of these statuses (checkpoints_proposed is not filled). `checkpoint-valid`
 * slots are neutral for the proposer and are not stored in these counts.
 * Missed proposals = checkpoints missed + blocks missed.
 */
export function toWindowPerformance(s: PerformanceSums): WindowPerformance {
  const proposerDuties = s.checkpointsMined + s.checkpointsMissed + s.blocksMissed;
  return {
    attestationsSuccessful: s.attestationsSuccessful,
    attestationsMissed: s.attestationsMissed,
    attestationRate: pct(s.attestationsSuccessful, s.attestationsSuccessful + s.attestationsMissed),
    proposerDuties,
    checkpointsMined: s.checkpointsMined,
    checkpointsMissed: s.checkpointsMissed,
    blocksMissed: s.blocksMissed,
    missedProposals: s.checkpointsMissed + s.blocksMissed,
    proposalRate: pct(s.checkpointsMined, proposerDuties),
    slashes: s.slashes ?? 0,
    slashedAmount: s.slashedAmount ?? '0',
  };
}

export const EMPTY_SUMS: PerformanceSums = {
  attestationsSuccessful: 0,
  attestationsMissed: 0,
  checkpointsMined: 0,
  checkpointsMissed: 0,
  blocksMissed: 0,
};

/**
 * Coverage from the epoch numbers that have data. Missing epochs inside [fromEpoch, toEpoch]
 * become date gaps (runs of consecutive missing epochs).
 */
export function coverageFromEpochs(
  timing: RollupTiming,
  fromEpoch: number,
  toEpoch: number,
  presentEpochs: number[],
): WindowCoverage {
  const present = new Set(presentEpochs);
  const gaps: DataGap[] = [];
  let runStart: number | null = null;
  for (let e = fromEpoch; e <= toEpoch + 1; e++) {
    const missing = e <= toEpoch && !present.has(e);
    if (missing && runStart === null) runStart = e;
    if (!missing && runStart !== null) {
      gaps.push({ from: isoDate(epochStart(timing, runStart)), to: isoDate(epochStart(timing, e - 1)) });
      runStart = null;
    }
  }
  return {
    from: isoDate(epochStart(timing, fromEpoch)),
    to: isoDate(epochStart(timing, toEpoch)),
    complete: gaps.length === 0,
    gaps,
  };
}

/** Last `n` epochs of a provider, oldest first; epochs without duties get total 0. */
export function fillRecentEpochs(
  lastEpoch: number,
  n: number,
  rows: Array<{ epoch: number; done: number; total: number }>,
): EpochDuties[] {
  const byEpoch = new Map(rows.map((r) => [r.epoch, r]));
  const out: EpochDuties[] = [];
  for (let e = lastEpoch - n + 1; e <= lastEpoch; e++) {
    const r = byEpoch.get(e);
    out.push({ epoch: e, done: r?.done ?? 0, total: r?.total ?? 0 });
  }
  return out;
}

/** Per-epoch sums for the daily trend (rows from ValidatorEpochPerformance or Epoch). */
export interface EpochSums {
  epoch_number: bigint;
  attestations_successful: bigint | null;
  attestations_missed: bigint | null;
  checkpoints_mined: bigint | null;
  checkpoints_missed: bigint | null;
  blocks_missed: bigint | null;
}

const num = (v: bigint | number | null | undefined) => Number(v ?? 0);

/**
 * Per-slot status → one duty mark. The node marks `checkpoint-valid` when the proposer built a valid
 * checkpoint that did not land for a reason it does not blame on the proposer (attesters short of
 * quorum, equivocation, no data) — neutral for the proposer, like in the node's own stats.
 */
export function dutyMark(status: string): DutyMark | null {
  switch (status) {
    case 'attestation-sent': return { kind: 'attestation', ok: true };
    case 'attestation-missed': return { kind: 'attestation', ok: false };
    case 'checkpoint-mined': return { kind: 'proposal', ok: true };
    case 'checkpoint-valid': return { kind: 'proposal', ok: true, neutral: true };
    case 'checkpoint-missed':
    case 'blocks-missed': return { kind: 'proposal', ok: false };
    default: return null;
  }
}

/** Daily attestation and proposal rates of the provider and the network. */
export function dailyTrend(timing: RollupTiming, own: EpochSums[], net: EpochSums[]): TrendPoint[] {
  type Acc = { as: number; am: number; cm: number; cx: number };
  // cx = proposer slots missed: checkpoint missed + blocks missed
  const add = (map: Map<string, Acc>, r: EpochSums) => {
    const day = isoDate(epochStart(timing, num(r.epoch_number)));
    const a = map.get(day) ?? { as: 0, am: 0, cm: 0, cx: 0 };
    a.as += num(r.attestations_successful); a.am += num(r.attestations_missed);
    a.cm += num(r.checkpoints_mined); a.cx += num(r.checkpoints_missed) + num(r.blocks_missed);
    map.set(day, a);
  };
  const o = new Map<string, Acc>(); own.forEach((r) => add(o, r));
  const w = new Map<string, Acc>(); net.forEach((r) => add(w, r));
  return Array.from(w.keys()).sort().map((date) => {
    const a = o.get(date); const b = w.get(date)!;
    return {
      date,
      attestationRate: a ? pct(a.as, a.as + a.am) : null,
      proposalRate: a ? pct(a.cm, a.cm + a.cx) : null,
      networkAttestationRate: pct(b.as, b.as + b.am),
      networkProposalRate: pct(b.cm, b.cm + b.cx),
    };
  });
}

