import type { TransactionReceipt } from 'viem';

export interface ProposalL1CostRow {
  transaction_hash: string;
  rollup_address: string;
  block_number: bigint;
  sender: string;
  gas_used: bigint;
  effective_gas_price: bigint;
  blob_gas_used: bigint;
  blob_gas_price: bigint;
  fee_wei: string;
}

/**
 * What the sender paid for a proposal transaction: execution gas at the effective price
 * plus blob gas at the blob base fee. Receipts without blobs count blob gas as zero.
 */
export function proposalL1CostFromReceipt(
  receipt: Pick<TransactionReceipt, 'transactionHash' | 'blockNumber' | 'from' | 'gasUsed' | 'effectiveGasPrice' | 'blobGasUsed' | 'blobGasPrice'>,
  rollupAddress: string,
): ProposalL1CostRow {
  const blobGasUsed = receipt.blobGasUsed ?? 0n;
  const blobGasPrice = receipt.blobGasPrice ?? 0n;
  const fee = receipt.gasUsed * receipt.effectiveGasPrice + blobGasUsed * blobGasPrice;
  return {
    transaction_hash: receipt.transactionHash.toLowerCase(),
    rollup_address: rollupAddress.toLowerCase(),
    block_number: receipt.blockNumber,
    sender: receipt.from.toLowerCase(),
    gas_used: receipt.gasUsed,
    effective_gas_price: receipt.effectiveGasPrice,
    blob_gas_used: blobGasUsed,
    blob_gas_price: blobGasPrice,
    fee_wei: fee.toString(),
  };
}
