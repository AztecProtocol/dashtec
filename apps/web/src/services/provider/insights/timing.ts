import type { Address } from 'viem';
import { getResolvedContracts } from '@/lib/contracts';
import { createLogger, serializeError } from '@dashtec/shared-utils';
import type { RollupTiming } from './math';

const logger = createLogger('service:provider-insights-timing');
const cache = new Map<string, RollupTiming>();
/** After a failed read, wait this long before the next RPC attempt for the same rollup. */
const FAILURE_BACKOFF_MS = 60_000;
const failedAt = new Map<string, number>();

/**
 * Genesis time and epoch length of one rollup (immutable per rollup, cached forever).
 * Throws when the rollup cannot be read: wrong timing would put every window in the wrong
 * epochs, so callers skip the provider-view fields instead of guessing.
 */
export async function getRollupTiming(rollupAddress: string): Promise<RollupTiming> {
  const key = rollupAddress.toLowerCase();
  const hit = cache.get(key);
  if (hit) return hit;
  const lastFailure = failedAt.get(key);
  if (lastFailure !== undefined && Date.now() - lastFailure < FAILURE_BACKOFF_MS) {
    throw new Error(`Rollup timing unavailable for ${key} (recent RPC failure)`);
  }
  try {
    const { rollup } = await getResolvedContracts(key as Address);
    const [genesis, slot, epochSlots] = await Promise.all([
      rollup.getGenesisTime(),
      rollup.getSlotDuration(),
      rollup.getEpochDuration(),
    ]);
    const timing = { genesisTime: Number(genesis), slotSeconds: Number(slot), epochSeconds: Number(slot) * Number(epochSlots) };
    cache.set(key, timing);
    failedAt.delete(key);
    return timing;
  } catch (error: unknown) {
    failedAt.set(key, Date.now());
    logger.warn('Failed to read rollup timing; provider-view fields are skipped', { rollupAddress, error: serializeError(error) });
    throw error;
  }
}
