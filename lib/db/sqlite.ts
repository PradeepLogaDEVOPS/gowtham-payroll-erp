import { createClient, type Client, type InStatement, type Row } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';

let clientInstance: Client | null = null;
const pragmaInitPromises = new WeakMap<Client, Promise<void>>();
const rawExecuteMap = new WeakMap<Client, Client['execute']>();

/**
 * Ensures required SQLite PRAGMAs are applied and awaited once per Client instance.
 * Concurrent callers share the exact same in-flight promise; failures clear the entry so retries succeed.
 */
export async function ensureClientPragmas(client: Client): Promise<void> {
  const existing = pragmaInitPromises.get(client);
  if (existing) {
    return existing;
  }

  const rawExecute = rawExecuteMap.get(client) || client.execute.bind(client);

  let initPromise!: Promise<void>;
  initPromise = (async () => {
    try {
      await rawExecute('PRAGMA foreign_keys = ON;');
      await rawExecute('PRAGMA journal_mode = WAL;');
      await rawExecute('PRAGMA synchronous = NORMAL;');
      await rawExecute('PRAGMA cache_size = -64000;');
      await rawExecute('PRAGMA temp_store = MEMORY;');
      await rawExecute('PRAGMA busy_timeout = 5000;');
    } catch (err) {
      if (pragmaInitPromises.get(client) === initPromise) {
        pragmaInitPromises.delete(client);
      }
      throw err;
    }
  })();

  pragmaInitPromises.set(client, initPromise);
  return initPromise;
}

export function isTestEnvironment(): boolean {
  return Boolean(process.env.VITEST || process.env.NODE_ENV === 'test' || process.env.PLAYWRIGHT_TEST);
}

export function getProductionDatabasePath(): string {
  return path.resolve(process.cwd(), 'data', 'gowtham_erp.sqlite');
}

function normalizePathForComparison(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  let canonical = resolved;
  try {
    if (fs.existsSync(resolved)) {
      canonical = fs.realpathSync(resolved);
    }
  } catch {
    canonical = resolved;
  }
  return process.platform === 'win32' ? canonical.toLowerCase() : canonical;
}

/**
 * Fail-closed guard: tests must never open or modify the live production SQLite database,
 * even when referenced via relative paths, symlinks, or PAYROLL_DB_PATH.
 */
export function assertSafeDatabasePath(dbPath: string): void {
  if (!isTestEnvironment()) return;
  if (!dbPath || !dbPath.trim()) {
    throw new Error('Safety guard: Empty database path is blocked in test environments.');
  }
  const resolvedNorm = normalizePathForComparison(dbPath);
  const prodNorm = normalizePathForComparison(getProductionDatabasePath());
  if (resolvedNorm === prodNorm) {
    throw new Error(
      `Safety guard: Test execution is strictly blocked from accessing the live production database (${getProductionDatabasePath()}). Use an isolated test database path.`
    );
  }
}

export function getDatabasePath(): string {
  if (isTestEnvironment()) {
    if (!process.env.PAYROLL_DB_PATH || !process.env.PAYROLL_DB_PATH.trim()) {
      throw new Error(
        'Safety guard: Tests must explicitly set PAYROLL_DB_PATH to an isolated database instead of defaulting to live gowtham_erp.sqlite.'
      );
    }
    const resolved = path.resolve(process.env.PAYROLL_DB_PATH);
    assertSafeDatabasePath(resolved);
    return resolved;
  }
  if (process.env.PAYROLL_DB_PATH) {
    return path.resolve(process.env.PAYROLL_DB_PATH);
  }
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

  const dbPath = customPath ? path.resolve(customPath) : getDatabasePath();
  assertSafeDatabasePath(dbPath);
  const dbUrl = `file:${dbPath}`;

  const client = createClient({
    url: dbUrl,
    timeout: 5000,
  });

  const rawExecute = client.execute.bind(client);
  const rawBatch = client.batch.bind(client);
  const rawExecuteMultiple = client.executeMultiple.bind(client);
  const rawTransaction = client.transaction.bind(client);

  rawExecuteMap.set(client, rawExecute);

  // Wrap query/transaction methods so PRAGMA initialization is always awaited before queries begin
  client.execute = (async (...args: Parameters<Client['execute']>) => {
    await ensureClientPragmas(client);
    return rawExecute(...args);
  }) as Client['execute'];

  client.batch = (async (...args: Parameters<Client['batch']>) => {
    await ensureClientPragmas(client);
    return rawBatch(...args);
  }) as Client['batch'];

  client.executeMultiple = (async (...args: Parameters<Client['executeMultiple']>) => {
    await ensureClientPragmas(client);
    return rawExecuteMultiple(...args);
  }) as Client['executeMultiple'];

  client.transaction = (async (...args: Parameters<Client['transaction']>) => {
    await ensureClientPragmas(client);
    return rawTransaction(...args);
  }) as Client['transaction'];

  // Kick off eager PRAGMA warmup; callers await the shared promise via ensureClientPragmas
  ensureClientPragmas(client).catch(() => {});

  if (!customPath) {
    clientInstance = client;
  }

  return client;
}

