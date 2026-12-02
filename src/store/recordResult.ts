// Records each finished game for a signed-in player. A single subscription
// on the game store covers every way a game can end (human Mahjong, a bot's
// Mahjong, a winning call, a wall game).
import type { Seat } from "../game/types"
import type { GameResultKind } from "../shared/account"
import { useAccountStore } from "./account"
import { useMahjStore } from "./index"

export function resultForWinner(winner: Seat | null): GameResultKind {
  if (winner === null) return "wall"
  return winner === "east" ? "win" : "loss"
}

// Starts recording results. Returns a function that stops it.
export function startResultRecording(): () => void {
  return useMahjStore.subscribe((state, prev) => {
    if (state.phase !== "ended" || prev.phase === "ended") return
    // Saves from before game ids existed can't be recorded safely.
    if (!state.gameId) return
    useAccountStore.getState().queueResult({
      gameId: state.gameId,
      result: resultForWinner(state.winner),
      cardYear: String(state.cardYear),
      difficulty: state.difficulty,
      finishedAt: Date.now(),
    })
  })
}

// Starts recording, checks the session, and uploads any queued games now and
// whenever the browser comes back online. Call once at app start.
export function startAccountSync(): () => void {
  const stopRecording = startResultRecording()
  // Guests who have never signed in make no network requests at all.
  const sync = () => {
    const account = useAccountStore.getState()
    if (account.user || account.pendingFor) void account.refresh()
  }
  sync()
  const onOnline = () => sync()
  window.addEventListener("online", onOnline)
  return () => {
    stopRecording()
    window.removeEventListener("online", onOnline)
  }
}
