/**
 * The database: one SQLite file in the volume, opened once, migrated on boot.
 *
 * Migrations are numbered and recorded, so starting the service twice is safe and a new one applies on
 * the next start without a manual step. Every statement runs inside a transaction; a failed migration
 * leaves the database exactly as it was.
 */
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";

export type Db = DatabaseSync;

interface Migration {
  version: number;
  name: string;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "accounts, workspaces, sessions, invites, canvases",
    sql: `
      CREATE TABLE users (
        id            TEXT PRIMARY KEY,
        email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name          TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        cursor_colour TEXT NOT NULL,
        created_at    TEXT NOT NULL
      );

      CREATE TABLE workspaces (
        id         TEXT PRIMARY KEY,
        name       TEXT NOT NULL,
        slug       TEXT NOT NULL UNIQUE,
        created_by TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL
      );

      CREATE TABLE memberships (
        user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        role         TEXT NOT NULL CHECK (role IN ('owner', 'member')),
        created_at   TEXT NOT NULL,
        PRIMARY KEY (user_id, workspace_id)
      );

      CREATE TABLE sessions (
        id           TEXT PRIMARY KEY,
        user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at   TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        expires_at   TEXT NOT NULL,
        revoked_at   TEXT,
        user_agent   TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX sessions_user ON sessions(user_id);

      CREATE TABLE invites (
        id           TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        token_hash   TEXT NOT NULL UNIQUE,
        created_by   TEXT NOT NULL REFERENCES users(id),
        created_at   TEXT NOT NULL,
        expires_at   TEXT NOT NULL,
        used_at      TEXT,
        used_by      TEXT
      );

      CREATE TABLE canvases (
        id           TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        name         TEXT NOT NULL,
        created_by   TEXT NOT NULL REFERENCES users(id),
        created_at   TEXT NOT NULL,
        updated_at   TEXT NOT NULL
      );
      CREATE INDEX canvases_workspace ON canvases(workspace_id);

      CREATE TABLE login_attempts (
        id  INTEGER PRIMARY KEY AUTOINCREMENT,
        key TEXT NOT NULL,
        at  TEXT NOT NULL
      );
      CREATE INDEX login_attempts_key ON login_attempts(key, at);
    `,
  },
];

export function openDatabase(dataDir: string, file = "collabboard.db"): Db {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, file));
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 4000;");
  migrate(db);
  return db;
}

export function migrate(db: Db): { applied: number[]; current: number } {
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);");
  const done = new Set(
    db
      .prepare("SELECT version FROM schema_migrations")
      .all()
      .map((row) => Number(row.version)),
  );
  const applied: number[] = [];
  for (const migration of MIGRATIONS) {
    if (done.has(migration.version)) continue;
    db.exec("BEGIN");
    try {
      db.exec(migration.sql);
      db.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)").run(migration.version, migration.name, new Date().toISOString());
      db.exec("COMMIT");
      applied.push(migration.version);
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  const row = db.prepare("SELECT MAX(version) AS version FROM schema_migrations").get();
  return { applied, current: Number(row?.version ?? 0) };
}
