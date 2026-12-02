// End-to-end tests for the account API handlers against an in-memory SQLite
// database. (Files under `api/_tests/` are not deployed as functions.)
import { beforeEach, describe, expect, it } from "vitest"
import { createClient } from "@libsql/client"
import { setDbForTesting } from "../_lib/db.js"
import { POST as signup } from "../auth/signup.js"
import { POST as login } from "../auth/login.js"
import { POST as logout } from "../auth/logout.js"
import { GET as me } from "../auth/me.js"
import { POST as games } from "../games.js"
import type { GameResult } from "../../src/shared/account.js"

const ORIGIN = "https://mahj.test"

function request(
  path: string,
  {
    body,
    cookie,
    origin,
  }: { body?: unknown; cookie?: string; origin?: string } = {},
): Request {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers["content-type"] = "application/json"
  if (cookie) headers.cookie = cookie
  if (origin) headers.origin = origin
  return new Request(`${ORIGIN}${path}`, {
    method: body === undefined && path.endsWith("/me") ? "GET" : "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

// "mahj_session=abc; HttpOnly; ..." → "mahj_session=abc"
function cookieFrom(res: Response): string {
  const header = res.headers.get("set-cookie")
  if (!header) throw new Error("no set-cookie header")
  return header.split(";")[0]
}

let n = 0
function result(kind: GameResult["result"], gameId = `g${n++}`): GameResult {
  return {
    gameId,
    result: kind,
    cardYear: "2026",
    difficulty: "expert",
    finishedAt: 1,
  }
}

const creds = { username: "Alice_1", password: "correct horse" }

beforeEach(() => {
  setDbForTesting(createClient({ url: ":memory:" }))
})

describe("signup", () => {
  it("creates the user, sets a secure session cookie and starts at zero", async () => {
    const res = await signup(request("/api/auth/signup", { body: creds }))
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({
      username: "alice_1",
      wins: 0,
      gamesPlayed: 0,
    })
    const cookie = res.headers.get("set-cookie")!
    expect(cookie).toMatch(/HttpOnly/)
    expect(cookie).toMatch(/Secure/)
    expect(cookie).toMatch(/SameSite=Lax/)
  })

  it("rejects a taken username, case-insensitively", async () => {
    await signup(request("/api/auth/signup", { body: creds }))
    const res = await signup(
      request("/api/auth/signup", { body: { ...creds, username: "ALICE_1" } }),
    )
    expect(res.status).toBe(409)
  })

  it("rejects an invalid username or short password", async () => {
    const badName = await signup(
      request("/api/auth/signup", {
        body: { username: "a!", password: "longenough" },
      }),
    )
    expect(badName.status).toBe(400)
    const shortPw = await signup(
      request("/api/auth/signup", {
        body: { username: "bob", password: "short" },
      }),
    )
    expect(shortPw.status).toBe(400)
  })

  it("rejects a cross-origin request", async () => {
    const res = await signup(
      request("/api/auth/signup", { body: creds, origin: "https://evil.test" }),
    )
    expect(res.status).toBe(403)
  })
})

describe("login, session and logout", () => {
  beforeEach(async () => {
    await signup(request("/api/auth/signup", { body: creds }))
  })

  it("logs in with the right password and the cookie identifies the user", async () => {
    const res = await login(request("/api/auth/login", { body: creds }))
    expect(res.status).toBe(200)
    const who = await me(request("/api/auth/me", { cookie: cookieFrom(res) }))
    expect(who.status).toBe(200)
    expect((await who.json()).username).toBe("alice_1")
  })

  it("gives the same generic error for a wrong password and an unknown user", async () => {
    const wrong = await login(
      request("/api/auth/login", {
        body: { ...creds, password: "wrong password" },
      }),
    )
    const unknown = await login(
      request("/api/auth/login", {
        body: { username: "nobody", password: "whatever1" },
      }),
    )
    expect(wrong.status).toBe(401)
    expect(unknown.status).toBe(401)
    expect(await wrong.json()).toEqual(await unknown.json())
  })

  it("locks a username after repeated failures", async () => {
    const bad = { ...creds, password: "wrong password" }
    for (let i = 0; i < 10; i++)
      await login(request("/api/auth/login", { body: bad }))
    const res = await login(request("/api/auth/login", { body: creds }))
    expect(res.status).toBe(429)
  })

  it("is a guest without a cookie, and logout ends the session", async () => {
    expect((await me(request("/api/auth/me"))).status).toBe(401)
    const cookie = cookieFrom(
      await login(request("/api/auth/login", { body: creds })),
    )
    const out = await logout(request("/api/auth/logout", { body: {}, cookie }))
    expect(out.headers.get("set-cookie")).toMatch(/Max-Age=0/)
    expect((await me(request("/api/auth/me", { cookie }))).status).toBe(401)
  })
})

describe("recording games", () => {
  let cookie: string
  beforeEach(async () => {
    cookie = cookieFrom(
      await signup(request("/api/auth/signup", { body: creds })),
    )
  })

  it("counts wins and games played; losses and wall games are played, not won", async () => {
    const res = await games(
      request("/api/games", {
        cookie,
        body: {
          results: [
            result("win"),
            result("loss"),
            result("wall"),
            result("win"),
          ],
        },
      }),
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      username: "alice_1",
      wins: 2,
      gamesPlayed: 4,
    })
  })

  it("ignores a game id it already has, so retried uploads don't double-count", async () => {
    const batch = { results: [result("win", "same-id")] }
    await games(request("/api/games", { cookie, body: batch }))
    const res = await games(request("/api/games", { cookie, body: batch }))
    expect(await res.json()).toMatchObject({ wins: 1, gamesPlayed: 1 })
  })

  it("keeps each user's games separate", async () => {
    await games(
      request("/api/games", {
        cookie,
        body: { results: [result("win", "x")] },
      }),
    )
    const bob = cookieFrom(
      await signup(
        request("/api/auth/signup", {
          body: { username: "bob", password: "password1" },
        }),
      ),
    )
    const res = await games(
      request("/api/games", {
        cookie: bob,
        body: { results: [result("loss", "x")] },
      }),
    )
    expect(await res.json()).toMatchObject({ wins: 0, gamesPlayed: 1 })
  })

  it("requires a session and a valid body", async () => {
    const guest = await games(
      request("/api/games", { body: { results: [result("win")] } }),
    )
    expect(guest.status).toBe(401)
    const bad = await games(
      request("/api/games", {
        cookie,
        body: { results: [{ gameId: "z", result: "draw" }] },
      }),
    )
    expect(bad.status).toBe(400)
  })
})
