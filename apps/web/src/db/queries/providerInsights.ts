import { Prisma } from '@dashtec/database';
import { VALIDATOR_STATUS } from '@/utils/constants';

/**
 * Queries for the provider view (window performance, recent epochs, trend, slashes).
 * All addresses in these tables are stored lowercase, so the joins do not need LOWER().
 * Epoch numbers are per rollup; callers pass one rollup address and an epoch range.
 */

export interface ProviderSumsRow {
  providerIdentifier: string;
  attestations_successful: bigint | null;
  attestations_missed: bigint | null;
  checkpoints_mined: bigint | null;
  checkpoints_missed: bigint | null;
  blocks_missed: bigint | null;
}

/** Window sums per provider. `providerIds` = null for every provider. */
export function createProviderWindowSumsQuery(
  rollupAddress: string,
  fromEpoch: number,
  toEpoch: number,
  providerIds: string[] | null,
): Prisma.Sql {
  const providerFilter = providerIds
    ? Prisma.sql`AND mpvl."providerIdentifier" = ANY(${providerIds}::varchar[])`
    : Prisma.empty;
  return Prisma.sql`
    SELECT
      mpvl."providerIdentifier",
      SUM(v.attestations_successful) AS attestations_successful,
      SUM(v.attestations_missed)     AS attestations_missed,
      SUM(v.checkpoints_mined)       AS checkpoints_mined,
      SUM(v.checkpoints_missed)      AS checkpoints_missed,
      SUM(v.blocks_missed)           AS blocks_missed
    FROM "ValidatorEpochPerformance" v
    JOIN "MaterializerProviderValidatorList" mpvl ON mpvl."attesterAddress" = v.validator_address
    WHERE v.rollup_address = ${rollupAddress}
      AND v.epoch_number BETWEEN ${fromEpoch} AND ${toEpoch}
      ${providerFilter}
    GROUP BY mpvl."providerIdentifier"
  `;
}

export interface NetworkSumsRow {
  epochs: bigint;
  attestations_successful: bigint | null;
  attestations_missed: bigint | null;
  checkpoints_mined: bigint | null;
  checkpoints_missed: bigint | null;
  blocks_missed: bigint | null;
}

/** Network sums for the window, from the Epoch totals (same numbers as summing every validator). */
export function createNetworkWindowSumsQuery(rollupAddress: string, fromEpoch: number, toEpoch: number): Prisma.Sql {
  return Prisma.sql`
    SELECT
      COUNT(*)                            AS epochs,
      SUM(total_attestations_successful)  AS attestations_successful,
      SUM(total_attestations_missed)      AS attestations_missed,
      SUM(total_checkpoints_mined)        AS checkpoints_mined,
      SUM(total_checkpoints_missed)       AS checkpoints_missed,
      SUM(total_blocks_missed)            AS blocks_missed
    FROM "Epoch"
    WHERE rollup_address = ${rollupAddress}
      AND epoch_number BETWEEN ${fromEpoch} AND ${toEpoch}
  `;
}

/** Epoch numbers that have data in the range (for the coverage note). */
export function createPresentEpochsQuery(rollupAddress: string, fromEpoch: number, toEpoch: number): Prisma.Sql {
  return Prisma.sql`
    SELECT epoch_number FROM "Epoch"
    WHERE rollup_address = ${rollupAddress}
      AND epoch_number BETWEEN ${fromEpoch} AND ${toEpoch}
  `;
}

export function createLatestEpochQuery(rollupAddress: string): Prisma.Sql {
  return Prisma.sql`SELECT MAX(epoch_number) AS epoch, MIN(epoch_number) AS first FROM "Epoch" WHERE rollup_address = ${rollupAddress}`;
}

export interface ProviderEpochRow {
  providerIdentifier: string;
  epoch_number: bigint;
  done: bigint;
  total: bigint;
}

