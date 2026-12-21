import { encodeFunctionData, getAddress, parseAbi, type AbiFunction, type AbiParameter, type Hex } from 'viem';
import { ProposeABI, ProposeV6ABI } from '@dashtec/shared-types';
import { ProposeFirstRollupABI, ProposeV4ABI } from '../lib/proposeLegacyAbi';
import { blockChunks, classifyTransfers, decodeProposeHeader } from '../services/rollupHistory';

const ROLLUP = '0x1111111111111111111111111111111111111111';
const OTHER = '0x2222222222222222222222222222222222222222';
const MULTICALL = '0xca11bde05977b3631167028862be2a173976ca11';
const FORWARDER = '0x3333333333333333333333333333333333333333';
const COINBASE = getAddress('0xabcdef0123456789abcdef0123456789abcdef01'); // checksummed: mixed case

/** A zero value for any ABI type, so every propose() variant can be encoded without real data. */
function zero(p: AbiParameter): unknown {
  const t = p.type;
  if (t.endsWith(']')) return [];
  if (t === 'tuple') {
    const components = (p as { components: readonly AbiParameter[] }).components;
    return Object.fromEntries(components.map((c) => [c.name, zero(c)]));
  }
  if (t === 'address') return '0x0000000000000000000000000000000000000000';
  if (t === 'bool') return false;
  if (t === 'bytes' || t === 'string') return t === 'bytes' ? '0x' : '';
  if (t.startsWith('bytes')) return `0x${'00'.repeat(Number(t.slice(5)))}`;
  return 0n;
}

/** propose() calldata of one variant with only the header's coinbase and timestamp set. */
function proposeCall(fn: AbiFunction, coinbase: string, timestamp: bigint): Hex {
  const args = fn.inputs.map(zero) as unknown[];
  const first = args[0] as { header: Record<string, unknown> };
  first.header = { ...first.header, coinbase, timestamp };
  return encodeFunctionData({ abi: [fn], functionName: 'propose', args } as never);
}

const VARIANTS: Array<[string, AbiFunction]> = [
  ['first rollup', ProposeFirstRollupABI[0] as unknown as AbiFunction],
  ['V4', ProposeV4ABI[0] as unknown as AbiFunction],
  ['V5', ProposeABI as unknown as AbiFunction],
  ['V6', ProposeV6ABI as unknown as AbiFunction],
];

const AGGREGATE3 = parseAbi(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])']);
const FORWARD = parseAbi(['function multicall((address, address, bytes, uint256, uint256)[] calls)']);
const aggregate3 = (calls: Array<{ target: string; callData: Hex }>) =>
  encodeFunctionData({ abi: AGGREGATE3, functionName: 'aggregate3', args: [calls.map((c) => ({ target: c.target as Hex, allowFailure: false, callData: c.callData }))] });
const forward = (calls: Array<{ target: string; callData: Hex }>) =>
  encodeFunctionData({ abi: FORWARD, functionName: 'multicall', args: [calls.map((c) => [OTHER, c.target as Hex, c.callData, 0n, 0n] as const)] });
const vote = '0x9e63f61e' as Hex;

describe('decodeProposeHeader', () => {
  it.each(VARIANTS)('decodes a direct %s propose()', (_label, fn) => {
    expect(decodeProposeHeader(proposeCall(fn, COINBASE, 1234n), ROLLUP, ROLLUP)).toEqual({ coinbase: COINBASE.toLowerCase(), timestamp: 1234n });
  });

  it.each(VARIANTS)('finds a %s propose() to the rollup inside a Multicall3 batch with votes', (_label, fn) => {
    const input = aggregate3([
      { target: ROLLUP, callData: proposeCall(fn, COINBASE, 7n) },
      { target: OTHER, callData: vote },
    ]);
    expect(decodeProposeHeader(input, MULTICALL, ROLLUP)).toEqual({ coinbase: COINBASE.toLowerCase(), timestamp: 7n });
  });

  it('expands a forwarder batch that wraps a Multicall3 batch', () => {
    const inner = aggregate3([{ target: ROLLUP, callData: proposeCall(VARIANTS[3][1], COINBASE, 9n) }]);
    expect(decodeProposeHeader(forward([{ target: MULTICALL, callData: inner }]), FORWARDER, ROLLUP)).toEqual({
      coinbase: COINBASE.toLowerCase(),
      timestamp: 9n,
    });
  });

  it('ignores a propose() to another rollup and fails when none is to this one', () => {
    const input = aggregate3([{ target: OTHER, callData: proposeCall(VARIANTS[2][1], COINBASE, 1n) }]);
    expect(() => decodeProposeHeader(input, MULTICALL, ROLLUP)).toThrow('found 0');
  });

  it('fails on two propose() calls to the same rollup', () => {
    const call = proposeCall(VARIANTS[3][1], COINBASE, 1n);
    const input = aggregate3([{ target: ROLLUP, callData: call }, { target: ROLLUP, callData: call }]);
    expect(() => decodeProposeHeader(input, MULTICALL, ROLLUP)).toThrow('found 2');
  });
});

describe('classifyTransfers', () => {
  it('marks transfers to the GSE and in withdrawal and refund transactions, and keeps the rest as payouts', () => {
    const rows = classifyTransfers(
      [
        { transactionHash: '0xAA', recipient: OTHER },
        { transactionHash: '0xbb', recipient: OTHER },
        { transactionHash: '0xbb', recipient: FORWARDER },
        { transactionHash: '0xcc', recipient: OTHER },
      ],
      new Map([['0xaa', 'withdrawal'], ['0xbb', 'refund']]),
      FORWARDER,
    );
    expect(rows.map((r) => r.kind)).toEqual(['withdrawal', 'refund', 'stake', 'payout']);
  });
});

describe('blockChunks', () => {
  it('covers the range with chunks of at most the given size, both ends included', () => {
    expect(blockChunks(10n, 34n, 10n)).toEqual([
      { from: 10n, to: 19n },
      { from: 20n, to: 29n },
      { from: 30n, to: 34n },
    ]);
    expect(blockChunks(5n, 4n, 10n)).toEqual([]);
  });
});
