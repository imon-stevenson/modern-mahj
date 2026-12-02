// Optional account: who is signed in, their stats, and finished games waiting
// to upload. Kept separate from the game store so accounts never touch the
// game store's save format or its version/migrate logic.
//
// The game works with no account and no network. Finished games are queued
// here and uploaded whenever the API is reachable; the server ignores a game
// id it already has, so retrying an upload never double-counts.
import { create } from "zustand"
import { persist } from "zustand/middleware"
import type {
  AccountResponse,
  AccountStats,
  Credentials,
  GameResult,
} from "../shared/account"

type ApiResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "error"; status: number; message: string }
  | { kind: "offline" }
  // Online, but the account API didn't answer with JSON: not deployed, not
  // running locally (plain `npm run dev`), or it crashed.
  | { kind: "unavailable"; status: number | null }

async function api<T>(
  path: string,
  init: { method: "GET" | "POST"; body?: unknown },
): Promise<ApiResult<T>> {
  let res: Response
  try {
    res = await fetch(path, {
      method: init.method,
      credentials: "same-origin",
      headers:
        init.body === undefined
          ? undefined
          : { "content-type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
  } catch {
    // fetch only rejects on a network failure. If the browser still thinks
    // it's online, the server is the problem, not the connection.
    return navigator.onLine === false
      ? { kind: "offline" }
      : { kind: "unavailable", status: null }
  }
  const body = (await res.json().catch(() => null)) as
    (T & { error?: string }) | null
  if (res.ok && body) return { kind: "ok", data: body }
  // A host without the API (e.g. `vite`/`vite preview`) answers with HTML or
  // an empty 404, never a JSON error.
  if (!body) return { kind: "unavailable", status: res.status }
  return {
    kind: "error",
    status: res.status,
    message: body.error ?? "Something went wrong.",
  }
}

export type AccountState = {
  user: { username: string } | null
  stats: AccountStats | null
  // Finished games not yet uploaded, and the account they belong to.
  pendingResults: GameResult[]
  pendingFor: string | null
  // The last game id put in the queue, so a game is never queued twice.
  lastQueuedGameId: string | null
  // Not persisted.
  syncing: boolean

  // Each resolves to an error message, or null on success.
  signup: (credentials: Credentials) => Promise<string | null>
  login: (credentials: Credentials) => Promise<string | null>
  logout: () => Promise<void>
  // Re-reads the session and stats from the server. Keeps the cached account
  // when offline.
  refresh: () => Promise<void>
  queueResult: (result: GameResult) => void
  flush: () => Promise<void>
}

const OFFLINE_MESSAGE = "You're offline. Connect to the internet to sign in."

function unavailableMessage(status: number | null): string {
  if (import.meta.env.DEV) {
    return "The local account API didn't respond. Check the dev server's terminal for errors."
  }
  {
    console.log(`${status ? ` Error code: ${status}` : ""}`)
    return "Couldn't reach the account server. Please try again later."
  }
}

export const useAccountStore = create<AccountState>()(
  persist(
    (set, get) => {
      function signedIn(data: AccountResponse): void {
        const s = get()
        // Queued games from a different account are dropped, not credited to
        // whoever signs in next.
        const keepQueue = s.pendingFor === data.username
        set({
          user: { username: data.username },
          stats: { wins: data.wins, gamesPlayed: data.gamesPlayed },
          pendingResults: keepQueue ? s.pendingResults : [],
          pendingFor: data.username,
        })
        void get().flush()
      }

      // The server no longer recognizes the session (expired or revoked).
      // Keep the queue: it uploads if the same user signs back in.
      function sessionLost(): void {
        set({ user: null, stats: null })
      }

      async function authenticate(
        path: string,
        credentials: Credentials,
      ): Promise<string | null> {
        const res = await api<AccountResponse>(path, {
          method: "POST",
          body: credentials,
        })
        if (res.kind === "offline") return OFFLINE_MESSAGE
        if (res.kind === "unavailable") return unavailableMessage(res.status)
        if (res.kind === "error") return res.message
        signedIn(res.data)
        return null
      }

      return {
        user: null,
        stats: null,
        pendingResults: [],
        pendingFor: null,
        lastQueuedGameId: null,
        syncing: false,

        signup: (credentials) => authenticate("/api/auth/signup", credentials),
        login: (credentials) => authenticate("/api/auth/login", credentials),

        async logout() {
          // Sign out locally even if the request can't reach the server.
          await api("/api/auth/logout", { method: "POST" })
          set({ user: null, stats: null, pendingResults: [], pendingFor: null })
        },

        async refresh() {
          const res = await api<AccountResponse>("/api/auth/me", {
            method: "GET",
          })
          if (res.kind === "ok") signedIn(res.data)
          else if (res.kind === "error" && res.status === 401) sessionLost()
        },

        queueResult(result) {
          const s = get()
          if (!s.user || s.lastQueuedGameId === result.gameId) return
          set({
            pendingResults: [...s.pendingResults, result],
            pendingFor: s.user.username,
            lastQueuedGameId: result.gameId,
          })
          void get().flush()
        },

        async flush() {
          const s = get()
          if (!s.user || s.syncing || s.pendingResults.length === 0) return
          const batch = s.pendingResults
          set({ syncing: true })
          const res = await api<AccountResponse>("/api/games", {
            method: "POST",
            body: { results: batch },
          })
          set({ syncing: false })
          if (res.kind === "ok") {
            const sent = new Set(batch.map((r) => r.gameId))
            set({
              stats: { wins: res.data.wins, gamesPlayed: res.data.gamesPlayed },
              pendingResults: get().pendingResults.filter(
                (r) => !sent.has(r.gameId),
              ),
            })
            // A game may have finished while this upload was in flight.
            if (get().pendingResults.length > 0) void get().flush()
          } else if (res.kind === "error" && res.status === 401) {
            sessionLost()
          }
          // Offline or a server error: keep the queue for the next attempt.
        },
      }
    },
    {
      name: "user-account",
      version: 1,
      partialize: (s) => ({
        user: s.user,
        stats: s.stats,
        pendingResults: s.pendingResults,
        pendingFor: s.pendingFor,
        lastQueuedGameId: s.lastQueuedGameId,
      }),
    },
  ),
)
