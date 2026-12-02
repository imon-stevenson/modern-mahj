# Modern Mahj

A modern web-based American Mahjong app. The React app lives at the repo root — run all commands from `/Users/imon/development/my-modern-mahj/`.

Human is seat **East**; three bots play **South**, **West**, **North**. The game itself needs no backend — state persists to `localStorage` for offline play. The only server code is the optional account API in `api/` (see **Accounts** below).

## Build & Dev Commands

- `npm run dev` — Start Vite dev server with HMR
- `npm run build` — Type-check (`tsc -b`) and produce a production build in `dist/`
- `npm run lint` — Run ESLint across the project
- `npm run format` — Format the project with Prettier
- `npm run format:check` — Check Prettier formatting without writing
- `npm run test` — Run Vitest suite once
- `npm run test:watch` — Vitest in watch mode
- `npm run preview` — Serve the built `dist/` locally

## Build Verification (required after every change)

After making any code change, run `npm run build`, `npm run test` and `npm run format:check` and confirm all three exit 0 before reporting the task complete. Build catches type errors and bundling errors that `dev` may tolerate; tests catch game-logic regressions; the format check catches Prettier drift, which ESLint does not.

If the format check fails, run `npx prettier --write` on the files you changed (not `npm run format`, which rewrites the whole repo and pulls unrelated files into the diff). If build or tests fail, fix the underlying issue rather than working around it.

## Architecture

Stack: **React 19 + TypeScript + Vite 8 + Zustand + Zod + Vitest**, ESLint 10 with `typescript-eslint` and React hooks/refresh plugins.

Layout:

```
.
├── index.html                 # Vite entry HTML
├── vite.config.ts             # Vite + react + tailwind + VitePWA config
├── vite/apiDevServer.ts       # dev-only: serves api/ from `npm run dev`
├── pwa-assets.config.ts       # Icon raster preset (npm run generate:pwa-assets)
├── vercel.json                # Deploy: SPA rewrite + sw.js cache headers
├── tsconfig.json              # Root TS config, references app + node
├── tsconfig.app.json          # TS config for src/
├── tsconfig.node.json         # TS config for Vite config files
├── tsconfig.api.json          # TS config for api/ + src/shared (Node ESM)
├── eslint.config.js           # Flat ESLint config
├── public/                    # Static assets served as-is (incl. PWA icons)
├── api/                       # Vercel Functions: optional accounts (see below)
│   ├── _lib/                  # db (libSQL), auth (scrypt, sessions), http helpers
│   ├── _tests/                # handler tests against an in-memory SQLite db
│   ├── auth/{signup,login,logout,me}.ts
│   └── games.ts               # batch upload of finished-game results
└── src/
    ├── main.tsx               # App bootstrap
    ├── App.tsx                # Root React component
    ├── index.css              # Minimal reset + @font-face declarations
    ├── assets/fonts/          # Self-hosted woff2 (see LICENSE.md there)
    ├── game/                  # Pure game logic (no React)
    │   ├── types.ts
    │   ├── rng.ts             # seeded RNG
    │   ├── tiles.ts           # 152-tile factory
    │   ├── wall.ts            # shuffle + deal + flower replacement
    │   ├── charleston.ts      # pass rotation
    │   ├── exposure.ts        # pung/kong validation + joker rules
    │   ├── jokerSwap.ts       # joker redemption
    │   ├── turn.ts            # draw/discard/call resolution
    │   ├── hands/
    │   │   ├── schema.ts
    │   │   ├── loader.ts
    │   │   ├── match.ts
    │   │   └── handsYEAR.json     # Card (user-populated)
    │   └── bots/
    │       ├── base.ts
    │       ├── beginner.ts
    │       ├── intermediate.ts
    │       ├── expert.ts
    │       └── index.ts
    ├── shared/account.ts      # zod schemas shared by the app and api/
    ├── store/                 # Zustand
    │   ├── index.ts           # game store
    │   ├── account.ts         # account store + offline results queue
    │   └── recordResult.ts    # queues each finished game for the signed-in user
    ├── hooks/
    └── components/
```

Notes:

- `public/` assets are served from `/` at runtime.
- Game logic under `src/game/` is pure and framework-free — do NOT import React there. All bot/game randomness goes through the seeded RNG in `src/game/rng.ts` so tests are deterministic.
- TS uses project references — `tsc -b` builds both `tsconfig.app.json` and `tsconfig.node.json`.
- React Compiler is **not** enabled.

## PWA / offline (do not regress this)

The app is an installable PWA that must run with **no network at all**. Game
logic, both hand cards, and all fonts are bundled; `localStorage` holds state.

