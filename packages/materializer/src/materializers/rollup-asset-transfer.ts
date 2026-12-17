import { BaseMaterializer, EventCursor } from './base.js';
import { ponderDb } from '../db/ponder.js';
import { prisma } from '../db/prisma.js';
import { rollupAssetTransfer } from '@dashtec/indexer-ponder/ponder.schema';
import { sql, asc } from 'drizzle-orm';

/** Materializes fee asset transfers sent by a rollup (reward claims and fee burns). */
export class RollupAssetTransferMaterializer extends BaseMaterializer {
  constructor() {
    super('rollup_asset_transfer');
  }

  protected async fetchBatch(cursor: EventCursor) {
    return ponderDb
      .select({
        id: rollupAssetTransfer.id,
        rollup_address: rollupAssetTransfer.rollup_address,
        recipient_address: rollupAssetTransfer.recipient_address,
        token_address: rollupAssetTransfer.token_address,
        amount: sql<string>`${rollupAssetTransfer.amount}::text`.as('amount'),
        block_number: sql<string>`${rollupAssetTransfer.block_number}::text`.as('block_number'),
        log_index: sql<string>`${rollupAssetTransfer.log_index}::text`.as('log_index'),
        transaction_hash: rollupAssetTransfer.tx_hash,
        timestamp: sql<string>`${rollupAssetTransfer.timestamp}::text`.as('timestamp'),
      })
      .from(rollupAssetTransfer)
      .where(this.buildCursorCondition(
        sql`${rollupAssetTransfer.block_number}`,
        sql`${rollupAssetTransfer.log_index}`,
        cursor
      ))
      .orderBy(
        asc(sql`${rollupAssetTransfer.block_number}::bigint`),
        asc(sql`${rollupAssetTransfer.log_index}::bigint`)
      )
      .limit(this.batchSize);
  }

  protected async materializeBatch(rows: any[]) {
    await prisma.rollupAssetTransfer.createMany({
      data: rows.map((row) => ({
        id: row.id,
        rollup_address: row.rollup_address,
        recipient_address: row.recipient_address,
        token_address: row.token_address,
        amount: row.amount,
        block_number: BigInt(row.block_number),
        log_index: Number(row.log_index),
        transaction_hash: row.transaction_hash,
        timestamp: BigInt(row.timestamp),
      })),
      skipDuplicates: true,
    });
  }

  protected extractCursor(row: any): EventCursor {
    return { blockNumber: row.block_number.toString(), logIndex: row.log_index.toString() };
  }

  protected async deleteAfterBlock(blockNumber: string) {
    await prisma.rollupAssetTransfer.deleteMany({
      where: { block_number: { gt: BigInt(blockNumber) } },
    });
  }

  protected async countRemaining() {
    return prisma.rollupAssetTransfer.count();
  }
}
