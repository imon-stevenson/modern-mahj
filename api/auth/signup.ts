import { credentialsSchema } from "../../src/shared/account.js"
import { createSession, hashPassword, sessionCookie } from "../_lib/auth.js"
import { getDb } from "../_lib/db.js"
import {
  accountResponse,
  errorResponse,
  isSameOrigin,
  json,
  readJson,
} from "../_lib/http.js"

export async function POST(req: Request): Promise<Response> {
  if (!isSameOrigin(req)) return errorResponse(403, "Forbidden.")
  const parsed = credentialsSchema.safeParse(await readJson(req))
  if (!parsed.success) {
    return errorResponse(
      400,
      parsed.error.issues[0]?.message ?? "Invalid input.",
    )
  }
  const { username, password } = parsed.data
  const db = await getDb()

  const passwordHash = await hashPassword(password)
  const rs = await db.execute({
    sql: `INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)
          ON CONFLICT(username) DO NOTHING RETURNING id`,
    args: [username, passwordHash, Date.now()],
  })
  const row = rs.rows[0]
  if (!row)
    return errorResponse(409, "That username is taken. Please choose another.")

  const user = { id: Number(row.id), username }
  const token = await createSession(db, user.id)
  return json(await accountResponse(db, user), 201, {
    "set-cookie": sessionCookie(req, token),
  })
}
