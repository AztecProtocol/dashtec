import { BaseCollector } from '../lib/BaseCollector';
import { prisma } from '../lib/prisma';
import { config } from '../config/config';
import { createRpcClient } from '@dashtec/shared-utils';
import { ERC20ABI } from '@dashtec/shared-types';
import type { Address, Hex } from 'viem';
import {
  PROPOSAL_EVENTS,
  ROLLUP_VIEWS_ABI,
  blockChunks,
  classifyTransfers,
  decodeProposeHeader,
  findNumberGap,
  stakeReturnKind,
  type TransferKind,
} from '../services/rollupHistory';

const POLL_INTERVAL_MS = 60 * 1000;
/** Blocks behind the head that are read: deeper than any L1 reorg, so stored rows never change. */
const FINALITY_MARGIN = 64n;
/** The propose() formats and the registry history are those of Ethereum mainnet. */
const MAINNET_CHAIN_ID = 1;
/**
 * Blocks per chunk. A chunk is stored whole or not at all: 1,000 blocks hold ~160 proposals (two reads
 * each), so an RPC failure repeats little work. Transfers are few, so they use the common getLogs limit.
 */
const CHUNK = { checkpoints: 1_000n, transfers: 10_000n } as const;
/** Transaction and proposer reads at the same time. */
const READ_CONCURRENCY = 10;
/** Time per stream in a run. A stream always gets one chunk, so a slow one cannot keep the others from being read. */
const STREAM_BUDGET_MS = 10 * 1000;
/** Pause after a run that stopped at a budget: the backfill goes on almost without a break. */
const BACKFILL_PAUSE_MS = 1000;

const TRANSFER_EVENT = ERC20ABI.find((i) => i.type === 'event' && i.name === 'Transfer')!;
type Stream = 'checkpoints' | 'transfers';

interface Rollup {
  address: Address;
  startBlock: bigint;
}

interface StoredProposal {
  checkpoint_number: bigint;
  block_number: bigint;
}

interface UnreadProposal {
  rollup_address: string;
  transaction_hash: string;
  log_index: number;
}

type RpcClient = ReturnType<typeof createRpcClient>;

/** One RPC endpoint for log reads, with the outcome of its checks in the current run. */
interface LogEndpoint {
  client: RpcClient;
  checks: Map<string, Promise<void>>;
}

/**
 * Rollup Rewards History Collector
 *
 * For every rollup in the registry since the first one, stores who proposed each checkpoint with
 * which coinbase (getProposerAt of the header timestamp), and every fee asset transfer the rollup
 * sent, marked as payout, stake, withdrawal or refund. Reads the chain directly, so rollups that Ponder no
 * longer indexes are covered too. Each stream keeps its own cursor per rollup; a chunk and its cursor
 * are written in one transaction, so a failed chunk is read again on the next run. A failure stops only
 * its own stream of its own rollup. Ethereum mainnet only.
 *
 * A pruned or lagging endpoint can answer getLogs with an empty list instead of an error. So logs come only
 * from an endpoint that shows it has them (see readLogs), and the stored checkpoint numbers must start at 1,
 * have no jump, and reach the number on the rollup itself.
 */
class RollupRewardsHistoryCollector extends BaseCollector {
  private readonly publicClient: RpcClient;
  private readonly logEndpoints: LogEndpoint[];
  private readonly rollupAddresses = new Map<string, Address>();
  private chainId?: number;
  /** Proposals without a coinbase that this process still has to read again; undefined until loaded. */
  private unread?: UnreadProposal[];

  constructor() {
    super('RollupRewardsHistoryCollector', 9);
    this.publicClient = createRpcClient({ urls: config.RPC_URLS });
    this.logEndpoints = config.RPC_URLS.map((url) => ({ client: createRpcClient({ urls: [url] }), checks: new Map() }));
    this.logger.info('Initialized', { pollIntervalMs: POLL_INTERVAL_MS });
  }

  /** Every rollup the registry has made canonical, from the block it became canonical. */
  private async rollups(): Promise<Rollup[]> {
    const rows = await prisma.canonicalRollupUpdated.findMany({ select: { instance_address: true, block_number: true } });
    const start = new Map<string, bigint>();
    for (const r of rows) {
      const address = r.instance_address.trim().toLowerCase();
      const block = BigInt(r.block_number);
      const known = start.get(address);
      if (known === undefined || block < known) start.set(address, block);
    }
    return [...start.entries()]
      .map(([address, startBlock]) => ({ address: address as Address, startBlock }))
      .sort((a, b) => (a.startBlock < b.startBlock ? -1 : 1));
  }

  private async cursor(rollup: Rollup, stream: Stream): Promise<bigint> {
    const row = await prisma.rollupHistoryCursor.findUnique({
      where: { rollup_address_stream: { rollup_address: rollup.address, stream } },
    });
    return row ? row.block_number : rollup.startBlock - 1n;
  }

