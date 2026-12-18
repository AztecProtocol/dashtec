/**
 * Integration tests: ProviderTakeRateChangeMaterializer.
 *
 * Ponder provider_take_rate_updated → materializeBatch() → Prisma "ProviderTakeRateChange", against a real
 * PostgreSQL (Testcontainers, Docker required). Checks the "rate before the change" logic: the registration
 * rate for a provider's first change, the previous change after that, chain order inside one block, and a
 * re-run of rows that were already written (reorg rewind / restart).
 */
import { Pool, Client } from 'pg';

let realPonderDb: any;
let realPrisma: any;

jest.mock('../../db/ponder', () => ({
  get ponderDb() { return realPonderDb; },
}));
jest.mock('../../db/prisma', () => ({
  get prisma() { return realPrisma; },
}));
jest.mock('../../config', () => ({
  config: { DATABASE_URL: '', PONDER_SCHEMA: 'public', NODE_ENV: 'test', LOG_LEVEL: 'info' },
}));
jest.mock('@dashtec/shared-utils', () => ({
  createLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }),
}));
jest.mock('@dashtec/indexer-ponder/ponder.schema', () => require('./test-schema'));

import { drizzle } from 'drizzle-orm/node-postgres';
import { createPrismaClient } from '@dashtec/database';
import { ProviderTakeRateChangeMaterializer } from '../../materializers/provider-take-rate-change';
import { setupTestDatabase } from './setup-db';

const TABLES_SQL = `
CREATE TABLE IF NOT EXISTS provider_registered (
  id TEXT PRIMARY KEY, provider_identifier TEXT NOT NULL, provider_admin TEXT NOT NULL,
  provider_take_rate INTEGER NOT NULL, block_number TEXT NOT NULL, transaction_hash TEXT NOT NULL,
  log_index TEXT NOT NULL, rollup_address TEXT NOT NULL, rewards_recipient TEXT, timestamp BIGINT
);
CREATE TABLE IF NOT EXISTS provider_take_rate_updated (
  id TEXT PRIMARY KEY, provider_identifier TEXT NOT NULL, new_take_rate INTEGER NOT NULL,
  block_number TEXT NOT NULL, transaction_hash TEXT NOT NULL, log_index TEXT NOT NULL, rollup_address TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS "ProviderTakeRateChange" (
  "id" VARCHAR(100) PRIMARY KEY, "providerIdentifier" VARCHAR(78) NOT NULL, "fromTakeRate" INTEGER NOT NULL,
  "toTakeRate" INTEGER NOT NULL, "blockNumber" BIGINT NOT NULL, "logIndex" INTEGER NOT NULL,
  "txHash" CHAR(66) NOT NULL, "rollup_address" VARCHAR(42) NOT NULL DEFAULT '0x0000000000000000000000000000000000000000'
);`;

const ROLLUP = '0x' + 'e'.repeat(40);
const tx = (n: number) => '0x' + n.toString(16).padStart(64, '0');

let databaseUrl: string;
let pool: Pool;
let cleanup: () => Promise<void>;

async function sql(query: string, params: unknown[] = []) {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    return await client.query(query, params);
  } finally {
    await client.end();
  }
}

async function registerProvider(id: string, rate: number) {
  await sql(
    `INSERT INTO provider_registered (id, provider_identifier, provider_admin, provider_take_rate, block_number, transaction_hash, log_index, rollup_address)
     VALUES ($1, $2, $3, $4, '100', $5, '0', $6)`,
    [`reg-${id}`, id, '0x' + '1'.repeat(40), rate, tx(1), ROLLUP],
  );
}

async function addChange(id: string, provider: string, rate: number, block: number, logIndex: number) {
  await sql(
    `INSERT INTO provider_take_rate_updated (id, provider_identifier, new_take_rate, block_number, transaction_hash, log_index, rollup_address)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, provider, rate, String(block), tx(block * 1000 + logIndex), String(logIndex), ROLLUP],
  );
}

/** Runs the materializer over every Ponder row, in chain order, from the start. */
async function materializeAll(m: ProviderTakeRateChangeMaterializer) {
  const rows = await (m as any).fetchBatch({ blockNumber: '0', logIndex: '0' });
  await (m as any).materializeBatch(rows);
  return rows.length;
}

async function history(provider: string) {
  const r = await sql(
    `SELECT "fromTakeRate", "toTakeRate", "blockNumber", "logIndex" FROM "ProviderTakeRateChange"
     WHERE "providerIdentifier" = $1 ORDER BY "blockNumber", "logIndex"`,
    [provider],
  );
  return r.rows.map((x) => [x.fromTakeRate, x.toTakeRate]);
}

beforeAll(async () => {
  const db = await setupTestDatabase();
  databaseUrl = db.databaseUrl;
  cleanup = db.cleanup;
  await sql(TABLES_SQL);
  pool = new Pool({ connectionString: databaseUrl });
  realPonderDb = drizzle({ client: pool, casing: 'snake_case' });
  realPrisma = createPrismaClient({ databaseUrl });
}, 120_000);

afterAll(async () => {
  await realPrisma?.$disconnect();
  await pool?.end();
  await cleanup?.();
});

beforeEach(async () => {
  await sql('TRUNCATE provider_registered, provider_take_rate_updated, "ProviderTakeRateChange"');
});

describe('ProviderTakeRateChangeMaterializer', () => {
  it('uses the registration rate for the first change and the previous change after that', async () => {
    await registerProvider('7', 500);
    await addChange('a', '7', 2500, 200, 3);
    await addChange('b', '7', 0, 300, 1);
    await addChange('c', '7', 100, 301, 0);
    expect(await materializeAll(new ProviderTakeRateChangeMaterializer())).toBe(3);
    expect(await history('7')).toEqual([[500, 2500], [2500, 0], [0, 100]]);
  });

  it('orders two changes in the same block by log index', async () => {
    await registerProvider('8', 1000);
    // inserted out of order on purpose: the materializer must follow chain order, not insert order
    await addChange('y', '8', 300, 400, 9);
    await addChange('x', '8', 2000, 400, 2);
    await materializeAll(new ProviderTakeRateChangeMaterializer());
    expect(await history('8')).toEqual([[1000, 2000], [2000, 300]]);
  });

  it('keeps providers apart', async () => {
    await registerProvider('1', 500);
    await registerProvider('2', 700);
    await addChange('p1', '1', 900, 500, 0);
    await addChange('p2', '2', 800, 501, 0);
    await materializeAll(new ProviderTakeRateChangeMaterializer());
    expect(await history('1')).toEqual([[500, 900]]);
    expect(await history('2')).toEqual([[700, 800]]);
  });

  it('gives the same result when rows are materialized again (rewind / restart)', async () => {
    await registerProvider('9', 500);
    await addChange('r1', '9', 1500, 600, 0);
    await addChange('r2', '9', 2500, 700, 0);
    const m = new ProviderTakeRateChangeMaterializer();
    await materializeAll(m);
    await materializeAll(m);
    expect(await history('9')).toEqual([[500, 1500], [1500, 2500]]);
    const count = await sql('SELECT COUNT(*)::int AS n FROM "ProviderTakeRateChange"');
    expect(count.rows[0].n).toBe(2);
  });

  it('removes changes after a reorg block', async () => {
    await registerProvider('5', 500);
    await addChange('k1', '5', 1000, 800, 0);
    await addChange('k2', '5', 2000, 900, 0);
    const m = new ProviderTakeRateChangeMaterializer();
    await materializeAll(m);
    await (m as any).deleteAfterBlock('850');
    expect(await history('5')).toEqual([[500, 1000]]);
  });
});
