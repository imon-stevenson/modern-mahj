import { getSessionUser } from "../_lib/auth.js"
import { getDb } from "../_lib/db.js"
import { accountResponse, errorResponse, json } from "../_lib/http.js"

// The signed-in user and their stats, or 401 for a guest.
export async function GET(req: Request): Promise<Response> {
  const db = await getDb()
  const user = await getSessionUser(db, req)
  if (!user) return errorResponse(401, "User not signed in.")
  return json(await accountResponse(db, user))
}
