import { createClient, type Client, type InStatement, type Row } from '@libsql/client';
import path from 'path';
import fs from 'fs';

let clientInstance: Client | null = null;

export function getDatabasePath(): string {
  const dataDir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  return path.join(dataDir, 'gowtham_erp.sqlite');
}

export function getDatabaseClient(customPath?: string): Client {
  if (clientInstance && !customPath) {
    return clientInstance;
  }

  const dbPath = customPath || getDatabasePath();
  const dbUrl = `file:${dbPath}`;

  const client = createClient({
    url: dbUrl,
  });

  // Enable WAL mode, in-memory temp store, and 64MB cache for maximum query throughput
  client.execute('PRAGMA journal_mode = WAL;').catch(() => {});
  client.execute('PRAGMA synchronous = NORMAL;').catch(() => {});
  client.execute('PRAGMA cache_size = -64000;').catch(() => {});
  client.execute('PRAGMA temp_store = MEMORY;').catch(() => {});

  if (!customPath) {
    clientInstance = client;
  }

  return client;
}

/**
 * Helper to run single query with parameters
 */
export async function execute(
  statement: InStatement,
  client?: Client
): Promise<{ rows: Row[]; rowsAffected: number; lastInsertRowid?: bigint }> {
  const c = client || getDatabaseClient();
  const result = await c.execute(statement);
  return {
    rows: result.rows,
    rowsAffected: result.rowsAffected,
    lastInsertRowid: result.lastInsertRowid,
  };
}

/**
 * Helper to fetch a single row typed
 */
export async function queryOne<T = Record<string, any>>(
  statement: InStatement,
  client?: Client
): Promise<T | null> {
  const res = await execute(statement, client);
  if (res.rows.length === 0) return null;
  return (res.rows[0] as unknown) as T;
}

/**
 * Helper to fetch multiple rows typed
 */
export async function queryAll<T = Record<string, any>>(
  statement: InStatement,
  client?: Client
): Promise<T[]> {
  const res = await execute(statement, client);
  return (res.rows as unknown) as T[];
}

/**
 * Helper to execute multiple statements in a single batch
 */
export async function batch(
  statements: InStatement[],
  client?: Client
): Promise<void> {
  const c = client || getDatabaseClient();
  await c.batch(statements, 'write');
}
