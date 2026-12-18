import { parseAbi, type Address } from 'viem';
import { getPublicClient } from '@/lib/viemClient';
import { createLogger, serializeError } from '@dashtec/shared-utils';

const logger = createLogger('service:exit-readiness');

const ROLLUP_EXIT_ABI = parseAbi([
  'function getExit(address) view returns ((uint256 withdrawalId, uint256 amount, uint256 exitableAt, address recipientOrWithdrawer, bool isRecipient, bool exists))',
]);
/** Multicall3, same address on every EVM chain. */
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11' as Address;
/** exitableAt of an exit never changes; a new exit only follows a finalized one (new status first). */
const TTL_MS = 60 * 60 * 1000;
const cache = new Map<string, { at: number; exitableAt: number | null }>();

export interface ExitLookup {
  address: string;
  /** the rollup the sequencer exits from (its own rollup) */
  rollupAddress: string;
}

/**
 * Time (unix seconds) from which each exiting sequencer's withdrawal can be finalized, read live from
 * `getExit` on its own rollup in one multicall, cached 1 h. Sequencers without an exit record are left out.
 * Returns what it has when the RPC fails: the caller then shows the plain status.
 */
export async function getExitableAt(items: ExitLookup[]): Promise<Map<string, number>> {
  const now = Date.now();
  const key = (i: ExitLookup) => `${i.rollupAddress.toLowerCase()}:${i.address.toLowerCase()}`;
  const fresh = (k: string) => {
    const hit = cache.get(k);
    return hit !== undefined && now - hit.at < TTL_MS;
  };
  const missing = items.filter((i) => !fresh(key(i)));
  if (missing.length > 0) {
    const client = await getPublicClient();
    if (client) {
      try {
        const results = await client.multicall({
          multicallAddress: MULTICALL3,
          allowFailure: true,
          contracts: missing.map((i) => ({
            address: i.rollupAddress as Address,
            abi: ROLLUP_EXIT_ABI,
            functionName: 'getExit' as const,
            args: [i.address as Address] as const,
          })),
        });
        results.forEach((r, n) => {
          if (r.status !== 'success') return;
          const exit = r.result;
          cache.set(key(missing[n]), { at: now, exitableAt: exit.exists ? Number(exit.exitableAt) : null });
        });
      } catch (error: unknown) {
        logger.warn('Failed to read exits; plain Exiting status this time', { error: serializeError(error) });
      }
    }
  }
  const out = new Map<string, number>();
  for (const i of items) {
    const hit = cache.get(key(i));
    if (hit?.exitableAt != null) out.set(i.address.toLowerCase(), hit.exitableAt);
  }
  return out;
}
