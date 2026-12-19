import { decodeFunctionData, parseAbi, toEventSelector, toFunctionSelector, type Abi, type AbiFunction, type Hex } from 'viem';
import { ProposeABI, ProposeV6ABI } from '@dashtec/shared-types';
import { ProposeFirstRollupABI, ProposeV4ABI } from '../lib/proposeLegacyAbi';

/** propose() of every rollup version so far: each version changed ProposeArgs and so the selector. */
const PROPOSE_VARIANTS = ([ProposeV6ABI, ProposeABI, ProposeV4ABI[0], ProposeFirstRollupABI[0]] as unknown as AbiFunction[]).map((fn) => ({
  abi: [fn] as Abi,
  selector: toFunctionSelector(fn).toLowerCase(),
}));

/** Proposal events: L2BlockProposed on the first rollup, CheckpointProposed from V4 on. Topic 1 is the number. */
export const PROPOSAL_EVENTS = parseAbi([
  'event L2BlockProposed(uint256 indexed blockNumber, bytes32 indexed archive, bytes32[] versionedBlobHashes)',
  'event CheckpointProposed(uint256 indexed checkpointNumber, bytes32 indexed archive, bytes32[] versionedBlobHashes, bytes32 payloadDigest, bytes32 attestationsHash)',
]);

/** Rollup events whose transaction returns stake, not rewards: the same on every rollup version. */
export const STAKE_RETURN_EVENTS = parseAbi([
  'event WithdrawFinalized(address indexed attester, address indexed recipient, uint256 amount)',
  'event FailedDeposit(address indexed attester, address indexed withdrawer, (uint256 x, uint256 y) publicKeyInG1, (uint256 x0, uint256 x1, uint256 y0, uint256 y1) publicKeyInG2, (uint256 x, uint256 y) proofOfPossession)',
]);

export const ROLLUP_VIEWS_ABI = parseAbi([
  'function getProposerAt(uint256 timestamp) view returns (address)',
  'function getFeeAsset() view returns (address)',
  'function getGSE() view returns (address)',
  'function getPendingCheckpointNumber() view returns (uint256)',
  'function getPendingBlockNumber() view returns (uint256)',
]);

const WRAPPER_ABIS = [
  parseAbi(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])']),
  parseAbi(['function aggregate3Value((address target, bool allowFailure, uint256 value, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])']),
  parseAbi(['function aggregate((address target, bytes callData)[] calls) payable returns (uint256 blockNumber, bytes[] returnData)']),
  parseAbi(['function tryAggregate(bool requireSuccess, (address target, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])']),
];
/** A sequencer forwarder batch: (from, target, data, value, gas)[]. */
const FORWARDER_ABI = parseAbi(['function multicall((address, address, bytes, uint256, uint256)[] calls)']);
const MAX_WRAPPER_DEPTH = 3;

interface SubCall {
  target: string;
  callData: Hex;
}

/** The calls inside one wrapper level (a Multicall3 variant or a forwarder batch); null if input is no known wrapper. */
function unwrapOnce(input: Hex): SubCall[] | null {
  for (const abi of WRAPPER_ABIS) {
    try {
      const d = decodeFunctionData({ abi, data: input });
      const calls = (d.functionName === 'tryAggregate' ? d.args[1] : d.args[0]) as readonly { target: string; callData: Hex }[];
      return calls.map((c) => ({ target: c.target.toLowerCase(), callData: c.callData }));
    } catch {
      // not this wrapper
    }
  }
  try {
    const d = decodeFunctionData({ abi: FORWARDER_ABI, data: input });
    return d.args[0].map((c) => ({ target: c[1].toLowerCase(), callData: c[2] }));
  } catch {
    return null;
  }
}

/** Leaf calls of a transaction input, with wrappers expanded up to three levels deep. */
function leafCalls(input: Hex, target: string, depth = 0): SubCall[] {
  const inner = depth < MAX_WRAPPER_DEPTH ? unwrapOnce(input) : null;
  if (!inner) return [{ target, callData: input }];
  return inner.flatMap((c) => leafCalls(c.callData, c.target, depth + 1));
}

/**
 * Coinbase and timestamp from the header of the propose() call to `rollupAddress` in a transaction:
 * a direct call or one inside a Multicall3 or forwarder batch. Throws if there is not exactly one.
 */
export function decodeProposeHeader(input: Hex, to: string, rollupAddress: string): { coinbase: string; timestamp: bigint } {
  const rollup = rollupAddress.toLowerCase();
  const calls = leafCalls(input, to.toLowerCase()).filter((c) => c.target === rollup);
  const decoded = calls.flatMap((c) => {
    const variant = PROPOSE_VARIANTS.find((v) => v.selector === c.callData.slice(0, 10).toLowerCase());
    if (!variant) return [];
    const d = decodeFunctionData({ abi: variant.abi, data: c.callData });
    const header = (d.args as readonly [{ header: { coinbase: string; timestamp: bigint } }])[0].header;
    return [{ coinbase: header.coinbase.toLowerCase(), timestamp: header.timestamp }];
  });
  if (decoded.length !== 1) {
    throw new Error(`Expected one propose() call to ${rollup}, found ${decoded.length} (selector ${input.slice(0, 10)})`);
  }
  return decoded[0];
}

export type TransferKind = 'payout' | 'stake' | 'withdrawal' | 'refund';

const STAKE_RETURN_KINDS = new Map<string, TransferKind>(
  STAKE_RETURN_EVENTS.map((e) => [toEventSelector(e).toLowerCase(), e.name === 'WithdrawFinalized' ? 'withdrawal' : 'refund']),
);

/** What a transaction returned as stake, from the rollup's own events in its receipt; null if it returned none. */
export function stakeReturnKind(logs: ReadonlyArray<{ address: string; topics: readonly string[] }>, rollup: string): TransferKind | null {
  const kinds = logs
    .filter((l) => l.address.toLowerCase() === rollup.toLowerCase())
    .map((l) => STAKE_RETURN_KINDS.get(l.topics[0]?.toLowerCase() ?? ''));
  return kinds.includes('withdrawal') ? 'withdrawal' : kinds.includes('refund') ? 'refund' : null;
}

/** Adds to each fee asset transfer its kind: "stake" when it goes to the GSE, else the kind of its transaction. */
export function classifyTransfers<T extends { transactionHash: string; recipient: string }>(
  transfers: T[],
  kindByTx: ReadonlyMap<string, TransferKind>,
  gse: string,
): Array<T & { kind: TransferKind }> {
  return transfers.map((t) => ({ ...t, kind: t.recipient === gse ? 'stake' : (kindByTx.get(t.transactionHash.toLowerCase()) ?? 'payout') }));
}

/**
 * Index of the first number more than one above the number before it (`last` for the first one; 0 at the
 * start of a rollup); null if there is none.
 */
export function findNumberGap(last: bigint, numbers: bigint[]): number | null {
  let previous = last;
  for (const [i, n] of numbers.entries()) {
    if (n > previous + 1n) return i;
    previous = n;
  }
  return null;
}

/** Block ranges of at most `size` blocks from `from` to `to`, both included. */
export function blockChunks(from: bigint, to: bigint, size: bigint): Array<{ from: bigint; to: bigint }> {
  const out: Array<{ from: bigint; to: bigint }> = [];
  for (let start = from; start <= to; start += size) out.push({ from: start, to: start + size - 1n < to ? start + size - 1n : to });
  return out;
}