/** Duties per provider and epoch (attestations + proposer duties) for the recent-duties strip. */
export function createProviderRecentEpochsQuery(
  rollupAddress: string,
  fromEpoch: number,
  toEpoch: number,
  providerIds: string[],
): Prisma.Sql {
  return Prisma.sql`
    SELECT
      mpvl."providerIdentifier",
      v.epoch_number,
      SUM(v.attestations_successful + v.checkpoints_mined) AS done,
      SUM(v.attestations_successful + v.attestations_missed + v.checkpoints_mined + v.checkpoints_missed + v.blocks_missed) AS total
    FROM "ValidatorEpochPerformance" v
    JOIN "MaterializerProviderValidatorList" mpvl ON mpvl."attesterAddress" = v.validator_address
    WHERE v.rollup_address = ${rollupAddress}
      AND v.epoch_number BETWEEN ${fromEpoch} AND ${toEpoch}
      AND mpvl."providerIdentifier" = ANY(${providerIds}::varchar[])
    GROUP BY mpvl."providerIdentifier", v.epoch_number
  `;
}

export interface ProviderSlashRow {
  providerIdentifier: string;
  rollup_address: string;
  attester_address: string;
  amount: Prisma.Decimal;
  transaction_hash: string;
  slashed_date: Date | null;
}

/**
 * Slashing events of providers' sequencers since a time (window) or all time, on every rollup:
 * a slash cuts the sequencer's stake whichever rollup it happens on.
 */
export function createProviderSlashesQuery(providerIds: string[] | null, since: Date | null): Prisma.Sql {
  const providerFilter = providerIds
    ? Prisma.sql`AND mpvl."providerIdentifier" = ANY(${providerIds}::varchar[])`
    : Prisma.empty;
  const sinceFilter = since ? Prisma.sql`AND s.slashed_date >= ${since}` : Prisma.empty;
  return Prisma.sql`
    SELECT mpvl."providerIdentifier", s.rollup_address, s.attester_address, s.amount, s.transaction_hash, s.slashed_date
    FROM "SlashSlashed" s
    JOIN "MaterializerProviderValidatorList" mpvl ON mpvl."attesterAddress" = s.attester_address
    WHERE TRUE
      ${providerFilter}
      ${sinceFilter}
    ORDER BY s.slashed_date DESC NULLS LAST
  `;
}

export interface EpochSumsRow {
  epoch_number: bigint;
  attestations_successful: bigint | null;
  attestations_missed: bigint | null;
  checkpoints_mined: bigint | null;
  checkpoints_missed: bigint | null;
  blocks_missed: bigint | null;
}

/** Per-epoch sums of one provider (for the daily trend). */
export function createProviderEpochSumsQuery(
  rollupAddress: string,
  fromEpoch: number,
  toEpoch: number,
  providerId: string,
): Prisma.Sql {
  return Prisma.sql`
    SELECT
      v.epoch_number,
      SUM(v.attestations_successful) AS attestations_successful,
      SUM(v.attestations_missed)     AS attestations_missed,
      SUM(v.checkpoints_mined)       AS checkpoints_mined,
      SUM(v.checkpoints_missed)      AS checkpoints_missed,
      SUM(v.blocks_missed)           AS blocks_missed
    FROM "ValidatorEpochPerformance" v
    JOIN "MaterializerProviderValidatorList" mpvl ON mpvl."attesterAddress" = v.validator_address
    WHERE v.rollup_address = ${rollupAddress}
      AND v.epoch_number BETWEEN ${fromEpoch} AND ${toEpoch}
      AND mpvl."providerIdentifier" = ${providerId}
    GROUP BY v.epoch_number
  `;
}

/** Network per-epoch sums (for the daily trend). */
export function createNetworkEpochSumsQuery(rollupAddress: string, fromEpoch: number, toEpoch: number): Prisma.Sql {
  return Prisma.sql`
    SELECT
      epoch_number,
      total_attestations_successful AS attestations_successful,
      total_attestations_missed     AS attestations_missed,
      total_checkpoints_mined       AS checkpoints_mined,
      total_checkpoints_missed      AS checkpoints_missed,
      total_blocks_missed           AS blocks_missed
    FROM "Epoch"
    WHERE rollup_address = ${rollupAddress}
      AND epoch_number BETWEEN ${fromEpoch} AND ${toEpoch}
  `;
}

export interface SequencerSumsRow extends Omit<ProviderSumsRow, 'providerIdentifier'> {
  validator_address: string;
}