- **Never add a `<link>` to Google Fonts (or any CDN) in `index.html`.** That is
  precisely what made the app network-dependent before. Fonts are self-hosted in
  `src/assets/fonts/` and declared as `@font-face` at the top of `src/index.css`.
- `noto-sans-sc-tiles.woff2` is a **16-glyph subset** covering only the
  characters printed on tile faces. If a tile ever renders a new CJK character,
  regenerate the subset and update the `unicode-range` — otherwise that glyph
  silently falls back to a system font. See `src/assets/fonts/LICENSE.md`.
- Fonts live under `src/`, not `public/`, so Vite content-hashes them and the
  service worker precaches them by hash. `woff2` must stay in the plugin's
  `globPatterns`.
- Icons are generated from `public/app-icon.svg` by `npm run generate:pwa-assets`
  and committed. Re-run it if the mark changes.
- Verify offline behaviour with `npm run build && npm run preview`, then
  DevTools → Network → Offline and hard-reload. Confirm tile faces still render
  東南西北發中 in Noto rather than a system fallback.

## Accounts (optional, online-only)

Players can optionally sign up with a username + password (no email, so no
password recovery) to track **wins** and **games played**. Guests are never
asked to sign in and make no network requests.

- **Backend:** Vercel Functions in `api/` (fetch-style `GET`/`POST` exports)
  backed by **Turso** (hosted libSQL/SQLite). Env vars: `TURSO_DATABASE_URL`,
  `TURSO_AUTH_TOKEN`. Without them the API uses `file:local.db` (gitignored).
  Schema is created idempotently on cold start in `api/_lib/db.ts`.
- `api/` is Node ESM: relative imports there use `.js` extensions. Files and
  folders starting with `_` are not deployed as functions.
- `npm run dev` serves the API too: `vite/apiDevServer.ts` routes `/api/*` to
  the handler files the way Vercel does (path → file, HTTP method → named
  export) and loads them via Vite SSR, so `api/` edits apply on the next
  request. It reads `TURSO_*` from `.env.local` if set, else uses
  `file:local.db`. `npm run preview` does not serve the API.
- One row per game in `games` (PK `user_id, game_id`); stats are `COUNT`s, and
  `INSERT OR IGNORE` makes retried uploads idempotent.
- The game store's `gameId` (set per deal) identifies a game. `recordResult.ts`
  subscribes to the game store and queues a result whenever `phase` becomes
  `"ended"`; `account.ts` uploads the queue on start, after sign-in, after each
  game, and on the `online` event. A 401 signs out locally but keeps the queue
  for the same username.
- `/api/*` must never be served `index.html`: keep `navigateFallbackDenylist`
  in `vite.config.ts` and the `(?!api/)` rewrite in `vercel.json`.

## Styling (Tailwind v4)

**All styling is Tailwind.** The inline-style migration is finished — every `style={{}}` left in `src/` is a runtime-computed value. New UI uses utility classes; do not add static inline styles.

- Tailwind v4 is wired via `@tailwindcss/vite`; `src/index.css` imports **theme + utilities only (no Preflight)** — the app keeps its own reset in `@layer base`, so bare buttons/inputs aren't restyled. Don't add Preflight without auditing.
- Design tokens live in the `@theme` block as `--color-*` / `--font-*` / `--radius-*`, so they're usable as utilities (`bg-tile-navy`, `text-suit-red`, `font-ui`, `rounded-md`). The short names (`var(--tile-navy)`, …) still resolve via back-compat aliases in `:root`.
- Reach for an existing `@layer components` atom before respelling a recipe: `.btn` + `.btn-{gold,green,ghost,outline,navy}`, `.eyebrow` / `.card-surface` (paper surfaces), `.felt-label` / `.felt-note` (felt surfaces), `.mono`. Promote a recipe to a new atom once it appears in 3+ places.
- Because Preflight is off, include `border-solid` whenever you use `border`.
- **Only runtime-computed styles stay inline** (`style={{}}`): per-tile sizing and colors, flight-overlay/emoji CSS vars, drawer bounds, pointer-tracked positions, animation strings built from a JS constant. When an element mixes both, put the static properties in `className` and leave only the computed ones inline.
- `@keyframes`, the `.board-grid` template, and `.opp-tiles`' media query stay in `index.css`.
- **Tailwind scans raw source text**, so a class it can't see emits no CSS and fails silently through build, test, and lint. Always leave a space before `${` in a template-literal `className` (`` `flex gap-2 ${on ? "bg-gold" : ""}` ``) and never assemble class names by concatenation. After adding arbitrary-value utilities, confirm they landed: `npm run build`, then grep `dist/assets/*.css` for the escaped selector (e.g. `gap-\[14px\]`).
