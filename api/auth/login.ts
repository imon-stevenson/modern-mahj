import { credentialsSchema } from "../../src/shared/account.js"
import {
  clearLoginFailures,
  createSession,
  getDummyHash,
  isLoginLocked,
  recordLoginFailure,
  sessionCookie,
  verifyPassword,
} from "../_lib/auth.js"
import { getDb } from "../_lib/db.js"
import {
  accountResponse,
  errorResponse,
  isSameOrigin,
  json,
  readJson,
} from "../_lib/http.js"

const INVALID = "Invalid username or password."

export async function POST(req: Request): Promise<Response> {
  if (!isSameOrigin(req)) return errorResponse(403, "Forbidden.")
  const parsed = credentialsSchema.safeParse(await readJson(req))
  // Don't reveal which rule failed: a login is just right or wrong.
  if (!parsed.success) return errorResponse(401, INVALID)
  const { username, password } = parsed.data
  const db = await getDb()

  if (await isLoginLocked(db, username)) {
    return errorResponse(
      429,
      "Too many failed attempts. Try again in a few minutes.",
    )
  }

  const rs = await db.execute({
    sql: "SELECT id, username, password_hash FROM users WHERE username = ?",
    args: [username],
  })
  const row = rs.rows[0]
  const ok = await verifyPassword(
    password,
    row ? String(row.password_hash) : await getDummyHash(),
  )
  if (!row || !ok) {
    await recordLoginFailure(db, username)
    return errorResponse(401, INVALID)
  }

  await clearLoginFailures(db, username)
  const user = { id: Number(row.id), username: String(row.username) }
  const token = await createSession(db, user.id)
  return json(await accountResponse(db, user), 200, {
    "set-cookie": sessionCookie(req, token),
  })
}
