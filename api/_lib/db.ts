// Database access for the API. Turso (hosted libSQL/SQLite) in production;
// a local SQLite file in development and an in-memory database in tests.
import { createClient, type Client } from "@libsql/client"

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_user_id ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS games (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_id TEXT NOT NULL,
    result TEXT NOT NULL CHECK (result IN ('win', 'loss', 'wall')),
    card_year TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    finished_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, game_id)
  )`,
  // Failed logins per username, for a simple brute-force throttle.
  `CREATE TABLE IF NOT EXISTS login_failures (
    username TEXT PRIMARY KEY COLLATE NOCASE,
    count INTEGER NOT NULL,
    window_start INTEGER NOT NULL
  )`,
]

let client: Client | null = null
let ready: Promise<void> | null = null

function createDefaultClient(): Client {
  const url = process.env.TURSO_DATABASE_URL ?? "file:local.db"
  const authToken = process.env.TURSO_AUTH_TOKEN
  return createClient(authToken ? { url, authToken } : { url })
}

// Returns a client whose schema has been created. The schema statements are
// idempotent, so running them once per cold start is safe.
export async function getDb(): Promise<Client> {
  if (!client) client = createDefaultClient()
  if (!ready) {
    const c = client
    ready = c.batch(SCHEMA, "write").then(() => undefined)
    ready.catch(() => {
      ready = null
    })
  }
  await ready
  return client
}

// Tests swap in an isolated database (e.g. `:memory:`).
export function setDbForTesting(next: Client): void {
  client = next
  ready = null
}
