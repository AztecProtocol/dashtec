/**
 * Integration tests: ProviderValidatorListMaterializer drip handling.
 *
 * Seeds the materialized ProviderAttester (adds) and ProviderQueueDrip (drips) tables in a real PostgreSQL
 * (Testcontainers, Docker required), runs fetchBatch() + materializeBatch(), and checks which (provider, attester)
 * rows stay in MaterializerProviderValidatorList. Stakes are seeded into a staked_with_provider table only to
 * play out each sequence on chain: the drip decision must hold without reading them.
 */
import { Client } from 'pg';

let realPrisma: any;

jest.mock('../../db/prisma', () => ({
  get prisma() { return realPrisma; },
}));
jest.mock('../../db/ponder', () => ({ ponderDb: {} }));
jest.mock('../../config', () => ({
  config: { DATABASE_URL: '', PONDER_SCHEMA: 'public', NODE_ENV: 'test', LOG_LEVEL: 'info' },
}));
jest.mock('@dashtec/shared-utils', () => ({
  createLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }),
}));

import { createPrismaClient } from '@dashtec/database';
import { ProviderValidatorListMaterializer } from '../../materializers/provider-validators';
import { setupTestDatabase } from './setup-db';

const TABLES_SQL = `
CREATE TABLE IF NOT EXISTS "ProviderAttester" (
  id CHAR(36) PRIMARY KEY, "providerIdentifier" VARCHAR(78) NOT NULL, "attesterAddress" CHAR(42) NOT NULL,
  "blockNumber" BIGINT NOT NULL, "txHash" CHAR(66) NOT NULL, "logIndex" INTEGER NOT NULL, "timestamp" BIGINT NOT NULL,
  rollup_address VARCHAR(42) NOT NULL DEFAULT '0x0000000000000000000000000000000000000000'
);
CREATE TABLE IF NOT EXISTS "ProviderQueueDrip" (
  id CHAR(36) PRIMARY KEY, "providerIdentifier" VARCHAR(78) NOT NULL, "attesterAddress" CHAR(42) NOT NULL,
  "blockNumber" BIGINT NOT NULL, "txHash" CHAR(66) NOT NULL, "logIndex" INTEGER NOT NULL, "timestamp" BIGINT NOT NULL,
  rollup_address VARCHAR(42) NOT NULL DEFAULT '0x0000000000000000000000000000000000000000'
);
CREATE TABLE IF NOT EXISTS staked_with_provider (
  id TEXT PRIMARY KEY, provider_identifier TEXT NOT NULL, rollup_address TEXT NOT NULL, attester_address TEXT NOT NULL,
  coinbase_split_contract_address TEXT NOT NULL, staker_address TEXT NOT NULL, block_number TEXT NOT NULL,
  transaction_hash TEXT NOT NULL, log_index TEXT NOT NULL, timestamp BIGINT
);
CREATE TABLE IF NOT EXISTS "MaterializerProviderValidatorList" (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), "providerIdentifier" VARCHAR(78) NOT NULL,
  "attesterAddress" VARCHAR(42) NOT NULL, "txHash" VARCHAR(66), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "blockNumber" BIGINT NOT NULL, "logIndex" INTEGER NOT NULL,
  "timestamp" BIGINT,
  CONSTRAINT unique_provider_attester_mapping UNIQUE ("providerIdentifier", "attesterAddress")
);`;

const ZERO = '0x' + '0'.repeat(40);
const addr = (n: number) => '0x' + n.toString(16).padStart(40, '0');
const hash = (n: number) => '0x' + n.toString(16).padStart(64, '0');
let databaseUrl: string;
let cleanup: () => Promise<void>;
let seq = 0;

async function sql(query: string, params: unknown[] = []) {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    return await client.query(query, params);
  } finally {
    await client.end();
  }
}

