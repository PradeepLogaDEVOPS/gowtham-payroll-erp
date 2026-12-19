export interface ClassifiedDbError {
  code:
    | 'DB_DUPLICATE_RECORD'
    | 'DB_FOREIGN_KEY_VIOLATION'
    | 'DB_CONSTRAINT_VIOLATION'
    | 'DB_SCHEMA_MISMATCH'
    | 'DB_MIGRATION_ERROR'
    | 'DB_BUSY_LOCKED';
  statusCode: number;
  userMessage: string;
  diagnosticMessage: string;
}

/**
 * Classifies SQLite / libsql errors into structured error codes and safe user-facing messages
 * without exposing raw SQL statements or internal file paths to end users.
 */
export function classifyDatabaseError(err: unknown, context?: { module?: string; operation?: string }): ClassifiedDbError | null {
  if (!err || typeof err !== 'object') return null;

  const e = err as { code?: string; rawCode?: number; message?: string; cause?: { code?: string; message?: string } };
  const code = String(e.code || e.cause?.code || '');
  const msg = String(e.message || e.cause?.message || '');
  const lower = msg.toLowerCase();

  const isSqlite =
    code.startsWith('SQLITE_') ||
    lower.includes('sqlite_') ||
    lower.includes('no such column') ||
    lower.includes('no such table') ||
    lower.includes('constraint failed');

  if (!isSqlite) return null;

  const tag = [context?.module, context?.operation].filter(Boolean).join(':') || 'database';

  if (code.includes('UNIQUE') || code.includes('PRIMARYKEY') || lower.includes('unique constraint failed')) {
    return {
      code: 'DB_DUPLICATE_RECORD',
      statusCode: 409,
      userMessage: 'A matching record already exists. Duplicate entries are not permitted.',
      diagnosticMessage: `[${tag}] ${code}: ${msg}`,
    };
  }

  if (code.includes('FOREIGNKEY') || lower.includes('foreign key constraint failed')) {
    return {
      code: 'DB_FOREIGN_KEY_VIOLATION',
      statusCode: 400,
      userMessage: 'Referenced company, employee, or parent record was not found or is still in use.',
      diagnosticMessage: `[${tag}] ${code}: ${msg}`,
    };
  }

  if (code.includes('NOTNULL') || code.includes('CHECK') || lower.includes('constraint failed')) {
    return {
      code: 'DB_CONSTRAINT_VIOLATION',
      statusCode: 400,
      userMessage: 'One or more required fields are missing or outside allowed values.',
      diagnosticMessage: `[${tag}] ${code}: ${msg}`,
    };
  }

  if (lower.includes('no such column') || lower.includes('no such table')) {
    return {
      code: 'DB_SCHEMA_MISMATCH',
      statusCode: 500,
      userMessage: 'Database schema requires synchronization. Please contact an administrator to run pending migrations.',
      diagnosticMessage: `[${tag}] ${code}: ${msg}`,
    };
  }

  if (code.includes('BUSY') || code.includes('LOCKED') || lower.includes('database is locked')) {
    return {
      code: 'DB_BUSY_LOCKED',
      statusCode: 503,
      userMessage: 'Database is temporarily busy. Please retry your request.',
      diagnosticMessage: `[${tag}] ${code}: ${msg}`,
    };
  }

  return {
    code: 'DB_CONSTRAINT_VIOLATION',
    statusCode: 500,
    userMessage: 'A database operation failed safely without modifying records.',
    diagnosticMessage: `[${tag}] ${code}: ${msg}`,
  };
}
