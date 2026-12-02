import { useState } from "react"
import { useAccountStore } from "../store/account"
import { AccountPanel } from "./AccountPanel"

// Header entry point for the optional account: "Log in" for guests, the
// username when signed in.
export function AccountButton(): React.ReactElement {
  const user = useAccountStore((s) => s.user)
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        className="btn btn-outline max-w-[160px] overflow-hidden text-ellipsis"
        onClick={() => setOpen(true)}
      >
        {user ? `👤 ${user.username}` : "Log in"}
      </button>
      <AccountPanel open={open} onClose={() => setOpen(false)} />
    </>
  )
}
