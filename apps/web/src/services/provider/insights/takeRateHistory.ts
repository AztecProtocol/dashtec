import prisma from '@/lib/prisma';
import { getPublicClient } from '@/lib/viemClient';
import type { TakeRateChange } from '@/types/api/providerInsights';
import { createLogger, serializeError } from '@dashtec/shared-utils';

const logger = createLogger('service:provider-take-rate-history');
/** L1 block number → YYYY-MM-DD. Blocks never change, so the cache never expires. */
const blockDates = new Map<string, string>();

async function blockDate(blockNumber: bigint): Promise<string> {
  const key = blockNumber.toString();
  const hit = blockDates.get(key);
  if (hit) return hit;
  const client = await getPublicClient();
  if (!client) return '';
  try {
    const block = await client.getBlock({ blockNumber });
    const date = new Date(Number(block.timestamp) * 1000).toISOString().slice(0, 10);
    blockDates.set(key, date);
    return date;
  } catch (error: unknown) {
    logger.warn('Failed to read block time for a commission change', { blockNumber: key, error: serializeError(error) });
    return '';
  }
}

/** Commission changes of one provider, newest first. Only a few rows per provider. */
export async function getTakeRateHistory(providerIdentifier: string): Promise<TakeRateChange[]> {
  const rows = await prisma.providerTakeRateChange.findMany({
    where: { providerIdentifier },
    orderBy: [{ blockNumber: 'desc' }, { logIndex: 'desc' }],
  });
  return Promise.all(
    rows.map(async (r) => ({
      date: await blockDate(r.blockNumber),
      fromBps: r.fromTakeRate,
      toBps: r.toTakeRate,
      txHash: r.txHash.trim(),
    })),
  );
}
