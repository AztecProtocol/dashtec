import { BaseCollector } from '../lib/BaseCollector';
import { prisma } from '../lib/prisma';
import { config } from '../config/config';
import { createRpcClient } from '@dashtec/shared-utils';
import type { Hex } from 'viem';
import { proposalL1CostFromReceipt } from '../services/proposalL1Cost';

const POLL_INTERVAL_MS = 60 * 1000;
/** Proposal transactions read from the database per batch. */
const BATCH_SIZE = 500;
/** Receipts requested at the same time. */
const RECEIPT_CONCURRENCY = 10;
/** Batches per run, so a backfill yields between runs instead of holding the loop. */
const MAX_BATCHES_PER_RUN = 20;

interface Position {
  block_number: bigint;
  transaction_hash: string;
}

/**
 * Proposal L1 Cost Collector
 *
 * Reads the receipt of every proposal transaction on the canonical rollup that has no cost row
 * yet, and stores what its sender paid in execution and blob gas.
 */
class ProposalL1CostCollector extends BaseCollector {
  private readonly rollupAddress: string;
  private readonly publicClient: ReturnType<typeof createRpcClient>;
  /** Where the last run stopped at its batch limit; null to start at the oldest proposal. */
  private after: Position | null = null;

  constructor() {
    super('ProposalL1CostCollector', 8);
    this.rollupAddress = config.ROLLUP_CONTRACT_ADDRESS.toLowerCase();
    this.publicClient = createRpcClient({ urls: config.RPC_URLS });
    this.logger.info('Initialized', { pollIntervalMs: POLL_INTERVAL_MS, rollupAddress: this.rollupAddress });
  }

  /** The oldest proposal transactions without a cost row, after `after`. */
  private async pendingTransactions(after: Position | null): Promise<Position[]> {
    const { block_number, transaction_hash } = after ?? { block_number: -1n, transaction_hash: '' };
    const rows = await prisma.$queryRaw<Position[]>`
      SELECT p.transaction_hash, MIN(p.block_number) AS block_number
      FROM "L2BlockProposed" p
      LEFT JOIN "ProposalL1Cost" c ON c.transaction_hash = p.transaction_hash
      WHERE p.rollup_address = ${this.rollupAddress} AND c.transaction_hash IS NULL
      GROUP BY p.transaction_hash
      HAVING (MIN(p.block_number), p.transaction_hash) > (${block_number}::bigint, ${transaction_hash}::char(66))
      ORDER BY MIN(p.block_number), p.transaction_hash
      LIMIT ${BATCH_SIZE}`;
    return rows.map((row) => ({ block_number: BigInt(row.block_number), transaction_hash: row.transaction_hash.trim() }));
  }

  private async processBatch(hashes: string[]): Promise<{ stored: number; received: number }> {
    let stored = 0;
    let received = 0;
    for (let i = 0; i < hashes.length; i += RECEIPT_CONCURRENCY) {
      const chunk = hashes.slice(i, i + RECEIPT_CONCURRENCY);
      const results = await Promise.allSettled(
        chunk.map((hash) => this.publicClient.getTransactionReceipt({ hash: hash as Hex })),
      );
      const receipts = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
      // A receipt the node cannot return (an L1 reorg, a pruned node) must not hold back the rest:
      // its hash stays pending, this run goes on after it, and a later run asks again.
      results.forEach((r, j) => {
        if (r.status === 'rejected') this.logger.warn(`No receipt for ${chunk[j]}`, { error: String(r.reason) });
      });
      received += receipts.length;
      if (receipts.length === 0) continue;
      const result = await prisma.proposalL1Cost.createMany({
        data: receipts.map((receipt) => proposalL1CostFromReceipt(receipt, this.rollupAddress)),
        skipDuplicates: true,
      });
      stored += result.count;
    }
    return { stored, received };
  }

  protected async collectData(): Promise<void> {
    if (this.metrics.isRunning) return;
    this.metrics.isRunning = true;
    const started = Date.now();
    try {
      let stored = 0;
      let emptyBatches = 0;
      for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch++) {
        const pending = await this.pendingTransactions(this.after);
        const result = await this.processBatch(pending.map((p) => p.transaction_hash));
        stored += result.stored;
        if (pending.length === BATCH_SIZE && result.received === 0) emptyBatches++;
        if (pending.length < BATCH_SIZE) {
          this.after = null;
          break;
        }
        this.after = pending[pending.length - 1];
      }
      if (stored > 0) this.logger.info(`Stored L1 cost of ${stored} proposal transactions`);
      if (emptyBatches > 0) {
        await this.recordError(new Error(`No receipt for any of ${emptyBatches * BATCH_SIZE} proposal transactions`));
      } else this.recordSuccess(Date.now() - started);
    } catch (error) {
      await this.recordError(error as Error);
    } finally {
      this.metrics.isRunning = false;
    }
  }

  async start(): Promise<void> {
    this.logger.info(`Started. Polling every ${POLL_INTERVAL_MS / 1000}s`);
    await this.collectData();
    setInterval(() => this.collectData(), POLL_INTERVAL_MS);
  }

  protected async checkDependencies() {
    const database = await this.checkDatabaseHealth();
    const rpc = await this.checkRpcHealth(config.RPC_URLS[0], 'eth_blockNumber', []);
    return { database, rpc };
  }
}

export { ProposalL1CostCollector };
