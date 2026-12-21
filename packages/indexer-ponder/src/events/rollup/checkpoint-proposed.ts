import { ponder } from 'ponder:registry';
import { l2BlockProposed } from 'ponder:schema';
import { createLogger, normalizeAddress } from '@dashtec/shared-utils';
import { logBlockHash } from '../../lib/block-hash';
import { decodeProposeHeader } from '../../lib/propose-decoder';

const logger = createLogger('CheckpointProposedHandler');

ponder.on('Rollup:CheckpointProposed', async ({ event, context }) => {
  const { db } = context;
  await logBlockHash(db, event);
  const { checkpointNumber, archive, versionedBlobHashes, payloadDigest, attestationsHash } = event.args;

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
    logger.error(`Error decoding tx input for CheckpointProposed`, { txHash: event.transaction.hash, error: err });
  }

  // Insert into Ponder onchain table — materializer copies to Prisma
  await db.insert(l2BlockProposed).values({
    id: `${event.transaction.hash}-${event.log.logIndex}`,
    l2_block_number: checkpointNumber,
    archive: archive,
    versioned_blob_hashes: JSON.stringify(versionedBlobHashes),
    payload_digest: payloadDigest as `0x${string}`,
    attestations_hash: attestationsHash as `0x${string}`,
    rollup_address: normalizeAddress(event.log.address),
    block_number: event.block.number,
    transaction_hash: event.transaction.hash,
    log_index: event.log.logIndex,
    timestamp: event.block.timestamp,
    slot_number: slotNumber,
    coinbase: coinbase as `0x${string}`,
  });
});
