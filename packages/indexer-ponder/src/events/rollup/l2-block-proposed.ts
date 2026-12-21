import { ponder } from 'ponder:registry';
import { l2BlockProposed } from 'ponder:schema';
// [DISABLED] Sync replaced by materializer
// import { insertL2BlockProposed } from '../../sync/blocks';
import { createLogger, normalizeAddress } from '@dashtec/shared-utils';
import { logBlockHash } from '../../lib/block-hash';
import { decodeProposeHeader } from '../../lib/propose-decoder';

const logger = createLogger('L2BlockProposedHandler');

ponder.on('Rollup:L2BlockProposed', async ({ event, context }) => {
  const { db } = context;
  await logBlockHash(db, event);
  const { blockNumber: l2BlockNumber, archive, versionedBlobHashes } = event.args;

  let slotNumber: bigint = 0n;
  let coinbase: string = '0x0000000000000000000000000000000000000000';

  try {
    const decoded = decodeProposeHeader(event.transaction.input, event.log.address);
    if (decoded) {
      slotNumber = decoded.slotNumber;
      coinbase = decoded.coinbase;
    } else {
      logger.warn(`No known propose() call in tx input`, { txHash: event.transaction.hash });
    }
  } catch (err) {
    logger.error(`Error decoding tx input for L2BlockProposed`, { txHash: event.transaction.hash, error: err });
  }

  // Insert into Ponder database
  await db.insert(l2BlockProposed).values({
    id: `${event.transaction.hash}-${event.log.logIndex}`,
    l2_block_number: l2BlockNumber,
    archive: archive,
    versioned_blob_hashes: JSON.stringify(versionedBlobHashes),
    rollup_address: normalizeAddress(event.log.address),
    block_number: event.block.number,
    transaction_hash: event.transaction.hash,
    log_index: event.log.logIndex,
    timestamp: event.block.timestamp,
    slot_number: slotNumber,
    coinbase: coinbase as `0x${string}`,
  });

  // [DISABLED] Sync replaced by materializer
  // await insertL2BlockProposed({
  //   id: `${event.transaction.hash}-${event.log.logIndex}`,
  //   l2BlockNumber: l2BlockNumber,
  //   archive: archive,
  //   versionedBlobHashes: versionedBlobHashes as string[],
  //   rollupAddress: event.log.address,
  //   blockNumber: event.block.number,
  //   transactionHash: event.transaction.hash,
  //   logIndex: event.log.logIndex,
  //   timestamp: event.block.timestamp,
  //   slotNumber,
  //   coinbase,
  // });
});
