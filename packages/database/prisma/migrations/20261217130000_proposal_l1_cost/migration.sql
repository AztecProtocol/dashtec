-- CreateTable
CREATE TABLE "ProposalL1Cost" (
    "transaction_hash" CHAR(66) NOT NULL,
    "rollup_address" CHAR(42) NOT NULL,
    "block_number" BIGINT NOT NULL,
    "sender" CHAR(42) NOT NULL,
    "gas_used" BIGINT NOT NULL,
    "effective_gas_price" BIGINT NOT NULL,
    "blob_gas_used" BIGINT NOT NULL,
    "blob_gas_price" BIGINT NOT NULL,
    "fee_wei" DECIMAL(78,0) NOT NULL,

    CONSTRAINT "ProposalL1Cost_pkey" PRIMARY KEY ("transaction_hash")
);

-- CreateIndex
CREATE INDEX "ProposalL1Cost_rollup_address_block_number_idx" ON "ProposalL1Cost"("rollup_address", "block_number");

-- CreateIndex
CREATE INDEX "ProposalL1Cost_sender_idx" ON "ProposalL1Cost"("sender");
