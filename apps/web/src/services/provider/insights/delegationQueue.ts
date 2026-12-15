import { parseAbi, type Address } from 'viem';
import { getPublicClient } from '@/lib/viemClient';
import { getEnv } from '@/config';
import { createLogger, serializeError } from '@dashtec/shared-utils';

const logger = createLogger('service:provider-delegation-queue');

const REGISTRY_ABI = parseAbi(['function getProviderQueueLength(uint256) view returns (uint256)']);
/** Multicall3, same address on every EVM chain. */
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11' as Address;
const TTL_MS = 5 * 60 * 1000;

/** Per-provider cache, so list pages and provider pages share it. */
const cache = new Map<string, { at: number; length: number }>();

/**
 * Sequencer keys waiting in each provider's StakingRegistry queue. 0 = a new delegation
 * reverts (the provider is full or leaving). One multicall for all providers, cached 5 min.
 * Returns an empty map when the RPC is not reachable, so callers set no flag.
 */
export async function getProviderQueueLengths(providerIds: string[]): Promise<Map<string, number>> {
  const now = Date.now();
  const fresh = (id: string) => {
    const hit = cache.get(id);
    return hit !== undefined && now - hit.at < TTL_MS;
  };
  const missing = providerIds.filter((id) => !fresh(id));
  const result = () => new Map(providerIds.filter(fresh).map((id) => [id, cache.get(id)!.length]));
  if (missing.length === 0) return result();
  const client = await getPublicClient();
  if (!client) return result();
  const registry = getEnv().STAKING_REGISTRY_CONTRACT_ADDRESS as Address;
  try {
    const results = await client.multicall({
      multicallAddress: MULTICALL3,
      allowFailure: true,
      contracts: missing.map((id) => ({
        address: registry,
        abi: REGISTRY_ABI,
        functionName: 'getProviderQueueLength' as const,
        args: [BigInt(id)] as const,
      })),
    });
    results.forEach((r, i) => {
      if (r.status === 'success') cache.set(missing[i], { at: now, length: Number(r.result) });
    });
    return result();
  } catch (error: unknown) {
    logger.warn('Failed to read provider queue lengths; no delegation flag this time', { error: serializeError(error) });
    return result();
  }
}
