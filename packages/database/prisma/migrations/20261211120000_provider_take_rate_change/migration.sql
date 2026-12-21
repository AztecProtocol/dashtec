-- CreateTable
CREATE TABLE "ProviderTakeRateChange" (
    "id" VARCHAR(100) NOT NULL,
    "providerIdentifier" VARCHAR(78) NOT NULL,
    "fromTakeRate" INTEGER NOT NULL,
    "toTakeRate" INTEGER NOT NULL,
    "blockNumber" BIGINT NOT NULL,
    "logIndex" INTEGER NOT NULL,
    "txHash" CHAR(66) NOT NULL,
    "rollup_address" VARCHAR(42) NOT NULL DEFAULT '0x0000000000000000000000000000000000000000',

    CONSTRAINT "ProviderTakeRateChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProviderTakeRateChange_providerIdentifier_idx" ON "ProviderTakeRateChange"("providerIdentifier");

-- CreateIndex
CREATE INDEX "ProviderTakeRateChange_blockNumber_idx" ON "ProviderTakeRateChange"("blockNumber");
