import { DatabaseSync } from 'node:sqlite'
import { chmodSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const serverDir = dirname(fileURLToPath(import.meta.url))
const dataDir = join(serverDir, 'data')
mkdirSync(dataDir, { recursive: true })

const dbPath = join(dataDir, 'studyloop.sqlite')
export const db = new DatabaseSync(dbPath) // Öppnar lokal SQLite-databas

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    education TEXT,
    university TEXT,
    program_year TEXT,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );
`)

const userColumns = db.prepare('PRAGMA table_info(users)').all() as { name: string }[]
if (!userColumns.some((column) => column.name === 'supabase_user_id')) {
  db.exec('ALTER TABLE users ADD COLUMN supabase_user_id TEXT')
}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_supabase_user_id_idx ON users(supabase_user_id) WHERE supabase_user_id IS NOT NULL')

// Restrict the database file to the owner where the filesystem supports it
// (POSIX only — a no-op, not an error, on filesystems/OSes that don't).
try { chmodSync(dbPath, 0o600) } catch { /* unsupported on this platform; not fatal */ }

export interface UserRow {
  id: string
  name: string
  email: string
  education: string | null
  university: string | null
  program_year: string | null
  password_hash: string
  password_salt: string
  created_at: string
  supabase_user_id?: string | null
}
