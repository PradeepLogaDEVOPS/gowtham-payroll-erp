-- Migration 017: Allow 'admin' role in users table alongside 'superAdmin'
-- PRAGMA foreign_keys is configured outside any transaction so SQLite honors it.

PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS users_new (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('superAdmin', 'admin', 'hrAdmin', 'operations', 'payrollFinance')),
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

INSERT INTO users_new (id, email, password_hash, display_name, role, is_active, created_at, updated_at)
SELECT id, email, password_hash, display_name, role, is_active, created_at, updated_at
FROM users;

DROP TABLE users;

ALTER TABLE users_new RENAME TO users;

PRAGMA foreign_keys = ON;
