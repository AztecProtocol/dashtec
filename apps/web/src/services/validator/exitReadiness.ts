import { parseAbi, type Address, type PublicClient } from 'viem';
import { getPublicClient } from '@/lib/viemClient';
import { createLogger, serializeError } from '@dashtec/shared-utils';

const logger = createLogger('service:exit-readiness');

const ROLLUP_EXIT_ABI = parseAbi([
  'function getExit(address) view returns ((uint256 withdrawalId, uint256 amount, uint256 exitableAt, address recipientOrWithdrawer, bool isRecipient, bool exists))',
  'function getGSE() view returns (address)',
]);
const GSE_ABI = parseAbi(['function getGovernance() view returns (address)']);
const GOVERNANCE_ABI = parseAbi([
  'function getWithdrawal(uint256 withdrawalId) view returns ((uint256 amount, uint256 unlocksAt, address recipient, bool claimed))',
]);
/** Multicall3, same address on every EVM chain. */
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11' as Address;
/** The times of an exit never change; a new exit only follows a finalized one (new status first). */
const TTL_MS = 60 * 60 * 1000;
const cache = new Map<string, { at: number; exitableAt: number | null }>();

/** Governance contract that holds the stake of a rollup's sequencers, by rollup. */
const governanceOf = new Map<string, Address>();

async function getGovernance(client: PublicClient, rollup: string): Promise<Address> {
  const known = governanceOf.get(rollup);
  if (known) return known;
  const gse = await client.readContract({ address: rollup as Address, abi: ROLLUP_EXIT_ABI, functionName: 'getGSE' });
  const governance = await client.readContract({ address: gse, abi: GSE_ABI, functionName: 'getGovernance' });
  governanceOf.set(rollup, governance);
  return governance;
}

export interface ExitLookup {
  address: string;
  /** the rollup the sequencer exits from (its own rollup) */
  rollupAddress: string;
}

/**
 * Time (unix seconds) from which each exiting sequencer's withdrawal can be finalized, cached 1 h.
 * finalizeWithdraw needs both delays to be over: the exit delay of the sequencer's own rollup (`getExit`)
 * and the withdrawal delay of Governance, which holds the stake (`getWithdrawal`). The later one counts.
 * Sequencers without an exit record, or with a time that could not be read, are left out. Returns what it has when the RPC fails: the caller then shows the plain status.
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
        const exits: Array<{ item: ExitLookup; withdrawalId: bigint; exitableAt: number }> = [];
        results.forEach((r, n) => {
          if (r.status !== 'success') return;
          const exit = r.result;
          if (exit.exists) exits.push({ item: missing[n], withdrawalId: exit.withdrawalId, exitableAt: Number(exit.exitableAt) });
          else cache.set(key(missing[n]), { at: now, exitableAt: null });
        });
        if (exits.length > 0) {
          const rollups = [...new Set(exits.map((e) => e.item.rollupAddress.toLowerCase()))];
          const governance = new Map(await Promise.all(rollups.map(async (r) => [r, await getGovernance(client, r)] as const)));
          const withdrawals = await client.multicall({
            multicallAddress: MULTICALL3,
            allowFailure: true,
            contracts: exits.map((e) => ({
              address: governance.get(e.item.rollupAddress.toLowerCase())!,
              abi: GOVERNANCE_ABI,
              functionName: 'getWithdrawal' as const,
              args: [e.withdrawalId] as const,
            })),
          });
          withdrawals.forEach((w, n) => {
            if (w.status !== 'success') return;
            cache.set(key(exits[n].item), { at: now, exitableAt: Math.max(exits[n].exitableAt, Number(w.result.unlocksAt)) });
          });
        }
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
