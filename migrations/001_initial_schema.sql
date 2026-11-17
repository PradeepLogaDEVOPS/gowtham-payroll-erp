-- Migration 001: Initial Core Schema (18 Tables)
-- PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS database_migration_history (
    id TEXT PRIMARY KEY,
    version INTEGER UNIQUE NOT NULL,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL,
    execution_time_ms INTEGER NOT NULL,
    checksum TEXT
);
