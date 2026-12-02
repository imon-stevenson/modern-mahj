// Shared between the browser app and the Vercel API (`api/`): request
// validation and response shapes for accounts and recorded game results.
// Keep this file free of React, DOM and Node imports!
import { z } from "zod"

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9_]{3,20}$/,
    "Your username must be 3–20 letters, numbers, or underscores.",
  )

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(200, "Password must be fewer than 200 characters.")

export const credentialsSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
})
export type Credentials = z.infer<typeof credentialsSchema>

export const gameResultKindSchema = z.enum(["win", "loss", "wall"])
export type GameResultKind = z.infer<typeof gameResultKindSchema>

export const gameResultSchema = z.object({
  gameId: z.string().min(1).max(64),
  result: gameResultKindSchema,
  cardYear: z.string().max(16),
  difficulty: z.string().max(32),
  finishedAt: z.number().int().nonnegative(),
})
export type GameResult = z.infer<typeof gameResultSchema>

// A batch upload from the offline queue.
export const gameResultBatchSchema = z.object({
  results: z.array(gameResultSchema).min(1).max(500),
})

export type AccountStats = {
  wins: number
  gamesPlayed: number
}

export type AccountResponse = AccountStats & {
  username: string
}