  private cursorUpsert(rollup: Rollup, stream: Stream, block: bigint) {
    return prisma.rollupHistoryCursor.upsert({
      where: { rollup_address_stream: { rollup_address: rollup.address, stream } },
      create: { rollup_address: rollup.address, stream, block_number: block },
      update: { block_number: block },
    });
  }

  /** Runs `fn` over `items` with at most READ_CONCURRENCY at a time; any failure fails the whole call. */
  private async inBatches<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
    const out: R[] = [];
    for (let i = 0; i < items.length; i += READ_CONCURRENCY) {
      out.push(...(await Promise.all(items.slice(i, i + READ_CONCURRENCY).map(fn))));
    }
    return out;
  }

  private proposerAt(rollup: Address, timestamp: bigint): Promise<string> {
    // Read at the latest block: past slots keep their proposer, so no archive node is needed.
    return this.publicClient
      .readContract({ address: rollup, abi: ROLLUP_VIEWS_ABI, functionName: 'getProposerAt', args: [timestamp] })
      .then((a) => a.toLowerCase());
  }

  /** Header of the proposal in a transaction; null when its input has no propose() this build can read. */
  private async proposeHeader(rollup: Address, hash: Hex) {
    const tx = await this.publicClient.getTransaction({ hash });
    try {
      return decodeProposeHeader(tx.input, tx.to ?? '0x', rollup);
    } catch (error) {
      this.logger.error('Proposal stored without its coinbase: propose() input not readable', {
        rollup,
        transactionHash: hash,
        error: (error as Error).message,
      });
      return null;
    }
  }

  /** The first or the last stored proposal of a rollup. */
  private storedProposal(rollup: Rollup, which: 'first' | 'last'): Promise<StoredProposal | null> {
    const order = which === 'first' ? 'asc' : 'desc';
    return prisma.rollupCheckpointProposer.findFirst({
      where: { rollup_address: rollup.address },
      orderBy: [{ block_number: order }, { log_index: order }],
      select: { checkpoint_number: true, block_number: true },
    });
  }

  /**
   * Reads logs from the first endpoint that can have all of them: it is at `head` or later, and it still
   * returns the first stored proposal of the rollup, so its log history reaches back far enough. The checks
   * run once per endpoint in a run. An endpoint that fails a check or the read is passed over.
   */
  private async readLogs<T>(rollup: Rollup, head: bigint, first: StoredProposal | null, read: (client: RpcClient) => Promise<T>): Promise<T> {
    let failure: unknown;
    for (const [index, { client, checks }] of this.logEndpoints.entries()) {
      const once = (key: string, check: () => Promise<void>) => {
        const known = checks.get(key) ?? check();
        checks.set(key, known);
        return known;
      };
      try {
        await once('head', async () => {
          if ((await client.getBlockNumber()) < head) throw new Error(`RPC endpoint ${index + 1} trails block ${head}`);
        });
        if (first) {
          const block = first.block_number;
          await once(rollup.address, async () => {
            const logs = await client.getLogs({ address: rollup.address, events: PROPOSAL_EVENTS, fromBlock: block, toBlock: block });
            if (logs.length === 0) throw new Error(`RPC endpoint ${index + 1} does not have the logs of block ${block}`);
          });
        }
        return await read(client);
      } catch (error) {
        failure = error;
      }
    }
    throw failure;
  }

  /**
   * Reads and stores one chunk; returns the last proposal stored so far. Checkpoint numbers start at 1 and
   * go up by one or fall back after a prune, so a jump forward means an RPC answer left logs out. If the
   * missing part is before this chunk, both streams go back and read from there again.
   */
  private async checkpointChunk(rollup: Rollup, from: bigint, to: bigint, head: bigint, first: StoredProposal | null, last: StoredProposal | null) {
    const logs = await this.readLogs(rollup, head, first, (client) =>
      client.getLogs({ address: rollup.address, events: PROPOSAL_EVENTS, fromBlock: from, toBlock: to }),
    );
    const numbers = logs.map((l) => BigInt(l.topics[1] as Hex));
    const gap = findNumberGap(last?.checkpoint_number ?? 0n, numbers);
    if (gap !== null) {
      if (gap === 0) await this.rewind(rollup, last);
      throw new Error(`Proposals missing before checkpoint ${numbers[gap]} (blocks ${from}-${to})`);
    }
    const rows = await this.inBatches(logs, async (log) => {
      const hash = (log.transactionHash as string).toLowerCase() as Hex;
      const header = await this.proposeHeader(rollup.address, hash);
      // A proposal lands in its own slot, so the L1 block time gives the same proposer as the header time.
      const timestamp = header?.timestamp ?? (await this.publicClient.getBlock({ blockNumber: log.blockNumber as bigint })).timestamp;
      return {
        rollup_address: rollup.address,
        checkpoint_number: BigInt(log.topics[1] as Hex),
        block_number: log.blockNumber as bigint,
        log_index: log.logIndex as number,
        transaction_hash: hash,
        coinbase: header?.coinbase ?? null,
        proposer: await this.proposerAt(rollup.address, timestamp),
      };
    });
    await prisma.$transaction([
      prisma.rollupCheckpointProposer.createMany({ data: rows, skipDuplicates: true }),
      this.cursorUpsert(rollup, 'checkpoints', to),
    ]);
    return { stored: rows.length, last: rows.at(-1) ?? last };
  }

  /** Both streams go back to the last stored proposal, or to the start of the rollup. */
  private async rewind(rollup: Rollup, last: StoredProposal | null): Promise<void> {
    const block = (last?.block_number ?? rollup.startBlock) - 1n;
    this.logger.warn('Proposals are missing: both streams go back', { rollup: rollup.address, block: block.toString() });
    await prisma.rollupHistoryCursor.updateMany({
      where: { rollup_address: rollup.address, block_number: { gt: block } },
      data: { block_number: block },
    });
  }

  /** The number of the last proposal on the rollup itself, at `block`. */
  private async numberOnRollup(rollup: Rollup, block: bigint): Promise<bigint> {
    const read = (functionName: 'getPendingCheckpointNumber' | 'getPendingBlockNumber') =>
      this.publicClient.readContract({ address: rollup.address, abi: ROLLUP_VIEWS_ABI, functionName, blockNumber: block });
    // The first rollup numbers blocks, not checkpoints.
    return read('getPendingCheckpointNumber').catch(() => read('getPendingBlockNumber'));
  }

  /** With every chunk read, the last stored number must have reached the number on the rollup. */
  private async checkEnd(rollup: Rollup, head: bigint, last: StoredProposal | null): Promise<void> {
    const onRollup = await this.numberOnRollup(rollup, head);
    const stored = last?.checkpoint_number ?? 0n;
    if (stored >= onRollup) return;
    await this.rewind(rollup, last);
    throw new Error(`Proposals missing after checkpoint ${stored}: the rollup is at ${onRollup}`);
  }

  /**
   * After a start, reads proposals stored without a coinbase again: a new build can know their format. One
   * whose transaction cannot be fetched stays in the queue for the next run.
   */
  private async retryUnread(): Promise<void> {
    this.unread ??= await prisma.rollupCheckpointProposer.findMany({
      where: { coinbase: null },
      select: { rollup_address: true, transaction_hash: true, log_index: true },
    });
    const deadline = Date.now() + STREAM_BUDGET_MS;
    const failed: UnreadProposal[] = [];
    while (this.unread.length > 0 && Date.now() <= deadline) {
      await Promise.all(
        this.unread.splice(0, READ_CONCURRENCY).map(async (row) => {
          try {
            const header = await this.proposeHeader(row.rollup_address as Address, row.transaction_hash as Hex);
            if (!header) return;
            await prisma.rollupCheckpointProposer.updateMany({ where: row, data: { coinbase: header.coinbase } });
          } catch {
            failed.push(row);
          }
        }),
      );
    }
    if (failed.length > 0) this.logger.warn(`${failed.length} proposals without a coinbase could not be fetched again`);
    this.unread.push(...failed);
  }

  /** An address the rollup never changes, read once. */
  private async addressOf(rollup: Rollup, functionName: 'getFeeAsset' | 'getGSE'): Promise<Address> {
    const key = `${rollup.address}:${functionName}`;
    let address = this.rollupAddresses.get(key);
    if (!address) {
      address = (await this.publicClient.readContract({ address: rollup.address, abi: ROLLUP_VIEWS_ABI, functionName })).toLowerCase() as Address;
      this.rollupAddresses.set(key, address);
    }
    return address;
  }

  private async transferChunk(rollup: Rollup, from: bigint, to: bigint, head: bigint, first: StoredProposal | null): Promise<number> {
    const asset = await this.addressOf(rollup, 'getFeeAsset');
    const gse = await this.addressOf(rollup, 'getGSE');
    const transfers = await this.readLogs(rollup, head, first, (client) =>
      client.getLogs({ address: asset, event: TRANSFER_EVENT, args: { from: rollup.address }, fromBlock: from, toBlock: to, strict: true }),
    );
    // The receipt of each transaction says if it returned stake. A second getLogs could come back empty
    // from a faulty endpoint, and a withdrawal would then be stored as a reward payout for good.
    const hashes = [...new Set(transfers.map((l) => (l.transactionHash as string).toLowerCase() as Hex))];
    const kinds = new Map<string, TransferKind>(
      await this.inBatches(hashes, async (hash) => {
        const receipt = await this.publicClient.getTransactionReceipt({ hash });
        return [hash, stakeReturnKind(receipt.logs, rollup.address) ?? 'payout'] as const;
      }),
    );
    const rows = classifyTransfers(
      transfers.map((l) => ({
        transactionHash: (l.transactionHash as string).toLowerCase(),
        log_index: l.logIndex as number,
        recipient: l.args.to.toLowerCase(),
        amount: l.args.value,
        block_number: l.blockNumber as bigint,
      })),
      kinds,
      gse,
    );
    await prisma.$transaction([
      prisma.rollupRewardTransfer.createMany({
        data: rows.map((r) => ({
          transaction_hash: r.transactionHash,
          log_index: r.log_index,
          rollup_address: rollup.address,
          recipient_address: r.recipient,
          amount: r.amount.toString(),
          block_number: r.block_number,
          kind: r.kind,
        })),
        skipDuplicates: true,
      }),
      this.cursorUpsert(rollup, 'transfers', to),
    ]);
    return rows.length;
  }

  protected async collectData(): Promise<void> {
    await this.run();
  }

  /** Reads one stream of one rollup up to `head`, at least one chunk; true when it stopped at its time budget. */
  private async readStream(rollup: Rollup, stream: Stream, head: bigint, stored: Record<Stream, number>): Promise<boolean> {
    const deadline = Date.now() + STREAM_BUDGET_MS;
    const done = await this.cursor(rollup, stream);
    const first = await this.storedProposal(rollup, 'first');
    // Without a stored proposal no endpoint can show that it has the old logs. Only a rollup that has none yet goes on.
    if (stream === 'transfers' && !first && (await this.cursor(rollup, 'checkpoints')) < head) return false;
    let last = await this.storedProposal(rollup, 'last');
    for (const [i, { from, to }] of blockChunks(done + 1n, head, CHUNK[stream]).entries()) {
      if (i > 0 && Date.now() > deadline) return true;
      if (stream === 'checkpoints') {
        const result = await this.checkpointChunk(rollup, from, to, head, first, last);
        last = result.last;
        stored.checkpoints += result.stored;
      } else {
        stored.transfers += await this.transferChunk(rollup, from, to, head, first);
      }
    }
    if (stream === 'checkpoints') await this.checkEnd(rollup, head, last);
    return false;
  }

  /** One run; true when it had no error and a stream stopped at its time budget with blocks still to read. */
  private async run(): Promise<boolean> {
    if (this.metrics.isRunning) return false;
    this.metrics.isRunning = true;
    const started = Date.now();
    let behind = false;
    try {
      this.chainId ??= await this.publicClient.getChainId();
      if (this.chainId !== MAINNET_CHAIN_ID) {
        this.logger.info(`Disabled: chain ${this.chainId} is not Ethereum mainnet`);
        this.recordSuccess(Date.now() - started);
        return false;
      }
      for (const endpoint of this.logEndpoints) endpoint.checks.clear();
      const head = (await this.publicClient.getBlockNumber()) - FINALITY_MARGIN;
      const stored = { checkpoints: 0, transfers: 0 };
      const errors: Error[] = [];
      for (const rollup of await this.rollups()) {
        for (const stream of ['checkpoints', 'transfers'] as const) {
          try {
            if (await this.readStream(rollup, stream, head, stored)) behind = true;
          } catch (error) {
            errors.push(new Error(`${rollup.address} ${stream}: ${(error as Error).message}`, { cause: error }));
          }
        }
      }
      await this.retryUnread();
      if (stored.checkpoints + stored.transfers > 0) {
        this.logger.info(`Stored ${stored.checkpoints} checkpoint proposers and ${stored.transfers} rollup transfers`);
      }
      if (errors.length > 0) {
        behind = false; // the normal pause, so a failing endpoint is not asked again at once
        await this.recordError(new Error(errors.map((e) => e.message).join(' | ')));
      } else this.recordSuccess(Date.now() - started);
    } catch (error) {
      await this.recordError(error as Error);
    } finally {
      this.metrics.isRunning = false;
    }
    return behind;
  }

  async start(): Promise<void> {
    this.logger.info(`Started. Polling every ${POLL_INTERVAL_MS / 1000}s`);
    const loop = async () => {
      const behind = await this.run();
      if (this.chainId !== undefined && this.chainId !== MAINNET_CHAIN_ID) return;
      setTimeout(loop, behind ? BACKFILL_PAUSE_MS : POLL_INTERVAL_MS);
    };
    await loop();
  }

  protected async checkDependencies() {
    const database = await this.checkDatabaseHealth();
    const rpc = await this.checkRpcHealth(config.RPC_URLS[0], 'eth_blockNumber', []);
    return { database, rpc };
  }
}

export { RollupRewardsHistoryCollector };
