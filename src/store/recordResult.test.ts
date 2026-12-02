import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useMahjStore } from "./index"
import { useAccountStore } from "./account"
import { resultForWinner, startResultRecording } from "./recordResult"

type FetchResponse = { status: number; body: unknown }

// Queue of canned API responses; `"offline"` makes fetch reject like a
// network failure.
let responses: (FetchResponse | "offline")[] = []
const fetchMock = vi.fn(async () => {
  const next = responses.shift() ?? "offline"
  if (next === "offline") throw new TypeError("Failed to fetch")
  return new Response(JSON.stringify(next.body), { status: next.status })
})

const flushPromises = () => new Promise((r) => setTimeout(r, 0))

function endGame(gameId: string | null, winner: "east" | "south" | null): void {
  useMahjStore.setState({ phase: "play", gameId, winner: null })
  useMahjStore.setState({ phase: "ended", gameId, winner })
}

function signInLocally(username = "alice"): void {
  useAccountStore.setState({
    user: { username },
    stats: { wins: 0, gamesPlayed: 0 },
    pendingFor: username,
  })
}

let stop: () => void

beforeEach(() => {
  responses = []
  fetchMock.mockClear()
  vi.stubGlobal("fetch", fetchMock)
  useAccountStore.setState({
    user: null,
    stats: null,
    pendingResults: [],
    pendingFor: null,
    lastQueuedGameId: null,
    syncing: false,
  })
  useMahjStore.setState({ phase: "setup", gameId: null, winner: null })
  stop = startResultRecording()
})

afterEach(() => {
  stop()
  vi.unstubAllGlobals()
})

describe("resultForWinner", () => {
  it("maps East to a win, a bot to a loss and no winner to a wall game", () => {
    expect(resultForWinner("east")).toBe("win")
    expect(resultForWinner("west")).toBe("loss")
    expect(resultForWinner(null)).toBe("wall")
  })
})

describe("recording finished games", () => {
  it("does nothing for a guest", async () => {
    endGame("g1", "east")
    await flushPromises()
    expect(useAccountStore.getState().pendingResults).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("skips games from old saves that have no game id", () => {
    signInLocally()
    endGame(null, "east")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("uploads a finished game and updates stats", async () => {
    signInLocally()
    responses.push({
      status: 200,
      body: { username: "alice", wins: 1, gamesPlayed: 1 },
    })
    endGame("g1", "east")
    await flushPromises()
    const s = useAccountStore.getState()
    expect(s.pendingResults).toEqual([])
    expect(s.stats).toEqual({ wins: 1, gamesPlayed: 1 })
    const body = JSON.parse(
      (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]
        .body as string,
    )
    expect(body.results[0]).toMatchObject({ gameId: "g1", result: "win" })
  })

  it("records each game only once, even if it re-enters the ended phase", async () => {
    signInLocally()
    responses.push({
      status: 200,
      body: { username: "alice", wins: 0, gamesPlayed: 1 },
    })
    endGame("g1", "south")
    await flushPromises()
    endGame("g1", "south")
    await flushPromises()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe("offline queue", () => {
  it("keeps results while offline and uploads them later", async () => {
    signInLocally()
    endGame("g1", "east")
    await flushPromises()
    endGame("g2", null)
    await flushPromises()
    expect(
      useAccountStore.getState().pendingResults.map((r) => r.gameId),
    ).toEqual(["g1", "g2"])

    responses.push({
      status: 200,
      body: { username: "alice", wins: 1, gamesPlayed: 2 },
    })
    await useAccountStore.getState().flush()
    expect(useAccountStore.getState().pendingResults).toEqual([])
    expect(useAccountStore.getState().stats).toEqual({
      wins: 1,
      gamesPlayed: 2,
    })
  })

  it("on an expired session, signs out but keeps the queue for the same user", async () => {
    signInLocally()
    responses.push({ status: 401, body: { error: "Not signed in." } })
    endGame("g1", "east")
    await flushPromises()
    expect(useAccountStore.getState().user).toBeNull()
    expect(useAccountStore.getState().pendingResults).toHaveLength(1)

    // Signing back in as the same user uploads the queued game.
    responses.push({
      status: 200,
      body: { username: "alice", wins: 0, gamesPlayed: 0 },
    })
    responses.push({
      status: 200,
      body: { username: "alice", wins: 1, gamesPlayed: 1 },
    })
    expect(
      await useAccountStore
        .getState()
        .login({ username: "alice", password: "password1" }),
    ).toBeNull()
    await flushPromises()
    expect(useAccountStore.getState().pendingResults).toEqual([])
    expect(useAccountStore.getState().stats).toEqual({
      wins: 1,
      gamesPlayed: 1,
    })
  })

  it("drops another account's queued games instead of crediting them", async () => {
    signInLocally("alice")
    endGame("g1", "east") // offline: stays queued for alice
    await flushPromises()
    useAccountStore.setState({ user: null, stats: null })

    responses.push({
      status: 200,
      body: { username: "bob", wins: 0, gamesPlayed: 0 },
    })
    await useAccountStore
      .getState()
      .login({ username: "bob", password: "password1" })
    await flushPromises()
    expect(useAccountStore.getState().pendingResults).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(2) // g1 attempt + bob's login only
  })

  it("reports a friendly message when signing in offline", async () => {
    vi.stubGlobal("navigator", { onLine: false })
    expect(
      await useAccountStore
        .getState()
        .login({ username: "alice", password: "password1" }),
    ).toMatch(/offline/i)
  })

  it("doesn't blame the connection when online but the API is missing", async () => {
    vi.stubGlobal("navigator", { onLine: true })
    // e.g. plain `npm run dev`, which answers /api/* with HTML.
    fetchMock.mockImplementationOnce(
      async () => new Response("<!doctype html>", { status: 404 }),
    )
    const htmlReply = await useAccountStore
      .getState()
      .login({ username: "bogus", password: "password1" })
    expect(htmlReply).not.toMatch(/offline/i)
    expect(htmlReply).toMatch(/account (API|server)/i)

    // A network failure while the browser reports being online.
    const networkFailure = await useAccountStore
      .getState()
      .login({ username: "bogus", password: "password1" })
    expect(networkFailure).not.toMatch(/offline/i)
  })

  it("shows the server's message for wrong credentials", async () => {
    responses.push({
      status: 401,
      body: { error: "Invalid username or password." },
    })
    expect(
      await useAccountStore
        .getState()
        .login({ username: "bogus", password: "password1" }),
    ).toBe("Invalid username or password.")
  })
})
