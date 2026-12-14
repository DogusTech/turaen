"use client"
import {useEffect, useRef, useState} from "react"
import {Minus, PanelRight, Search, Square, X} from "lucide-react"
import {TuraenLogo} from "@/components/brand/turaen-logo"
import {workspaceBridge} from "./workspace-settings"

type Menu = {label: string; items: {label:string; action:()=>void; disabled?:boolean}[]}
type Props = {projectName?:string|null; sidebarOpen?:boolean; inspectorOpen:boolean; menus?:Menu[]; voice?:string;
  isPro?:boolean; showSignInPill?:boolean; onSignIn?:()=>void; onToggleSidebar:()=>void; onToggleInspector:()=>void; onOpenCommandPalette:()=>void}
export function DesktopTitlebar(p:Props) {
  const [open,setOpen] = useState("")
  const [native,setNative] = useState(false)
  const nav = useRef<HTMLElement>(null)
  const trigger = useRef<HTMLButtonElement|null>(null)
  useEffect(()=>{setNative(Boolean(workspaceBridge()))},[])
  useEffect(()=>{
    if (!open) return
    nav.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus()
    const click = (e:PointerEvent)=>{if(!nav.current?.contains(e.target as Node)) setOpen("")}
    document.addEventListener("pointerdown",click)
    return ()=>document.removeEventListener("pointerdown",click)
  },[open])
  const logo = <TuraenLogo className="h-4 w-4 shrink-0" />
  return <header className="desktop-titlebar workspace-titlebar relative z-40 h-10 shrink-0 items-center gap-2 border-b border-[var(--turaen-hairline)] bg-[var(--turaen-frame)] px-2 text-[13.5px]">
    <div className="flex min-w-0 items-center gap-1">
    {!p.menus || p.sidebarOpen ? logo : <button className="titlebar-control" onClick={p.onToggleSidebar} title="Open left sidebar" aria-label="Open left sidebar">{logo}</button>}
    <nav ref={nav} className="flex items-center" aria-label="Application" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget)) setOpen("")}} onKeyDown={e=>{
      if(e.key==="Escape"){setOpen(""); trigger.current?.focus()}
      if(open && ["ArrowDown","ArrowUp","Home","End"].includes(e.key)) {
        const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'))
        if(!buttons.length)return
        e.preventDefault();const i=buttons.indexOf(document.activeElement as HTMLButtonElement)
        buttons[e.key==="Home"?0:e.key==="End"?buttons.length-1:(i+(e.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length]?.focus()
      }
    }}>
      {p.menus?.map(menu=><div className="relative" key={menu.label}><button aria-haspopup="menu" aria-expanded={open===menu.label} className="titlebar-control !w-auto px-2" onClick={e=>{trigger.current=e.currentTarget;setOpen(open===menu.label?"":menu.label)}}>{menu.label}</button>
        {open===menu.label && <div role="menu" aria-label={menu.label} className="absolute left-0 top-full z-50 mt-1 grid min-w-56 rounded-xl border border-[var(--turaen-hairline)] p-1.5 shadow-xl" style={{background:"color-mix(in srgb, var(--turaen-surface) 88%, transparent)",backdropFilter:"blur(18px)",WebkitAppRegion:"no-drag"} as React.CSSProperties}>
          {menu.items.map(item=><button key={item.label} role="menuitem" disabled={item.disabled} className="rounded-lg px-3 py-1.5 text-left hover:bg-[var(--turaen-hover)] focus-visible:bg-[var(--turaen-hover)] disabled:opacity-40" onClick={()=>{setOpen("");trigger.current?.focus();item.action()}}>{item.label}</button>)}</div>}</div>)}
    </nav>
    {p.isPro && <span className="turaen-sidebar-badge rounded-full px-2 text-xs">Pro</span>}
    <span className="hidden truncate px-2 text-[var(--turaen-ink-muted)] lg:inline">{p.projectName}</span>
    </div>
    {p.menus ? <button type="button" aria-label="Open command palette" aria-keyshortcuts="Control+K" className="desktop-command-pill" onClick={p.onOpenCommandPalette}><Search size={14} aria-hidden="true"/><span>Search or run a command</span><kbd>Ctrl K</kbd></button> : <span/>}
    <div className="ml-auto flex items-center gap-1">
      {p.voice && <span role="status" className="text-xs text-[var(--workspace-accent)]">{p.voice}</span>}
      {p.showSignInPill && <button onClick={p.onSignIn} className="titlebar-control !w-auto px-2">Sign in</button>}
      {p.menus && <button aria-label="Toggle Implementation Plan" title="Toggle Implementation Plan" aria-pressed={p.inspectorOpen} className="titlebar-control aria-pressed:bg-[var(--turaen-hover)]" onClick={p.onToggleInspector}><PanelRight size={16}/></button>}
      {native && ([["Minimize",Minus,"minimize"],["Maximize or restore",Square,"toggle-maximize"],["Close",X,"close"]] as const).map(([label,Icon,channel])=><button key={channel} className="titlebar-control titlebar-window-control" aria-label={label} title={label} onClick={()=>void workspaceBridge()?.invoke(`window:${channel}`)}><Icon size={14}/></button>)}
    </div>
  </header>
}
