import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeFunctionData, type Hex } from 'viem';
import { Multicall3ABI, ProposeABI, ProposeV6ABI } from '@dashtec/shared-types/abis';
import { decodeProposeHeader } from '../src/lib/propose-decoder';

const ROLLUP = '0x1111111111111111111111111111111111111111';
const OTHER = '0x2222222222222222222222222222222222222222';
const COINBASE = '0xabcdef0123456789abcdef0123456789abcdef01';
const ZERO32 = `0x${'00'.repeat(32)}` as Hex;

function header(slotNumber: bigint, coinbase: string, v6: boolean) {
  return {
    lastArchiveRoot: ZERO32,
    blockHeadersHash: ZERO32,
    blobsHash: ZERO32,
    ...(v6 ? { inboxRollingHash: ZERO32 } : { inHash: ZERO32 }),
    outHash: ZERO32,
    slotNumber,
    timestamp: 1n,
    coinbase,
    feeRecipient: ZERO32,
    gasFees: { feePerDaGas: 1n, feePerL2Gas: 1n },
    totalManaUsed: 1n,
    accumulatedFees: 1n,
  };
}

function proposeCall(slotNumber: bigint, coinbase: string, v6: boolean): Hex {
  const args = {
    archive: ZERO32,
    oracleInput: { feeAssetPriceModifier: 0n },
    header: header(slotNumber, coinbase, v6),
    ...(v6 ? { bucketHint: 0n } : {}),
  };
  return encodeFunctionData({
    abi: [v6 ? ProposeV6ABI : ProposeABI],
    functionName: 'propose',
    args: [
      args,
      { signatureIndices: '0x', signaturesOrAddresses: '0x' },
      [],
      { v: 27, r: ZERO32, s: ZERO32 },
      '0x',
    ],
  } as never);
}

function multicall(calls: { target: string; callData: Hex }[]): Hex {
  return encodeFunctionData({
    abi: Multicall3ABI,
    functionName: 'aggregate3',
    args: [calls.map((c) => ({ ...c, allowFailure: false }))],
  } as never);
}

test('decodes a direct V5 propose()', () => {
  const result = decodeProposeHeader(proposeCall(42n, COINBASE, false), ROLLUP);
  assert.deepEqual(result, { slotNumber: 42n, coinbase: COINBASE.toLowerCase() });
});

test('decodes a direct V6 propose() with bucketHint', () => {
  const result = decodeProposeHeader(proposeCall(77n, COINBASE, true), ROLLUP);
  assert.deepEqual(result, { slotNumber: 77n, coinbase: COINBASE.toLowerCase() });
});

test('decodes a V6 propose() inside a Multicall3 batch', () => {
  const input = multicall([
    { target: OTHER, callData: '0xdeadbeef' },
    { target: ROLLUP, callData: proposeCall(9n, COINBASE, true) },
  ]);
  assert.deepEqual(decodeProposeHeader(input, ROLLUP), { slotNumber: 9n, coinbase: COINBASE.toLowerCase() });
});

test('prefers the call to the emitting rollup in a batch', () => {
  const input = multicall([
    { target: OTHER, callData: proposeCall(1n, OTHER, false) },
    { target: ROLLUP, callData: proposeCall(2n, COINBASE, true) },
  ]);
  assert.deepEqual(decodeProposeHeader(input, ROLLUP), { slotNumber: 2n, coinbase: COINBASE.toLowerCase() });
});

test('returns null when no propose() call is present', () => {
  assert.equal(decodeProposeHeader('0xdeadbeef', ROLLUP), null);
  assert.equal(decodeProposeHeader(multicall([{ target: ROLLUP, callData: '0xdeadbeef' }]), ROLLUP), null);
});
