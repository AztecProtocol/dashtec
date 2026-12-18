-- CreateTable
CREATE TABLE "RollupAssetTransfer" (
    "id" TEXT NOT NULL,
    "rollup_address" CHAR(42) NOT NULL,
    "recipient_address" CHAR(42) NOT NULL,
    "token_address" CHAR(42) NOT NULL,
    "amount" DECIMAL(78,0) NOT NULL,
    "block_number" BIGINT NOT NULL,
    "log_index" INTEGER NOT NULL,
    "transaction_hash" CHAR(66) NOT NULL,
    "timestamp" BIGINT NOT NULL,

    CONSTRAINT "RollupAssetTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RollupAssetTransfer_recipient_address_idx" ON "RollupAssetTransfer"("recipient_address");

-- CreateIndex
CREATE INDEX "RollupAssetTransfer_rollup_address_block_number_idx" ON "RollupAssetTransfer"("rollup_address", "block_number");

-- CreateIndex
CREATE UNIQUE INDEX "RollupAssetTransfer_transaction_hash_log_index_key" ON "RollupAssetTransfer"("transaction_hash", "log_index");
