import { Prisma } from '@dashtec/database';
import { CHECKPOINT_MINED, CHECKPOINT_PROPOSED } from '@dashtec/shared-types';

/**
 * Queries for a provider's rewards and L1 gas on one rollup.
 * A sequencer's proposals are the slots where its attestation status is checkpoint-mined or
 * checkpoint-proposed; L2BlockProposed gives the coinbase and the L1 transaction of each slot.
 * Addresses are stored lowercase.
 */

const PROPOSER_STATUSES = [CHECKPOINT_MINED, CHECKPOINT_PROPOSED];
const SLOTS_PER_EPOCH = 32;

/**
 * Proposer slots of the sequencers in `attesters` (a subquery with one `addr` column).
 * ValidatorAttestation is too large to filter by status: the epochs with a proposer duty come from
 * ValidatorEpochPerformance (one row per sequencer and epoch), then the index on
 * (validator_address, rollup_address, slot_number) finds the slots inside those epochs only.
 */
function proposerSlots(rollupAddress: string, attesters: Prisma.Sql, epochRange?: { from: number; to: number }): Prisma.Sql {
  const inRange = epochRange ? Prisma.sql`AND e.epoch_number BETWEEN ${epochRange.from} AND ${epochRange.to}` : Prisma.empty;
  return Prisma.sql`
    SELECT e.validator_address, va.slot_number
    FROM "ValidatorEpochPerformance" e
    JOIN (${attesters}) a ON a.addr = e.validator_address
    CROSS JOIN LATERAL (
      SELECT v.slot_number
      FROM "ValidatorAttestation" v
      WHERE v.validator_address = e.validator_address
        AND v.rollup_address = ${rollupAddress}
        AND v.slot_number BETWEEN e.epoch_number * ${SLOTS_PER_EPOCH} AND e.epoch_number * ${SLOTS_PER_EPOCH} + ${SLOTS_PER_EPOCH - 1}
        AND v.status = ANY(${PROPOSER_STATUSES}::varchar[])
    ) va
    WHERE e.rollup_address = ${rollupAddress}
      AND (e.checkpoints_mined + e.checkpoints_missed + e.blocks_missed + e.checkpoints_proposed) > 0
      ${inRange}
  `;
}

/** Every key ever added to the provider, so sequencers that have since left still count. */
const everyKey = (providerId: string) =>
  Prisma.sql`SELECT DISTINCT "attesterAddress"::varchar AS addr FROM "ProviderAttester" WHERE "providerIdentifier" = ${providerId}`;

export interface CoinbaseProposalRow {
  coinbase: string;
  block_number: bigint;
  log_index: number;
}

/**
 * Every proposal of the provider's sequencers on the rollup, with its coinbase and L1 block: each key
 * ever added to the provider, so sequencers that have since left still count.
 */
export function createProposalCoinbasesQuery(rollupAddress: string, providerId: string): Prisma.Sql {
  return Prisma.sql`
    SELECT DISTINCT p.id, p.coinbase, p.block_number, p.log_index
    FROM (${proposerSlots(rollupAddress, everyKey(providerId))}) s
    JOIN "L2BlockProposed" p
      ON p.rollup_address = ${rollupAddress}
     AND p.slot_number = s.slot_number
  `;
}

export interface ClaimedRow {
  coinbase: string;
  claimed: Prisma.Decimal | null;
}

/**
 * Fee asset the rollup sent to each of the given coinbases up to an L1 block: their claimed rewards.
 * Transfers in a withdrawal-finalize or failed-deposit transaction return stake, not rewards, and are
 * left out. A coinbase that is also a prover address has its prover rewards counted here too.
 */
export function createClaimedRewardsQuery(rollupAddress: string, coinbases: string[], upToBlock: bigint): Prisma.Sql {
  return Prisma.sql`
    SELECT t.recipient_address AS coinbase, SUM(t.amount) AS claimed
    FROM "RollupAssetTransfer" t
    WHERE t.rollup_address = ${rollupAddress}
      AND t.recipient_address = ANY(${coinbases}::varchar[])
      AND t.block_number <= ${upToBlock}
      AND NOT EXISTS (
        SELECT 1 FROM "MaterializedValidatorWithdrawFinalized" w
        WHERE w.transaction_hash = t.transaction_hash
      )
      AND NOT EXISTS (
        SELECT 1 FROM "MaterializedValidatorFailedDeposit" f
        WHERE f.transaction_hash = t.transaction_hash
      )
    GROUP BY t.recipient_address
  `;
}

export interface SplitCoinbaseRow {
  split: string;
  provider_identifier: string;
  created_block: bigint;
  created_log_index: number;
}

