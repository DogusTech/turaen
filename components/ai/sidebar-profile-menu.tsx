"use client"

import { Menu } from "@base-ui/react/menu"
import { ChevronUp, UserRound } from "lucide-react"
import { desktopAuthUrl, isRunningInDesktopApp, openExternalBrowser } from "@/lib/external-browser"

const item = "block w-full cursor-pointer rounded-md px-3 py-2 text-left text-xs font-medium outline-none data-highlighted:bg-[var(--turaen-hover)]"

export function SidebarProfileMenu({ member, name, email, loading, onSettings, onLogout }: {
  member: boolean; name: string | null; email: string | null; loading: boolean
  onSettings: () => void; onLogout: () => void
}) {
  return <Menu.Root modal={false}>
    <Menu.Trigger disabled={loading} className="turaen-sidebar-row flex h-8 w-full items-center gap-2 rounded-lg px-3 text-xs font-medium focus-visible:outline-2 disabled:opacity-60">
      <UserRound aria-hidden size={13} strokeWidth={1.5} />
      <span>Profile</span>
      <ChevronUp aria-hidden size={12} className="ml-auto" />
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Positioner side="top" align="start" sideOffset={4} collisionPadding={8} className="z-[90]">
        <Menu.Popup aria-label="Profile" className="max-h-[var(--available-height)] w-[var(--anchor-width)] max-w-[var(--available-width)] overflow-y-auto rounded-xl border border-[var(--turaen-hairline)] bg-[var(--turaen-surface)] p-1 text-[var(--turaen-ink)] shadow-lg outline-none">
          <div className="mb-1 border-b border-[var(--turaen-hairline)] px-3 py-2">
            <p className="break-words text-xs font-semibold">{member ? name || email || "Member" : "Guest"}</p>
            {member && email && email !== name && <p className="break-all text-xs text-[var(--turaen-ink-muted)]">{email}</p>}
          </div>
          {member ? <>
            <Menu.Item className={item} onClick={onSettings}>Profile Settings</Menu.Item>
            <Menu.Item className={item} onClick={onLogout}>Log Out</Menu.Item>
          </> : <>
            {(["login", "signup"] as const).map(mode => <Menu.LinkItem key={mode} closeOnClick className={item}
              href={mode === "login" ? "/signin?returnTo=%2Fmac-test" : "/signup?returnTo=%2Fmac-test"}
              onClick={event => {
                if (!isRunningInDesktopApp() || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                event.preventDefault()
                void openExternalBrowser(desktopAuthUrl(mode))
              }}>{mode === "login" ? "Log In" : "Sign Up"}</Menu.LinkItem>)}
            <Menu.LinkItem closeOnClick className={item} href="/get-started">Main Menu</Menu.LinkItem>
          </>}
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>
}
