import fs from 'fs';
import path from 'path';
import { createClient } from '@libsql/client';

const src = path.resolve(process.cwd(), 'data/gowtham_erp.sqlite');
const client = createClient({ url: `file:${src.replace(/\\/g, '/')}` });
await client.execute('PRAGMA wal_checkpoint(TRUNCATE)');

const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
const dst = path.resolve(process.cwd(), `backups/gowtham_erp_pre_tab_b_bulk_import_${timestamp}.sqlite`);

fs.copyFileSync(src, dst);
console.log('Copied database to:', dst);

const stats = fs.statSync(dst);
console.log('Backup file size:', (stats.size / 1024 / 1024).toFixed(2), 'MB');

const testClient = createClient({ url: `file:${dst.replace(/\\/g, '/')}` });
const res = await testClient.execute('SELECT COUNT(*) as count FROM employees');
console.log('✓ Backup verified readable. Employee count:', res.rows[0].count);
