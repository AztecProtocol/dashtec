import { proposalL1CostFromReceipt } from '../services/proposalL1Cost';

const base = {
  transactionHash: `0x${'AB'.repeat(32)}` as `0x${string}`,
  blockNumber: 100n,
  from: '0x1111111111111111111111111111111111111111' as `0x${string}`,
  gasUsed: 300_000n,
  effectiveGasPrice: 2_000_000_000n,
};

describe('proposalL1CostFromReceipt', () => {
  it('adds execution gas and blob gas', () => {
    const row = proposalL1CostFromReceipt(
      { ...base, blobGasUsed: 131_072n, blobGasPrice: 5n },
      '0x2222222222222222222222222222222222222222',
    );
    expect(row.fee_wei).toBe((300_000n * 2_000_000_000n + 131_072n * 5n).toString());
    expect(row.blob_gas_used).toBe(131_072n);
    expect(row.blob_gas_price).toBe(5n);
  });

  it('counts a receipt without blobs as zero blob gas', () => {
    const row = proposalL1CostFromReceipt(
      { ...base, blobGasUsed: undefined, blobGasPrice: undefined },
      '0x2222222222222222222222222222222222222222',
    );
    expect(row.fee_wei).toBe((300_000n * 2_000_000_000n).toString());
    expect(row.blob_gas_used).toBe(0n);
  });

  it('stores hashes and addresses in lowercase', () => {
    const row = proposalL1CostFromReceipt(
      { ...base, blobGasUsed: 0n, blobGasPrice: 0n },
      '0xAbCdEf0000000000000000000000000000000000',
    );
    expect(row.transaction_hash).toBe(`0x${'ab'.repeat(32)}`);
    expect(row.rollup_address).toBe('0xabcdef0000000000000000000000000000000000');
    expect(row.sender).toBe(base.from);
  });
});