/**
 * The coinbases that are delegation split contracts, each with the provider and position of its first
 * stake. A split's rate is fixed at creation: the provider's rate at that position.
 */
export function createSplitCoinbasesQuery(coinbases: string[]): Prisma.Sql {
  return Prisma.sql`
    SELECT DISTINCT ON (s."coinbaseSplitContractAddress")
           s."coinbaseSplitContractAddress" AS split,
           s."providerIdentifier"           AS provider_identifier,
           s."blockNumber"                  AS created_block,
           s."logIndex"                     AS created_log_index
    FROM "StakedWithProvider" s
    WHERE s."coinbaseSplitContractAddress" = ANY(${coinbases}::bpchar[])
    ORDER BY s."coinbaseSplitContractAddress", s."blockNumber", s."logIndex"
  `;
}

export interface SequencerGasRow {
  validator_address: string;
  proposals: bigint;
  fee_wei: Prisma.Decimal | null;
}

/**
 * L1 cost per sequencer (every key ever added to the provider) of the proposal transactions in an epoch range. Only transactions with a
 * cost row count, so a collector that is still catching up does not lower the averages.
 */
export function createSequencerL1GasQuery(rollupAddress: string, fromEpoch: number, toEpoch: number, providerId: string): Prisma.Sql {
  return Prisma.sql`
    SELECT tx.validator_address,
           COUNT(*)       AS proposals,
           SUM(c.fee_wei) AS fee_wei
    FROM (
      SELECT DISTINCT s.validator_address, p.transaction_hash
      FROM (${proposerSlots(rollupAddress, everyKey(providerId), { from: fromEpoch, to: toEpoch })}) s
      JOIN "L2BlockProposed" p
        ON p.rollup_address = ${rollupAddress}
       AND p.slot_number = s.slot_number
    ) tx
    JOIN "ProposalL1Cost" c ON c.transaction_hash = tx.transaction_hash
    GROUP BY tx.validator_address
  `;
}

export interface AllRollupProposalRow {
  rollup_address: string;
  /** null: the collector could not read the coinbase from the propose() input */
  coinbase: string | null;
  block_number: bigint;
  log_index: number;
}

/**
 * Every proposal of the provider's keys on every rollup since the first one, from the reward history
 * collector (proposer = getProposerAt of the slot). Each key ever added to the provider counts.
 * Pruned proposals earned nothing and are left out: the rollup went back below their checkpoint number,
 * so the number was proposed again later, or it is above the number of the rollup's last proposal.
 */
export function createAllRollupProposalsQuery(providerId: string): Prisma.Sql {
  return Prisma.sql`
    SELECT p.rollup_address, p.coinbase, p.block_number, p.log_index
    FROM "RollupCheckpointProposer" p
    WHERE p.proposer IN (
      SELECT DISTINCT "attesterAddress"::bpchar FROM "ProviderAttester" WHERE "providerIdentifier" = ${providerId}
    )
      AND NOT EXISTS (
        SELECT 1 FROM "RollupCheckpointProposer" again
        WHERE again.rollup_address = p.rollup_address
          AND again.checkpoint_number = p.checkpoint_number
          AND (again.block_number, again.log_index) > (p.block_number, p.log_index)
      )
      AND p.checkpoint_number <= (
        SELECT last.checkpoint_number FROM "RollupCheckpointProposer" last
        WHERE last.rollup_address = p.rollup_address
        ORDER BY last.block_number DESC, last.log_index DESC
        LIMIT 1
      )
  `;
}

export interface AllRollupPayoutRow {
  rollup_address: string;
  coinbase: string;
  paid: Prisma.Decimal | null;
}

/** Payouts (not stake returns) each rollup sent to the given coinbases up to its own L1 block, per rollup and coinbase. */
export function createAllRollupPayoutsQuery(coinbases: string[], upTo: Array<{ rollup: string; block: bigint }>): Prisma.Sql {
  return Prisma.sql`
    SELECT t.rollup_address, t.recipient_address AS coinbase, SUM(t.amount) AS paid
    FROM "RollupRewardTransfer" t
    JOIN unnest(${upTo.map((u) => u.rollup)}::bpchar[], ${upTo.map((u) => u.block)}::bigint[]) AS u(rollup_address, block_number)
      ON u.rollup_address = t.rollup_address
     AND t.block_number <= u.block_number
    WHERE t.kind = 'payout'
      AND t.recipient_address = ANY(${coinbases}::bpchar[])
    GROUP BY t.rollup_address, t.recipient_address
  `;
}
