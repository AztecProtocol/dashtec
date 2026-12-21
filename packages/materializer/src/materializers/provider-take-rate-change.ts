import { BaseMaterializer, EventCursor } from './base.js';
import { ponderDb } from '../db/ponder.js';
import { prisma } from '../db/prisma.js';
import { providerRegistered, providerTakeRateUpdated } from '@dashtec/indexer-ponder/ponder.schema';
import { sql, asc, eq } from 'drizzle-orm';

/**
 * Materializes the commission history of each provider: one row per ProviderTakeRateUpdated,
 * with the rate before the change (the previous change, or the registration rate).
 */
export class ProviderTakeRateChangeMaterializer extends BaseMaterializer {
  constructor() {
    super('provider_take_rate_change');
  }

  protected async fetchBatch(cursor: EventCursor) {
    return ponderDb
      .select()
      .from(providerTakeRateUpdated)
      .where(this.buildCursorCondition(
        sql`${providerTakeRateUpdated.block_number}`,
        sql`${providerTakeRateUpdated.log_index}`,
        cursor
      ))
      .orderBy(
        asc(sql`${providerTakeRateUpdated.block_number}::bigint`),
        asc(sql`${providerTakeRateUpdated.log_index}::bigint`)
      )
      .limit(this.batchSize);
  }

  /** Rate before a change: the newest earlier change of the provider, else its registration rate. */
  private async previousRate(providerIdentifier: string, blockNumber: bigint, logIndex: number): Promise<number> {
    const earlier = await prisma.providerTakeRateChange.findFirst({
      where: {
        providerIdentifier,
        OR: [{ blockNumber: { lt: blockNumber } }, { blockNumber, logIndex: { lt: logIndex } }],
      },
      orderBy: [{ blockNumber: 'desc' }, { logIndex: 'desc' }],
    });
    if (earlier) return earlier.toTakeRate;
    const registered = await ponderDb
      .select({ rate: providerRegistered.provider_take_rate })
      .from(providerRegistered)
      .where(eq(providerRegistered.provider_identifier, providerIdentifier))
      .limit(1);
    return Number(registered[0]?.rate ?? 0);
  }

  protected async materializeBatch(rows: (typeof providerTakeRateUpdated.$inferSelect)[]) {
    // Rows arrive in chain order, so each previousRate() sees the rows written before it.
    for (const row of rows) {
      const blockNumber = BigInt(row.block_number);
      const logIndex = Number(row.log_index);
      const fromTakeRate = await this.previousRate(row.provider_identifier, blockNumber, logIndex);
      await prisma.providerTakeRateChange.upsert({
        where: { id: row.id },
        create: {
          id: row.id,
          providerIdentifier: row.provider_identifier,
          fromTakeRate,
          toTakeRate: Number(row.new_take_rate),
          blockNumber,
          logIndex,
          txHash: row.transaction_hash,
          rollup_address: row.rollup_address,
        },
        update: { fromTakeRate, toTakeRate: Number(row.new_take_rate) },
      });
    }
  }

  protected extractCursor(row: typeof providerTakeRateUpdated.$inferSelect): EventCursor {
    return { blockNumber: row.block_number.toString(), logIndex: row.log_index.toString() };
  }

  protected async deleteAfterBlock(blockNumber: string) {
    await prisma.providerTakeRateChange.deleteMany({ where: { blockNumber: { gt: BigInt(blockNumber) } } });
  }

  protected async countRemaining() {
    return prisma.providerTakeRateChange.count();
  }
}
