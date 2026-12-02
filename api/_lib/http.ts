// Small helpers shared by the API handlers.
import type { Client } from "@libsql/client"
import type { AccountResponse, AccountStats } from "../../src/shared/account.js"

export function json(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...headers,
    },
  })
}

export function errorResponse(status: number, error: string): Response {
  return json({ error }, status)
}

// Parses a JSON body, or returns null when it is missing or malformed.
export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json()
  } catch {
    return null
  }
}

// Rejects cross-site POSTs. SameSite=Lax already keeps the session cookie
// off cross-site POSTs; this is a second, explicit guard.
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin")
  if (!origin) return true
  return origin === new URL(req.url).origin
}

export async function getStats(
  db: Client,
  userId: number,
): Promise<AccountStats> {
  const rs = await db.execute({
    sql: `SELECT COUNT(*) AS played,
                 COALESCE(SUM(CASE WHEN result = 'win' THEN 1 ELSE 0 END), 0) AS wins
          FROM games WHERE user_id = ?`,
    args: [userId],
  })
  const row = rs.rows[0]
  return {
    gamesPlayed: Number(row?.played ?? 0),
    wins: Number(row?.wins ?? 0),
  }
}

export async function accountResponse(
  db: Client,
  user: { id: number; username: string },
): Promise<AccountResponse> {
  return { username: user.username, ...(await getStats(db, user.id)) }
}
