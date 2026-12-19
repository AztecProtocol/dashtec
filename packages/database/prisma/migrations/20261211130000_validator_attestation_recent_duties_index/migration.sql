-- CreateIndex
-- CONCURRENTLY: ValidatorAttestation is large (~8M rows, index ~1 GB) and written continuously by the
-- indexer; a plain CREATE INDEX would block those writes while it builds. CONCURRENTLY cannot run in a
-- transaction, so this file holds this one statement only.
-- No IF NOT EXISTS: an interrupted build leaves an INVALID index with this name, and a retry must fail on it
-- instead of skipping it. Drop that index first (DROP INDEX CONCURRENTLY), then deploy again.
CREATE INDEX CONCURRENTLY "ValidatorAttestation_validator_address_rollup_address_slot__idx" ON "ValidatorAttestation"("validator_address", "rollup_address", "slot_number" DESC);
