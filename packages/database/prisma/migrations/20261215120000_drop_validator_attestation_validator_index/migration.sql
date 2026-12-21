-- DropIndex
-- The composite index (validator_address, rollup_address, slot_number DESC) starts with validator_address,
-- so it serves every query the single-column index served. CONCURRENTLY: no lock on the busy table;
-- it cannot run in a transaction, so this file holds this one statement only.
DROP INDEX CONCURRENTLY IF EXISTS "ValidatorAttestation_validator_address_idx";
