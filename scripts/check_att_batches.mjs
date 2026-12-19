import { createClient } from '@libsql/client';

const client = createClient({
  url: 'file:data/gowtham_erp.sqlite',
});

async function check() {
  console.log('=== CHECK ATTENDANCE IMPORT BATCHES & APPROVALS ===');
  const batches = await client.execute("SELECT * FROM attendance_import_batches");
  console.log('Batches:', batches.rows);

  const approvals = await client.execute("SELECT * FROM attendance_approvals");
  console.log('Approvals:', approvals.rows);

  const templates = await client.execute("SELECT * FROM attendance_import_templates");
  console.log('Templates:', templates.rows);
}

check().catch(console.error);
