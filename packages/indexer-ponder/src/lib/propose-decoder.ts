import { decodeFunctionData, toFunctionSelector, type Hex } from 'viem';
import { Multicall3ABI, ProposeABI, ProposeV6ABI } from '@dashtec/shared-types/abis';
import { normalizeAddress } from '@dashtec/shared-utils';

/**
 * propose() variants, newest first. V6 added `bucketHint` to ProposeArgs, which changes the selector,
 * so each rollup version needs its own ABI entry.
 */
const PROPOSE_VARIANTS = [ProposeV6ABI, ProposeABI].map((abi) => ({
  abi: [abi],
  selector: toFunctionSelector(abi).toLowerCase(),
}));

const AGGREGATE3_SELECTOR = toFunctionSelector(
  Multicall3ABI.find((item) => item.type === 'function' && item.name === 'aggregate3')!,
).toLowerCase();

export interface DecodedPropose {
  slotNumber: bigint;
  coinbase: string;
}

function decodeProposeCall(callData: Hex): DecodedPropose | null {
  const selector = callData.slice(0, 10).toLowerCase();
  const variant = PROPOSE_VARIANTS.find((v) => v.selector === selector);
  if (!variant) return null;

  const { args } = decodeFunctionData({ abi: variant.abi, data: callData });
  const header = (args[0] as { header: { slotNumber: bigint; coinbase: string } }).header;
  return { slotNumber: header.slotNumber, coinbase: normalizeAddress(header.coinbase) };
}

/**
 * Reads slot number and coinbase from the header of a propose() call.
 * Accepts a direct call or a Multicall3 aggregate3 batch; in a batch, a call to `rollupAddress`
 * wins over a propose() call to another target.
 * Returns null when the input holds no propose() call this decoder knows.
 */
export function decodeProposeHeader(input: Hex, rollupAddress: string): DecodedPropose | null {
  const selector = input.slice(0, 10).toLowerCase();

  if (selector !== AGGREGATE3_SELECTOR) {
    return decodeProposeCall(input);
  }

  const { args } = decodeFunctionData({ abi: Multicall3ABI, data: input });
  const calls = args[0] as readonly { target: string; callData: Hex }[];
  const rollup = rollupAddress.toLowerCase();
  const ordered = [
    ...calls.filter((c) => c.target.toLowerCase() === rollup),
    ...calls.filter((c) => c.target.toLowerCase() !== rollup),
  ];

  for (const call of ordered) {
    const decoded = decodeProposeCall(call.callData);
    if (decoded) return decoded;
  }
  return null;
}