type Kind = 'add' | 'drip' | 'stake';
/** One event of `kind` for (provider, attester) at (block, log). */
async function event(kind: Kind, provider: string, attester: string, block: number, log: number) {
  seq += 1;
  const id = String(seq).padStart(36, '0');
  if (kind === 'stake') {
    await sql(
      `INSERT INTO staked_with_provider (id, provider_identifier, rollup_address, attester_address, coinbase_split_contract_address, staker_address, block_number, transaction_hash, log_index, timestamp)
       VALUES ($1, $2, $3, $4, $3, $3, $5, $6, $7, 0)`,
      [id, provider, ZERO, attester, String(block), hash(seq), String(log)],
    );
    return;
  }
  const table = kind === 'add' ? 'ProviderAttester' : 'ProviderQueueDrip';
  await sql(
    `INSERT INTO "${table}" (id, "providerIdentifier", "attesterAddress", "blockNumber", "txHash", "logIndex", "timestamp")
     VALUES ($1, $2, $3, $4, $5, $6, 0)`,
    [id, provider, attester, block, hash(seq), log],
  );
}

/** Runs the materializer over every add and drip, in chain order. */
async function materialize() {
  const m = new ProviderValidatorListMaterializer() as any;
  const rows = await m.fetchBatch({ blockNumber: '0', logIndex: '0' });
  await m.materializeBatch(rows);
}

async function listed(provider: string): Promise<string[]> {
  const r = await sql(
    `SELECT "attesterAddress" FROM "MaterializerProviderValidatorList" WHERE "providerIdentifier" = $1 ORDER BY 1`,
    [provider],
  );
  return r.rows.map((x) => x.attesterAddress);
}

beforeAll(async () => {
  const db = await setupTestDatabase();
  databaseUrl = db.databaseUrl;
  cleanup = db.cleanup;
  await sql(TABLES_SQL);
  realPrisma = createPrismaClient({ databaseUrl });
}, 120_000);

afterAll(async () => {
  await realPrisma?.$disconnect();
  await cleanup?.();
});

beforeEach(async () => {
  await sql('TRUNCATE "ProviderAttester", "ProviderQueueDrip", staked_with_provider, "MaterializerProviderValidatorList"');
});

describe('ProviderValidatorListMaterializer drips', () => {
  it('removes a key that was added once and dripped', async () => {
    await event('add', '1', addr(1), 100, 0);
    await event('drip', '1', addr(1), 110, 0);
    await materialize();
    expect(await listed('1')).toEqual([]);
  });

  it('keeps a key added twice, dripped once and then staked', async () => {
    await event('add', '3', addr(2), 100, 0);
    await event('add', '3', addr(2), 101, 0);
    await event('drip', '3', addr(2), 110, 0);
    await event('stake', '3', addr(2), 120, 0);
    await materialize();
    expect(await listed('3')).toEqual([addr(2)]);
  });

  it('keeps a key added twice, staked and then dripped', async () => {
    await event('add', '3', addr(3), 100, 0);
    await event('add', '3', addr(3), 101, 0);
    await event('stake', '3', addr(3), 105, 0);
    await event('drip', '3', addr(3), 110, 0);
    await materialize();
    expect(await listed('3')).toEqual([addr(3)]);
  });

  it('removes a key whose every copy was dripped', async () => {
    await event('add', '4', addr(4), 100, 0);
    await event('add', '4', addr(4), 101, 0);
    await event('drip', '4', addr(4), 110, 0);
    await event('drip', '4', addr(4), 111, 0);
    await materialize();
    expect(await listed('4')).toEqual([]);
  });

  it('counts events inside one block by log index', async () => {
    await event('add', '5', addr(5), 100, 1);
    await event('drip', '5', addr(5), 100, 2);
    await event('add', '5', addr(5), 100, 3);
    await materialize();
    expect(await listed('5')).toEqual([addr(5)]);
  });

  it('keeps providers apart', async () => {
    await event('add', '6', addr(6), 100, 0);
    await event('stake', '7', addr(6), 105, 0);
    await event('drip', '6', addr(6), 110, 0);
    await materialize();
    expect(await listed('6')).toEqual([]);
  });
});
