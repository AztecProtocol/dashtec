-- CreateTable
CREATE TABLE "RollupCheckpointProposer" (
    "rollup_address" CHAR(42) NOT NULL,
    "checkpoint_number" BIGINT NOT NULL,
    "block_number" BIGINT NOT NULL,
    "log_index" INTEGER NOT NULL,
    "transaction_hash" CHAR(66) NOT NULL,
    "coinbase" CHAR(42),
    "proposer" CHAR(42) NOT NULL,

    CONSTRAINT "RollupCheckpointProposer_pkey" PRIMARY KEY ("rollup_address","transaction_hash","log_index")
);

-- CreateTable
CREATE TABLE "RollupRewardTransfer" (
    "transaction_hash" CHAR(66) NOT NULL,
    "log_index" INTEGER NOT NULL,
    "rollup_address" CHAR(42) NOT NULL,
    "recipient_address" CHAR(42) NOT NULL,
    "amount" DECIMAL(78,0) NOT NULL,
    "block_number" BIGINT NOT NULL,
    "kind" VARCHAR(16) NOT NULL,

    CONSTRAINT "RollupRewardTransfer_pkey" PRIMARY KEY ("transaction_hash","log_index")
);

-- CreateTable
CREATE TABLE "RollupHistoryCursor" (
    "rollup_address" CHAR(42) NOT NULL,
    "stream" VARCHAR(16) NOT NULL,
    "block_number" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RollupHistoryCursor_pkey" PRIMARY KEY ("rollup_address","stream")
);

-- CreateIndex
CREATE INDEX "RollupCheckpointProposer_proposer_idx" ON "RollupCheckpointProposer"("proposer");

-- CreateIndex
CREATE INDEX "RollupCheckpointProposer_rollup_address_checkpoint_number_idx" ON "RollupCheckpointProposer"("rollup_address", "checkpoint_number");

-- CreateIndex
CREATE INDEX "RollupCheckpointProposer_rollup_address_block_number_log_in_idx" ON "RollupCheckpointProposer"("rollup_address", "block_number", "log_index");

-- CreateIndex
CREATE INDEX "RollupRewardTransfer_rollup_address_recipient_address_idx" ON "RollupRewardTransfer"("rollup_address", "recipient_address");
