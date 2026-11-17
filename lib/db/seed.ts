import bcrypt from 'bcryptjs';
import type { Client } from '@libsql/client';
import { getDatabaseClient, execute, queryOne } from './sqlite';
import { initDatabase } from './schema';
import { LOCAL_DEMO_CREDENTIALS } from '../local/seed';

export async function seedInitialAdmin(client?: Client): Promise<{ created: boolean; email: string }> {
  const c = client || getDatabaseClient();
  await initDatabase(c);

  const existingAdmin = await queryOne<{ id: string }>(
    {
      sql: 'SELECT id FROM users WHERE email = ?',
      args: [LOCAL_DEMO_CREDENTIALS.email],
    },
    c
  );

  if (existingAdmin) {
    return { created: false, email: LOCAL_DEMO_CREDENTIALS.email };
  }

  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash(LOCAL_DEMO_CREDENTIALS.password, salt);
  const now = new Date().toISOString();

  await execute(
    {
      sql: `INSERT INTO users (id, email, password_hash, display_name, role, is_active, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        'admin-local',
        LOCAL_DEMO_CREDENTIALS.email,
        passwordHash,
        'Gowtham Admin (Demo)',
        'superAdmin',
        1,
        now,
        now,
      ],
    },
    c
  );

  return { created: true, email: LOCAL_DEMO_CREDENTIALS.email };
}
