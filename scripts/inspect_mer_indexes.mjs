import { createClient } from '@libsql/client';
import path from 'path';

const dbPath = path.resolve(process.cwd(), 'data', 'gowtham_erp.sqlite');
const client = createClient({ url: `file:${dbPath}` });

async function main() {
  const indexes = await client.execute("PRAGMA index_list(monthly_earnings_records)");
  console.log('monthly_earnings_records indexes:', indexes.rows);

  const createTable = await client.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='monthly_earnings_records'");
  console.log('monthly_earnings_records SQL:\n', createTable.rows[0]?.sql);
}

main().catch(console.error);
