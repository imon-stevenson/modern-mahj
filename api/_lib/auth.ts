// Password hashing, sessions and the session cookie.
import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto"
import { promisify } from "node:util"
import type { Client } from "@libsql/client"

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>

const KEY_LENGTH = 64
export const SESSION_COOKIE = "mahj_session"
const SESSION_DAYS = 30
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000

// Brute-force throttle: this many failures in the window locks the username.
const MAX_LOGIN_FAILURES = 10
const FAILURE_WINDOW_MS = 15 * 60 * 1000

// Stored as `scrypt$<salt hex>$<key hex>`.
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scrypt(password, salt, KEY_LENGTH)
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [scheme, saltHex, keyHex] = stored.split("$")
  if (scheme !== "scrypt" || !saltHex || !keyHex) return false
  const expected = Buffer.from(keyHex, "hex")
  const actual = await scrypt(
    password,
    Buffer.from(saltHex, "hex"),
    expected.length,
  )
  return timingSafeEqual(actual, expected)
}

// A fixed hash to verify against when the username doesn't exist, so a login
// for an unknown user costs the same time as one for a real user.
let dummyHash: Promise<string> | null = null
export function getDummyHash(): Promise<string> {
  if (!dummyHash) dummyHash = hashPassword("not-a-real-password")
  return dummyHash
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

// Creates a session and returns the raw token for the cookie. Only the
// token's hash is stored, so a database leak doesn't leak live sessions.
export async function createSession(
  db: Client,
  userId: number,
): Promise<string> {
  const token = randomBytes(32).toString("base64url")
  await db.execute({
    sql: "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
    args: [hashToken(token), userId, Date.now() + SESSION_MS],
  })
  return token
}

export async function deleteSession(db: Client, token: string): Promise<void> {
  await db.execute({
    sql: "DELETE FROM sessions WHERE token_hash = ?",
    args: [hashToken(token)],
  })
}

export type SessionUser = { id: number; username: string }

export async function getSessionUser(
  db: Client,
  req: Request,
): Promise<SessionUser | null> {
  const token = readCookie(req, SESSION_COOKIE)
  if (!token) return null
  const rs = await db.execute({
    sql: `SELECT users.id AS id, users.username AS username, sessions.expires_at AS expires_at
          FROM sessions JOIN users ON users.id = sessions.user_id
          WHERE sessions.token_hash = ?`,
    args: [hashToken(token)],
  })
  const row = rs.rows[0]
  if (!row) return null
  if (Number(row.expires_at) < Date.now()) {
    await deleteSession(db, token)
    return null
  }
  return { id: Number(row.id), username: String(row.username) }
}

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie")
  if (!header) return null
  for (const part of header.split(";")) {
    const eq = part.indexOf("=")
    if (eq === -1) continue
    if (part.slice(0, eq).trim() === name) {
      return decodeURIComponent(part.slice(eq + 1).trim())
    }
  }
  return null
}

// `Secure` is dropped only for plain-http localhost, where browsers would
// otherwise refuse to store the cookie during local development.
function cookieAttributes(req: Request): string {
  const insecure = new URL(req.url).protocol === "http:"
  return `HttpOnly; SameSite=Lax; Path=/${insecure ? "" : "; Secure"}`
}

export function sessionCookie(req: Request, token: string): string {
  return `${SESSION_COOKIE}=${token}; ${cookieAttributes(req)}; Max-Age=${SESSION_MS / 1000}`
}

export function clearedSessionCookie(req: Request): string {
  return `${SESSION_COOKIE}=; ${cookieAttributes(req)}; Max-Age=0`
}

// Returns true when the username has too many recent failed logins.
export async function isLoginLocked(
  db: Client,
  username: string,
): Promise<boolean> {
  const rs = await db.execute({
    sql: "SELECT count, window_start FROM login_failures WHERE username = ?",
    args: [username],
  })
  const row = rs.rows[0]
  if (!row) return false
  if (Date.now() - Number(row.window_start) > FAILURE_WINDOW_MS) return false
  return Number(row.count) >= MAX_LOGIN_FAILURES
}

export async function recordLoginFailure(
  db: Client,
  username: string,
): Promise<void> {
  const now = Date.now()
  await db.execute({
    sql: `INSERT INTO login_failures (username, count, window_start) VALUES (?, 1, ?)
          ON CONFLICT(username) DO UPDATE SET
            count = CASE WHEN ? - window_start > ? THEN 1 ELSE count + 1 END,
            window_start = CASE WHEN ? - window_start > ? THEN ? ELSE window_start END`,
    args: [username, now, now, FAILURE_WINDOW_MS, now, FAILURE_WINDOW_MS, now],
  })
}

export async function clearLoginFailures(
  db: Client,
  username: string,
): Promise<void> {
  await db.execute({
    sql: "DELETE FROM login_failures WHERE username = ?",
    args: [username],
  })
}