/** Window sums per sequencer of one provider. */
export function createSequencerWindowSumsQuery(
  rollupAddress: string,
  fromEpoch: number,
  toEpoch: number,
  attesters: string[],
): Prisma.Sql {
  return Prisma.sql`
    SELECT
      validator_address,
      SUM(attestations_successful) AS attestations_successful,
      SUM(attestations_missed)     AS attestations_missed,
      SUM(checkpoints_mined)       AS checkpoints_mined,
      SUM(checkpoints_missed)      AS checkpoints_missed,
      SUM(blocks_missed)           AS blocks_missed
    FROM "ValidatorEpochPerformance"
    WHERE rollup_address = ${rollupAddress}
      AND epoch_number BETWEEN ${fromEpoch} AND ${toEpoch}
      AND validator_address = ANY(${attesters}::varchar[])
    GROUP BY validator_address
  `;
}

export interface SequencerDutyRow {
  validator_address: string;
  slot_number: bigint;
  status: string;
}

/**
 * Last `perSequencer` duties of each sequencer (per-slot statuses), newest first.
 * One index scan per sequencer (index validator_address, rollup_address, slot_number DESC),
 * so a sequencer whose last committee duty is long ago still gets its duties.
 */
export function createSequencerRecentDutiesQuery(rollupAddress: string, attesters: string[], perSequencer: number): Prisma.Sql {
  return Prisma.sql`
    SELECT a.addr AS validator_address, d.slot_number, d.status
    FROM unnest(${attesters}::varchar[]) AS a(addr)
    CROSS JOIN LATERAL (
      SELECT va.slot_number, va.status
      FROM "ValidatorAttestation" va
      WHERE va.validator_address = a.addr
        AND va.rollup_address = ${rollupAddress}
      ORDER BY va.slot_number DESC
      LIMIT ${perSequencer}
    ) d
  `;
}

export interface SplitRow {
  attesterAddress: string;
  coinbaseSplitContractAddress: string;
}

/** Split contract per sequencer (latest stake event of each attester). */
export function createSplitContractsQuery(providerId: string): Prisma.Sql {
  return Prisma.sql`
    SELECT DISTINCT ON ("attesterAddress") "attesterAddress", "coinbaseSplitContractAddress"
    FROM "StakedWithProvider"
    WHERE "providerIdentifier" = ${providerId}
    ORDER BY "attesterAddress", "blockNumber" DESC
  `;
}

export interface StatusCountRow {
  status: string;
  n: bigint;
  joined: bigint;
  left: bigint;
}

/**
 * Sequencer status counts of one provider, plus activations and exits since `since`. An exit is a started
 * withdrawal, or an ejection: a sequencer that is a zombie now and was slashed in that time.
 */
export function createProviderStatusCountsQuery(providerId: string, since: Date): Prisma.Sql {
  return Prisma.sql`
    SELECT v.status,
           COUNT(*) AS n,
           COUNT(*) FILTER (WHERE v.activation_date >= ${since}) AS joined,
           COUNT(*) FILTER (WHERE w.address IS NOT NULL OR (v.status = ${VALIDATOR_STATUS.ZOMBIE} AND s.address IS NOT NULL)) AS left
    FROM "MaterializerProviderValidatorList" mpvl
    JOIN "Validator" v ON v.address = mpvl."attesterAddress"
    LEFT JOIN (
      SELECT DISTINCT attester_address AS address FROM "MaterializedValidatorWithdrawInitiated"
      WHERE "timestamp" >= ${Math.floor(since.getTime() / 1000)}
    ) w ON w.address = v.address
    LEFT JOIN (
      SELECT DISTINCT attester_address AS address FROM "SlashSlashed" WHERE slashed_date >= ${since}
    ) s ON s.address = v.address
    WHERE mpvl."providerIdentifier" = ${providerId}
    GROUP BY v.status
  `;
}

export interface ValidatorRollupRow {
  address: string;
  rollup_address: string;
}

/** The rollup each sequencer is on (its status and exit come from that rollup). */
export function createValidatorRollupsQuery(addresses: string[]): Prisma.Sql {
  return Prisma.sql`SELECT address, rollup_address FROM "Validator" WHERE address = ANY(${addresses}::varchar[])`;
}
