# My Modern Mahj

A modern, web-based **American Mahjong** game. By me, Imon! You'll have a slight advantage by taking the **East** seat as you play against three bots (South, West, North). You can change the difficulty level from beginner, to intermediate, to expert as you master the game.

Everything runs in the browser and game state persists to `localStorage`, so you can close the tab and pick up the game where you left it.

Want to keep score? You can optionally **log in** with a username and password to track your wins and games played across devices. No email needed, and you never have to log in to play.

Built with **React 19 + TypeScript + Vite**, game state in **Zustand**, and
schema validation via **Zod**. The optional accounts run on **Vercel Functions**
with a **Turso** (SQLite) database.

## Getting started

**Prerequisites:** [Node.js](https://nodejs.org/) 20+ and npm.

```bash
# 1. Install dependencies
npm install

# 2. Start the dev server (Vite, with hot reload)
npm run dev
```

Then open the URL Vite prints (typically <http://localhost:5173>). The mat is
designed for a viewport **at least 1000px wide**.

The dev server serves the account API too, so logging in works locally with no
extra setup. Accounts are saved to a local SQLite file, `local.db` (gitignored).

Click **Start Game**, choose a difficulty, and take your seat at the Mahjong table.

### Other commands

| Command                       | What it does                                         |
| ----------------------------- | ---------------------------------------------------- |
| `npm run dev`                 | Start the Vite dev server with hot-module reload     |
| `npm run build`               | Type-check (`tsc -b`) and produce a production build |
| `npm run preview`             | Serve the production build from `dist/` locally      |
| `npm run lint`                | Run ESLint across the project                        |
| `npm run test`                | Run the Vitest suite once                            |
| `npm run format`              | Format the project with Prettier                     |
| `npm run format:check`        | Check formatting without changing any files          |
| `npm run generate:pwa-assets` | Re-raster the app icons from `public/app-icon.svg`   |

## Install it / play offline

Modern Mahj is a Progressive Web App. Visit the deployed site and use your
browser's **Install** action to add it to your dock or home screen; it then
launches in its own window with no browser chrome.

Everything needed to play ships with the app — rules, bot AI, and both NMJL
cards are bundled, fonts are self-hosted, and your game lives in
`localStorage` — so **it plays fully offline** once loaded. The only thing that
needs a connection is the optional account: if you're logged in and finish a game
offline, it's saved and synced the next time you're online.

When a new version is deployed, a running install shows a small "A new version
is available" prompt rather than reloading under you. Your game in progress
survives the reload.

The mat is designed for desktop and tablet in landscape.

## Accounts & stats (optional)

Click **Log in** in the top bar to create an account or log in. Once you're in,
the same button shows your username and opens your stats: **wins**, **games
played**, and win rate. A game counts once it ends, whether that's a win, a loss,
or a wall game. Abandoning a game with **New Game** doesn't count against you.

There's no email on an account, so a forgotten password can't be recovered.

**Setting up production:** the deployed site needs its own database. Create one on
[Turso](https://turso.tech):

```bash
brew install tursodatabase/tap/turso
turso auth login
turso db create modern-mahj
turso db show modern-mahj --url      # → TURSO_DATABASE_URL
turso db tokens create modern-mahj   # → TURSO_AUTH_TOKEN
```

Add both values in Vercel → Project → Settings → Environment Variables (Production
and Preview), then redeploy. The tables are created automatically on first use.

## Testing

The game logic is covered by a [Vitest](https://vitest.dev/) suite—tile generation, the wall/deal, Charleston
rotation, exposures and joker rules, hand matching, bot decisions, and rack
ordering. Because all randomness flows through a seeded RNG, the tests are
deterministic. The account API and the offline sync are tested too, against an
in-memory SQLite database.

```bash
npm run test        # run the suite once
npm run test:watch  # re-run on change while developing
```

`npm run build` also type-checks the whole project.

## How the game plays

**Setup & The Charleston**
<br/>
Everyone is dealt their tiles (as East, you get 14, but the others get 13), then the Charleston begins:

- **First Charleston** (compulsory): Pass 3 tiles right, across, then left (ROL)
- **Second Charleston** (optional): Pass 3 tiles left, across, then right (LOR). This only happens if _every_ player agrees. If any bot declines, you're told and it's skipped.
- **Courtesy pass**: You and the player across from you (West) agree on a number of tiles (0–3) to swap. If West offers fewer than you proposed, you must either agree to that number or decline the courtesy.

**Playing a Turn**
<br/>
On your turn, click **Draw** to draw from the wall (the newly drawn tile will sit at the far right of your rack and is briefly highlighted), then click a tile to discard it. Bots take a moment to "think" before playing, and every discard floats to the central discard pile.

**Claiming Discards**
<br/>
When another player discards a tile you want to use, click the "Call" button to claim it for a **Pung** (three of a kind), **Kong** (four), **Quint** (five), **Sextet** (six), or call **Mahjong** if it completes your hand. Claimed tiles are _exposed_ above your rack and rotated to face your opponents—which as you know, is good table etiquette.

**Your Rack**
<br/>
Drag tiles to rearrange your hand, or click **Sort Tiles** to group
them our preferred way: by suit and number (Jokers left, Winds in N-E-W-S order, Dragons by color, then Flowers to the right). Remember, Jokers can stand in for tiles in valid Pungs/Kongs/Quints/Sextets and can be reclaimed by swapping in the real tile.

**Winning**
<br/>
Complete one of the hands from the chosen card to win. The wall counter shows how many tiles remain. If it runs out with no winner, the game is a wall game 😢.

**Difficulty** sets both how well the bots play and how long you get to claim a discard.

## Project layout

```
api/             # Vercel Functions for the optional accounts (log in, stats)
vite/            # Dev-only plugin that serves api/ from `npm run dev`
src/
├── game/        # Pure, framework-free game logic (tiles, wall, turns, bots, hands)
├── store/       # Zustand state (game store, account store + small animation stores)
├── shared/      # Validation shared by the app and api/
├── hooks/       # React hooks (bot turns, call timer, discard animation)
└── components/  # Board, racks, tiles, prompts, and overlays
```

See [`CLAUDE.md`](./CLAUDE.md) for a fuller architecture overview and contributor
conventions.
