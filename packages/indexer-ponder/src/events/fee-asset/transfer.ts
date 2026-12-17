import { ponder } from 'ponder:registry';
import { normalizeAddress } from '@dashtec/shared-utils';
import { rollupAssetTransfer } from 'ponder:schema';
import { logBlockHash } from '../../lib/block-hash';

/**
 * Handle fee asset Transfer events sent by a rollup.
 * The contract filter in ponder.config.ts admits only transfers whose sender is an indexed rollup.
 */
ponder.on('FeeAsset:Transfer', async ({ event, context }) => {
  const { from, to, value } = event.args;
  const { db } = context;
  await logBlockHash(db, event);

  await db.insert(rollupAssetTransfer).values({
    id: `${event.transaction.hash}-${event.log.logIndex}`,
    rollup_address: normalizeAddress(from),
    recipient_address: normalizeAddress(to),
    token_address: normalizeAddress(event.log.address),
    amount: value,
    tx_hash: event.transaction.hash,
    block_number: event.block.number,
    log_index: event.log.logIndex,
    timestamp: event.block.timestamp,
  });
});
