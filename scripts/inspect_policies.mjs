import { createClient } from '@libsql/client';
import path from 'path';

const dbPath = path.resolve(process.cwd(), 'data', 'gowtham_erp.sqlite');
const client = createClient({ url: `file:${dbPath}` });

async function main() {
  console.log('=== COMPANY SALARY POLICIES ===');
  const policies = await client.execute('SELECT * FROM company_salary_policies');
  console.log(policies.rows);

  console.log('\n=== CLIENT COMPANIES ===');
  const clients = await client.execute('SELECT id, name, code FROM client_companies');
  console.log(clients.rows);
}

main().catch(console.error);
