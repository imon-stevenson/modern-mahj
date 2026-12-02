import { useEffect, useRef, useState } from "react"
import { useAccountStore } from "../store/account"
import { credentialsSchema } from "../shared/account"

type Mode = "login" | "signup"

// Account dialog: sign in / create an account, or, when signed in, the
// player's wins and games played. Accounts are optional; the game never
// requires one.
export function AccountPanel({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}): React.ReactElement {
  const ref = useRef<HTMLDialogElement>(null)
  const user = useAccountStore((s) => s.user)

  // Drive the native <dialog> from the `open` prop. showModal() gives focus
  // trapping, Escape-to-close and the backdrop.
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      // Clicking the backdrop (the dialog element itself, outside the card)
      // closes it.
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="card-surface m-auto p-0 w-[min(400px,calc(100vw-32px))] shadow-[0_24px_64px_oklch(0.15_0.03_258_/_0.45)] backdrop:bg-[oklch(0.15_0.03_258_/_0.55)] backdrop:backdrop-blur-[4px]"
    >
      <div className="relative flex flex-col gap-5 p-7 text-ink">
        {user ? <SignedIn username={user.username} /> : <SignInForm />}

        <button
          type="button"
          aria-label="Close"
          className="absolute top-3 right-3 flex items-center justify-center w-8 h-8 rounded-sm bg-transparent border-0 p-0 cursor-pointer font-ui text-[22px] leading-none text-ink-soft hover:text-ink hover:bg-ivory"
          onClick={onClose}
        >
          ✕
        </button>
      </div>
    </dialog>
  )
}

function SignedIn({ username }: { username: string }): React.ReactElement {
  const stats = useAccountStore((s) => s.stats)
  const queued = useAccountStore((s) => s.pendingResults)
  const logout = useAccountStore((s) => s.logout)

  // Unsynced games count locally too, so the totals don't lag while offline.
  const pending = queued.length
  const wins =
    (stats?.wins ?? 0) + queued.filter((r) => r.result === "win").length
  const played = (stats?.gamesPlayed ?? 0) + pending
  const winRate = played > 0 ? Math.round((wins / played) * 100) : null

  return (
    <>
      <div className="flex flex-col gap-1">
        <div className="eyebrow">Signed in</div>
        <div className="font-ui text-[22px] font-extrabold tracking-[-0.01em]">
          {username}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Stat label="Wins" value={String(wins)} />
        <Stat label="Games played" value={String(played)} />
        <Stat label="Win rate" value={winRate === null ? "—" : `${winRate}%`} />
      </div>

      {pending > 0 && (
        <p className="font-ui text-[13px] text-ink-soft m-0">
          {pending === 1 ? "1 game is" : `${pending} games are`} waiting to
          sync. They'll upload when you're back online.
        </p>
      )}

      <button
        type="button"
        className="btn btn-navy self-start"
        onClick={() => {
          if (
            pending > 0 &&
            !confirm(
              "Some games haven't synced yet. Logging out now discards them. Log out anyway?",
            )
          ) {
            return
          }
          void logout()
        }}
      >
        Log out
      </button>
    </>
  )
}

function Stat({
  label,
  value,
}: {
  label: string
  value: string
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-1 rounded-sm bg-ivory border border-solid border-hairline px-3 py-3">
      <div className="mono text-[24px] text-tile-navy">{value}</div>
      <div className="font-ui text-[12px] font-semibold text-ink-soft">
        {label}
      </div>
    </div>
  )
}

function SignInForm(): React.ReactElement {
  const signup = useAccountStore((s) => s.signup)
  const login = useAccountStore((s) => s.login)
  const [mode, setMode] = useState<Mode>("login")
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    setError(null)
    // Validate sign-up rules up front; a login is just checked by the server.
    if (mode === "signup") {
      const parsed = credentialsSchema.safeParse({ username, password })
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? "Invalid input.")
        return
      }
    }
    setBusy(true)
    const message = await (mode === "signup" ? signup : login)({
      username,
      password,
    })
    setBusy(false)
    if (message) setError(message)
  }

  const isSignup = mode === "signup"

  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
      <div className="flex flex-col gap-1">
        <div className="eyebrow">{isSignup ? "Create account" : "Log in"}</div>
        <p className="font-ui text-[14px] text-ink-soft my-2">
          An account keeps track of your wins and games played across devices.
        </p>
      </div>

      <Field
        label="Username"
        value={username}
        onChange={setUsername}
        autoComplete="username"
      />
      <Field
        label="Password"
        type="password"
        value={password}
        onChange={setPassword}
        autoComplete={isSignup ? "new-password" : "current-password"}
      />

      {isSignup && (
        <p className="font-ui text-[13px] text-ink-soft m-0">
          There's no email on the account, so forgotten credentials can't be
          recovered. Keep track of your username and password!
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="font-ui text-[13px] font-semibold text-suit-red m-0"
        >
          {error}
        </p>
      )}

      <div className="flex items-center justify-between gap-3">
        <button type="submit" className="btn btn-gold" disabled={busy}>
          {busy ? "…" : isSignup ? "Create account" : "Log in"}
        </button>
        <button
          type="button"
          className="font-ui text-[13px] font-semibold text-label-blue underline bg-transparent border-0 p-0 cursor-pointer"
          onClick={() => {
            setMode(isSignup ? "login" : "signup")
            setError(null)
          }}
        >
          {isSignup ? "I already have an account" : "Create an account"}
        </button>
      </div>
    </form>
  )
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  type?: "text" | "password"
  autoComplete: string
}): React.ReactElement {
  return (
    <label className="flex flex-col gap-1.5 font-ui text-[13px] font-semibold text-ink-soft">
      {label}
      <input
        type={type}
        value={value}
        autoComplete={autoComplete}
        autoCapitalize="none"
        spellCheck={false}
        required
        onChange={(e) => onChange(e.target.value)}
        className="font-ui text-[15px] text-ink bg-paper border border-solid border-hairline rounded-sm px-3 py-2.5 focus:outline-2 focus:outline-label-blue"
      />
    </label>
  )
}
