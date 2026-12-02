import { gameResultBatchSchema } from "../src/shared/account.js"
import { getSessionUser } from "./_lib/auth.js"
import { getDb } from "./_lib/db.js"
import {
  accountResponse,
  errorResponse,
  isSameOrigin,
  json,
  readJson,
} from "./_lib/http.js"

// Records a batch of finished games for the signed-in user. Uploads are
// retried from the client's offline queue, so a game id already on file is
// ignored rather than counted twice.
export async function POST(req: Request): Promise<Response> {
  if (!isSameOrigin(req)) return errorResponse(403, "Forbidden.")
  const db = await getDb()
  const user = await getSessionUser(db, req)
  if (!user) return errorResponse(401, "User not signed in.")

  const parsed = gameResultBatchSchema.safeParse(await readJson(req))
  if (!parsed.success) {
    return errorResponse(
      400,
      parsed.error.issues[0]?.message ?? "Invalid input.",
    )
  }

  await db.batch(
    parsed.data.results.map((r) => ({
      sql: `INSERT OR IGNORE INTO games
              (user_id, game_id, result, card_year, difficulty, finished_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      args: [
        user.id,
        r.gameId,
        r.result,
        r.cardYear,
        r.difficulty,
        r.finishedAt,
      ],
    })),
    "write",
  )
  return json(await accountResponse(db, user))
}