/**
 * Create a WAL-consistent SQLite backup and verify SHA-256 + PRAGMA integrity_check.
 * Never overwrites an existing backup or production database.
 */
export async function createVerifiedSqliteBackup(
  sourcePath: string,
  backupPath: string
): Promise<{ backupPath: string; sha256: string; integrity: string }> {
  const srcResolved = path.resolve(sourcePath);
  const dstResolved = path.resolve(backupPath);
  if (!fs.existsSync(srcResolved)) {
    throw new Error(`Backup source database not found: ${srcResolved}`);
  }
  if (normalizePathForComparison(dstResolved) === normalizePathForComparison(getProductionDatabasePath())) {
    throw new Error('Safety guard: Refusing to write backup over live production database.');
  }

  const srcClient = createClient({ url: `file:${srcResolved}` });
  try {
    await srcClient.execute('PRAGMA wal_checkpoint(TRUNCATE);');
  } finally {
    srcClient.close();
  }

  fs.mkdirSync(path.dirname(dstResolved), { recursive: true });
  fs.copyFileSync(srcResolved, dstResolved);

  const srcHash = crypto.createHash('sha256').update(fs.readFileSync(srcResolved)).digest('hex');
  const verification = await verifySqliteBackup(dstResolved, srcHash);
  return { backupPath: dstResolved, sha256: verification.sha256, integrity: verification.integrity };
}

export async function verifySqliteBackup(
  backupPath: string,
  expectedSha256?: string
): Promise<{ sha256: string; integrity: string }> {
  const resolved = path.resolve(backupPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Backup file not found: ${resolved}`);
  }
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(resolved)).digest('hex');
  if (expectedSha256 && sha256 !== expectedSha256) {
    throw new Error(`Backup SHA-256 mismatch: expected ${expectedSha256}, got ${sha256}`);
  }
  const client = createClient({ url: `file:${resolved}` });
  try {
    const res = await client.execute('PRAGMA integrity_check;');
    const integrity = String(res.rows[0]?.integrity_check || 'unknown');
    if (integrity !== 'ok') {
      throw new Error(`Backup integrity check failed: ${integrity}`);
    }
    return { sha256, integrity };
  } finally {
    client.close();
  }
}

/**
 * Helper to run single query with parameters
 */
export async function execute(
  statement: InStatement,
  client?: Client
): Promise<{ rows: Row[]; rowsAffected: number; lastInsertRowid?: bigint }> {
  const c = client || getDatabaseClient();
  await ensureClientPragmas(c);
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
  statement: InStatement | string,
  argsOrClient?: any[] | Client,
  client?: Client
): Promise<T | null> {
  let inStmt: InStatement;
  let c: Client | undefined;
  if (typeof statement === 'string' && Array.isArray(argsOrClient)) {
    inStmt = { sql: statement, args: argsOrClient };
    c = client;
  } else {
    inStmt = statement as InStatement;
    c = argsOrClient as Client | undefined;
  }
  const res = await execute(inStmt, c);
  if (res.rows.length === 0) return null;
  return (res.rows[0] as unknown) as T;
}

/**
 * Helper to fetch multiple rows typed
 */
export async function queryAll<T = Record<string, any>>(
  statement: InStatement | string,
  argsOrClient?: any[] | Client,
  client?: Client
): Promise<T[]> {
  let inStmt: InStatement;
  let c: Client | undefined;
  if (typeof statement === 'string' && Array.isArray(argsOrClient)) {
    inStmt = { sql: statement, args: argsOrClient };
    c = client;
  } else {
    inStmt = statement as InStatement;
    c = argsOrClient as Client | undefined;
  }
  const res = await execute(inStmt, c);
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
  await ensureClientPragmas(c);
  await c.batch(statements, 'write');
}
