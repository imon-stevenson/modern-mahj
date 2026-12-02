// Serves the Vercel Functions in `api/` from `npm run dev`, so accounts work
// locally without the Vercel CLI. Each request is routed the way Vercel
// routes it (`/api/auth/login` → `api/auth/login.ts`, calling its `POST`
// export) and the handler module is loaded through Vite's SSR loader, so
// edits under `api/` apply on the next request.
//
// Dev only: production is served by Vercel itself.
import type { IncomingMessage, ServerResponse } from "node:http"
import { existsSync } from "node:fs"
import path from "node:path"
import { loadEnv, type Plugin, type ViteDevServer } from "vite"

type Handler = (req: Request) => Promise<Response> | Response

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const

// `/api/auth/login?x=1` → `<root>/api/auth/login.ts`, or null when there is
// no such function. Segments starting with `_` (helpers, tests) are private,
// as on Vercel.
function resolveFunctionFile(root: string, url: string): string | null {
  const pathname = new URL(url, "http://localhost").pathname
  const segments = pathname
    .replace(/^\/api\//, "")
    .split("/")
    .filter(Boolean)
  if (segments.length === 0) return null
  if (segments.some((s) => s.startsWith("_") || s.startsWith("."))) return null
  const file = path.join(root, "api", ...segments) + ".ts"
  return existsSync(file) ? file : null
}

async function toRequest(req: IncomingMessage): Promise<Request> {
  const url = `http://${req.headers.host ?? "localhost"}${req.url ?? "/"}`
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    for (const v of Array.isArray(value) ? value : [value]) {
      headers.append(key, v)
    }
  }
  const method = req.method ?? "GET"
  let body: Buffer | undefined
  if (method !== "GET" && method !== "HEAD") {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    body = Buffer.concat(chunks)
  }
  return new Request(url, { method, headers, body })
}

async function sendResponse(
  res: ServerResponse,
  response: Response,
): Promise<void> {
  res.statusCode = response.status
  response.headers.forEach((value, key) => {
    if (key !== "set-cookie") res.setHeader(key, value)
  })
  const cookies = response.headers.getSetCookie()
  if (cookies.length > 0) res.setHeader("set-cookie", cookies)
  res.end(Buffer.from(await response.arrayBuffer()))
}

function sendJsonError(
  res: ServerResponse,
  status: number,
  error: string,
): void {
  res.statusCode = status
  res.setHeader("content-type", "application/json")
  res.end(JSON.stringify({ error }))
}

async function handle(
  server: ViteDevServer,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const file = resolveFunctionFile(server.config.root, req.url ?? "/")
  if (!file) return sendJsonError(res, 404, "No such API route.")

  const mod = (await server.ssrLoadModule(file)) as Partial<
    Record<(typeof METHODS)[number], Handler>
  >
  const method = (req.method ?? "GET").toUpperCase()
  const handler = METHODS.includes(method as (typeof METHODS)[number])
    ? mod[method as (typeof METHODS)[number]]
    : undefined
  if (!handler) return sendJsonError(res, 405, "Method not allowed.")

  await sendResponse(res, await handler(await toRequest(req)))
}

export function apiDevServer(): Plugin {
  return {
    name: "modern-mahj:api-dev-server",
    apply: "serve",
    config(_, { mode }) {
      // Make TURSO_* from .env / .env.local visible to the handlers, which
      // read process.env as they do on Vercel. Unset, the API falls back to
      // a local SQLite file (`file:local.db`).
      Object.assign(process.env, loadEnv(mode, process.cwd(), "TURSO_"))
    },
    configureServer(server) {
      server.middlewares.use("/api", (req, res) => {
        // Connect strips the mount path; restore it for routing.
        req.url = `/api${req.url ?? ""}`
        handle(server, req, res).catch((error: unknown) => {
          server.config.logger.error(
            `[api] ${req.method} ${req.url} failed:\n${
              error instanceof Error
                ? (error.stack ?? error.message)
                : String(error)
            }`,
          )
          if (!res.headersSent) {
            sendJsonError(
              res,
              500,
              "The local account API hit an error. See the terminal.",
            )
          } else {
            res.end()
          }
        })
      })
    },
  }
}
