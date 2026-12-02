import {
  clearedSessionCookie,
  deleteSession,
  readCookie,
  SESSION_COOKIE,
} from "../_lib/auth.js"
import { getDb } from "../_lib/db.js"
import { errorResponse, isSameOrigin, json } from "../_lib/http.js"

export async function POST(req: Request): Promise<Response> {
  if (!isSameOrigin(req)) return errorResponse(403, "Forbidden.")
  const token = readCookie(req, SESSION_COOKIE)
  if (token) await deleteSession(await getDb(), token)
  return json({ ok: true }, 200, { "set-cookie": clearedSessionCookie(req) })
}
