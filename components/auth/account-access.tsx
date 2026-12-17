"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { getAdditionalUserInfo, getRedirectResult, GithubAuthProvider, GoogleAuthProvider, OAuthProvider, linkWithCredential, signInWithCustomToken, signInWithEmailAndPassword, signInWithPopup, signInWithRedirect, type OAuthCredential, type User, type UserCredential } from "firebase/auth"
import { type FirebaseError } from "firebase/app"
import { auth, firebaseConfig } from "@/lib/firebase"
import { buildSocialProvider, describeAuthError, preferRedirectSignIn, type SocialProviderId } from "@/lib/auth-providers"
import { createSession } from "@/lib/api/auth"
import { STORE_URL } from "@/components/turaen-landing/data"
import { isRunningInDesktopApp, openExternalBrowser } from "@/lib/external-browser"
import { AccountRequestError, otpDigits, postAccountCode, restoreChallenge, type EmailChallenge, type EmailMethod } from "@/lib/auth/account-access-client"
import { DesktopAuthRedirect, desktopAuthCallbackForUser } from "./desktop-auth-redirect"
import { RobotEmblem } from "../ai/workspace-onboarding"
import { GitHubGlyph, GoogleGlyph } from "./ta-icons"
import styles from "./verification.module.css"
import { track } from "@vercel/analytics"
import { currentCampaign } from "@/lib/channel-attribution"
import { CampaignLink } from "@/components/site/campaign-link"

function NightSky() {
  return <svg aria-hidden="true" viewBox="0 0 600 800" preserveAspectRatio="xMidYMid slice" className={`${styles.sky} h-full w-full`}>
    <defs><linearGradient id="night" x2="0" y2="1"><stop stopColor="#040613"/><stop offset=".64" stopColor="#1e2451"/><stop offset=".69" stopColor="#695582"/><stop offset="1" stopColor="#0c1025"/></linearGradient></defs>
    <rect width="600" height="800" fill="url(#night)"/>{Array.from({length:108},(_,i)=><circle key={i} cx={(i*137+13)%599} cy={(i*i*73+27)%528} r={i%7===0?1.8:.85} fill="#eff3ff"/>)}
    <g stroke="#b0a4da" opacity=".34">{Array.from({length:21},(_,i)=><path key={i} d={`M300 545 L${(i-10)*180+300} 800`}/>)}{[548,552,560,574,596,629,680,754].map(y=><path key={y} d={`M0 ${y}h600`}/>)}</g>
    <g transform="translate(233 431)" fill="#f9fafb" stroke="#182035" strokeWidth="4"><ellipse cx="57" cy="126" rx="64" ry="8" fill="#202039" opacity=".5" stroke="none"/><rect x="29" y="92" width="17" height="32" rx="8"/><rect x="68" y="92" width="17" height="32" rx="8"/><rect x="24" y="54" width="68" height="54" rx="22"/><rect x="9" y="64" width="16" height="34" rx="8"/><rect x="90" y="64" width="16" height="34" rx="8"/><g transform="rotate(-14 57 33)"><path d="M55 9V-5"/><circle cx="55" cy="-9" r="5"/><rect x="4" width="102" height="65" rx="22"/><g fill="#10131f"><ellipse cx="31" cy="26" rx="8" ry="14"/><ellipse cx="72" cy="26" rx="8" ry="14"/></g></g></g>
  </svg>
}

const primary = "min-h-11 w-full rounded-lg bg-[#171717] px-4 py-3 font-medium text-white disabled:opacity-50"
const secondary = "flex min-h-11 w-full items-center justify-center gap-3 rounded-lg border border-[#d1d1d1] bg-white px-4 py-2.5 hover:bg-[#f4f4f4] disabled:opacity-50"
const field = "min-w-0 w-full rounded-lg border border-[#ccc] bg-white px-3 py-3 text-base text-[#111]"
const providers = { google: "Google", microsoft: "Microsoft", github: "GitHub" } as const
const redirectKey = "turaen:oauth-redirect"

export function AccountAccess({ signup, allowGuest = false }: { signup: boolean; allowGuest?: boolean }) {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [usePassword, setUsePassword] = useState(false)
  const [askPasswordAgain, setAskPasswordAgain] = useState(false)
  const [challenge, setChallenge] = useState<EmailChallenge | null>(null)
  const [code, setCode] = useState("")
  const [cooldowns, setCooldowns] = useState<Record<string, number>>({})
  const [now, setNow] = useState(0)
  const [pending, setPending] = useState("")
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [query, setQuery] = useState("")
  const [desktopUrl, setDesktopUrl] = useState("")
  const [browserSignupComplete, setBrowserSignupComplete] = useState(false)
  const [sessionUser, setSessionUser] = useState<User | null>(null)
  const emailInput = useRef<HTMLInputElement>(null)
  const codeInput = useRef<HTMLInputElement>(null)
  const locked = useRef(false)
  const pendingToken = useRef<string | null>(null)
  const redirectResult = useRef<ReturnType<typeof getRedirectResult> | null>(null)
  const linkRequest = useRef<{ email: string; credential: OAuthCredential } | null>(null)
  const [linkProvider, setLinkProvider] = useState("")
  const storageKey = `turaen:verification:${signup ? "signup" : "signin"}`
  const target = challenge?.email ?? email.trim().toLowerCase()
  const until = Math.max(challenge?.resendAt || 0, cooldowns[target] || 0)
  const delay = Math.max(0, Math.ceil((until - now) / 1000))
  const waitingToSend = delay > 0 && (!usePassword || signup)

  function remember(next: EmailChallenge | null) {
    setChallenge(next)
    try {
      if (next) sessionStorage.setItem(storageKey, JSON.stringify(next))
      else sessionStorage.removeItem(storageKey)
    } catch { /* The current page remains usable without storage. */ }
  }

  function captureCollision(err: unknown) {
    const e = err as FirebaseError & { customData?: { email?: string } }
    if (e?.code !== "auth/account-exists-with-different-credential" || !e.customData?.email) return false
    const credential = OAuthProvider.credentialFromError(e) || GoogleAuthProvider.credentialFromError(e) || GithubAuthProvider.credentialFromError(e)
    if (!credential) return false
    const email = e.customData.email.trim().toLowerCase()
    linkRequest.current = { email, credential }
    setEmail(email); setUsePassword(false)
    setError("This email already has a Turaen account. Verify it with an email code or your original provider, then choose whether to link these sign-in methods.")
    return true
  }

  async function finish(user: User, resolvedLink = false) {
    setSessionUser(user)
    const link = linkRequest.current
    if (!resolvedLink && link && user.email?.toLowerCase() === link.email) {
      setLinkProvider(link.credential.providerId)
      return
    }
    linkRequest.current = null
    setLinkProvider("")
    try {
      await createSession(await user.getIdToken(true))
    } catch {
      throw new AccountRequestError("Your identity was verified, but the workspace session could not start. Try continuing again or sign in again.")
    }
    remember(null)
    const url = await desktopAuthCallbackForUser(user)
    if (url) setDesktopUrl(url)
    else if (isRunningInDesktopApp()) location.replace("/mac-test")
    else if (signup) setBrowserSignupComplete(true)
    else location.replace("/dashboard")
  }

  function finishSocial(result: UserCredential) {
    if (getAdditionalUserInfo(result)?.isNewUser) track("signup_created", Object.fromEntries(currentCampaign()))
    return finish(result.user)
  }

  useEffect(() => {
    setQuery(location.search)
    setNow(Date.now())
    try {
      const saved = restoreChallenge(sessionStorage.getItem(storageKey), signup)
      if (saved) {
        setChallenge(saved)
        setEmail(saved.email)
        setUsePassword(saved.purpose === "password-signup" || saved.purpose === "verify-password")
        setAskPasswordAgain(saved.purpose === "password-signup")
      }
    } catch { /* Private browsing may disable session storage. */ }
    // Don't lock an ordinary email form on Firebase's external redirect handshake.
    try { if (sessionStorage.getItem(redirectKey) !== location.pathname) return } catch { return }
    let active = true
    locked.current = true
    setPending("redirect")
    redirectResult.current ??= getRedirectResult(auth)
    void redirectResult.current.then(async result => {
      if (active && result) await finishSocial(result)
    }).catch(err => {
      if (active && !captureCollision(err)) setError(describeAuthError(err))
    }).finally(() => {
      if (active) { sessionStorage.removeItem(redirectKey); locked.current = false; setPending("") }
    })
    return () => { active = false }
    // Only restore this page's challenge / redirect once, not on input changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signup, storageKey])

  useEffect(() => {
    if (until <= Date.now()) { setNow(Date.now()); return }
    const timer = window.setInterval(() => {
      const time = Date.now()
      setNow(time)
      if (time >= until) window.clearInterval(timer)
    }, 500)
    return () => window.clearInterval(timer)
  }, [until])

  async function act(label: string, work: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    setPending(label); setError(""); setNotice("")
    try { await work() }
    catch (err) {
      if (err instanceof AccountRequestError && err.retryAfter > 0) {
        const timestamp = Date.now()
        const resendAt = timestamp + err.retryAfter * 1000
        setNow(timestamp)
        setCooldowns(previous => ({ ...previous, [target]: resendAt }))
        if (challenge) remember({ ...challenge, resendAt })
      }
      if (!captureCollision(err)) setError(describeAuthError(err, label in providers ? providers[label as SocialProviderId] : undefined))
      if (label === "verify") codeInput.current?.select()
    } finally { locked.current = false; setPending("") }
  }

  async function passwordOwner(address: string) {
    await auth.authStateReady()
    const user = auth.currentUser
    if (!user || user.email?.toLowerCase() !== address) throw new AccountRequestError("Sign in with your password again. Choose Change email to start over.")
    return user
  }

  async function send(purpose: EmailMethod, address: string) {
    const idToken = purpose === "verify-password" ? await (await passwordOwner(address)).getIdToken() : undefined
    const data = await postAccountCode("send-code", { email: address, purpose, idToken })
    if (!data.id) throw new AccountRequestError("The verification email could not be confirmed. Try requesting another code.")
    const timestamp = Date.now()
    const resendAt = timestamp + (data.cooldown ?? 60) * 1000
    setNow(timestamp)
    setCooldowns(previous => ({ ...previous, [address]: resendAt }))
    remember({ id: data.id, email: address, purpose, resendAt, expiresAt: timestamp + 600_000 })
    pendingToken.current = null
    setCode("")
    setNotice(challenge ? "A new code was sent. Use the most recent email." : "Verification code sent.")
    requestAnimationFrame(() => codeInput.current?.focus())
  }

  function resetForm() {
    remember(null); pendingToken.current = null; linkRequest.current = null; setLinkProvider(""); setSessionUser(null); setCode(""); setPassword(""); setAskPasswordAgain(false); setError(""); setNotice("")
    requestAnimationFrame(() => { emailInput.current?.focus(); emailInput.current?.select() })
  }

  function submitCode(nextCode: string) {
    void act(sessionUser ? "session" : challenge ? "verify" : "email", async () => {
      if (sessionUser) {
        if (linkProvider && linkRequest.current) await linkWithCredential(sessionUser, linkRequest.current.credential)
        await finish(sessionUser, true); return
      }
      if (challenge) {
        if (nextCode.length !== 6) throw new AccountRequestError("Enter all six digits from your email.")
        const { email, purpose, id } = challenge
        const owner = purpose === "verify-password" ? await passwordOwner(email) : undefined
        const result = pendingToken.current ? { token: pendingToken.current } : await postAccountCode("verify-code", { email, purpose, id, code: nextCode,
          password: purpose === "password-signup" ? password : undefined, idToken: await owner?.getIdToken() })
        if (result.verified && owner) { await owner.reload(); await finish(owner) }
        else if (result.token) {
          pendingToken.current = result.token
          if (result.created) track("signup_created", Object.fromEntries(currentCampaign()))
          const { user } = await signInWithCustomToken(auth, result.token)
          pendingToken.current = null
          await finish(user)
        }
        else throw new AccountRequestError("Sign-in could not be completed. Request a new code and try again.")
      } else if (usePassword && !signup) {
        const { user } = await signInWithEmailAndPassword(auth, target, password)
        if (user.emailVerified) await finish(user)
        else await send("verify-password", target)
      } else await send(signup ? (usePassword ? "password-signup" : "signup") : "signin", target)
    })
  }
  function submit(event: FormEvent) { event.preventDefault(); submitCode(code) }
  function updateCode(digits: string) {
    if (locked.current) return
    setCode(digits); setError("")
    if (digits.length === 6 && !askPasswordAgain) submitCode(digits)
  }

  function social(id: SocialProviderId) {
    void act(id, async () => {
      if (isRunningInDesktopApp()) {
        const url = new URL(signup ? "/signup" : "/signin", "https://turaen.com")
        url.searchParams.set("desktop_auth", "1")
        url.searchParams.set("provider", id)
        if (!await openExternalBrowser(url.href)) throw new AccountRequestError("Could not open your browser. Try again or use an email code.")
        location.replace("/mac-test")
        return
      }
      const provider = buildSocialProvider(id)
      if (preferRedirectSignIn() && !linkRequest.current && location.host === firebaseConfig.authDomain && !/Electron/i.test(navigator.userAgent)) {
        sessionStorage.setItem(redirectKey, location.pathname)
        try { await signInWithRedirect(auth, provider) }
        catch (error) { sessionStorage.removeItem(redirectKey); throw error }
      } else await finishSocial(await signInWithPopup(auth, provider))
    })
  }

  const passwordField = <input aria-label={signup ? "Create a password" : "Password"} className={field} type="password" autoComplete={signup ? "new-password" : "current-password"}
    minLength={signup ? 8 : 1} maxLength={signup ? 128 : undefined} required readOnly={!!pending}
    placeholder={signup ? "Create a password (8–128 characters)" : "Enter your password"} value={password} onChange={e => setPassword(e.target.value)} />

  const selectedProvider = new URLSearchParams(query).get("provider")
  const verificationError = error && <div role="alert" style={{color:"#991b1b", background:"#fef2f2", border:"1px solid #fca5a5"}} className="rounded-lg px-3 py-2 text-left font-medium">{error}</div>
  return <main style={{ fontFamily: "var(--font-sans)", colorScheme: "light" }} className="grid w-full min-w-0 min-h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[7rem_1fr] bg-[#fafafa] text-[#111] md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:grid-rows-1">
    <aside aria-hidden="true" className="relative overflow-hidden"><div className="absolute inset-x-0 -bottom-1/3 h-[360%] md:inset-0 md:h-auto"><NightSky /></div></aside>
    <section className="m-auto w-full min-w-0 max-w-md px-5 py-10 text-center">
      <div className="flex justify-center"><RobotEmblem /></div>
      <h1 className="mb-7 mt-4 text-3xl font-semibold">{browserSignupComplete ? "Your workspace is ready" : desktopUrl ? "Open your workspace" : sessionUser ? "Continue to Turaen" : challenge ? "Check your email" : signup ? "Create your Turaen account" : "Welcome back to Turaen"}</h1>
      {browserSignupComplete ? <div className="rounded-2xl border border-[#ddd] bg-white p-5 text-sm sm:p-6">
        <p role="status" className="text-[#575757]">You’re signed in. Install Turaen for local files and terminal access, or continue in your browser.</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <a href={STORE_URL} className="rounded-full bg-[#0a0a0a] px-4 py-3 font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2">Install for Windows</a>
          <a href="/dashboard" className="rounded-full border border-[#ddd] bg-white px-4 py-3 font-medium hover:border-[#777] focus-visible:outline-2 focus-visible:outline-offset-2">Continue on web</a>
        </div>
      </div> : desktopUrl ? <DesktopAuthRedirect callbackUrl={desktopUrl} /> : <div className="rounded-2xl border border-[#ddd] bg-white p-5 text-sm sm:p-6">
        <form onSubmit={submit} className="grid gap-3" aria-busy={!!pending}>
          {sessionUser ? <>
            {linkProvider && <p>Link {linkProvider} to {sessionUser.email} for future sign-ins?</p>}
            <button disabled={!!pending} className={primary}>{pending ? "Opening workspace…" : linkProvider ? "Link and continue" : "Continue to workspace"}</button>
            {linkProvider && <button type="button" disabled={!!pending} className={secondary} onClick={() => void act("session", () => finish(sessionUser, true))}>Continue without linking</button>}
            <button type="button" disabled={!!pending} className={secondary} onClick={resetForm}>Sign in again</button>
          </> : challenge ? <>
            <p id="code-target" className="min-w-0">We sent a six-digit code to<strong className="block truncate" title={challenge.email}>{challenge.email}</strong></p>
            <label htmlFor="email-code" className="text-left font-medium">Verification code</label>
            <input id="email-code" ref={codeInput} autoFocus className={`${field} text-center font-mono tracking-[0.3em]`} type="text"
              inputMode="numeric" autoComplete="one-time-code" enterKeyHint="go" aria-describedby="code-target" required
              pattern="[0-9]{6}" maxLength={6} disabled={!!pending} value={code} placeholder="000000"
              onChange={e => updateCode(otpDigits(e.target.value))}
              onPaste={e => {
                const digits = otpDigits(e.clipboardData.getData("text"))
                e.preventDefault()
                const input = e.currentTarget
                updateCode(digits.length === 6 ? digits : otpDigits(code.slice(0, input.selectionStart ?? 0) + digits + code.slice(input.selectionEnd ?? code.length)))
              }} />
            {askPasswordAgain && <><p className="text-left">Re-enter your new password to finish creating your account.</p>{passwordField}</>}
            <button disabled={!!pending || code.length !== 6} className={primary}>{pending === "verify" ? "Verifying…" : "Verify email"}</button>
            {verificationError}
            <button type="button" disabled={!!pending || delay > 0} className={secondary} onClick={() => void act("resend", () => send(challenge.purpose, challenge.email))}>
              {pending === "resend" ? "Sending…" : delay ? `Resend code in ${delay}s` : "Resend code"}</button>
            <button type="button" disabled={!!pending} className="min-h-11 underline underline-offset-4" onClick={resetForm}>Change email</button>
          </> : <>
            <input aria-label="Email address" ref={emailInput} className={field} type="email" autoComplete="email" placeholder="Enter your email"
              required maxLength={254} readOnly={!!pending} value={email} onChange={e => { setEmail(e.target.value); setError("") }} />
            {usePassword && passwordField}
            <button disabled={!!pending || waitingToSend} className={primary}>
              {pending === "email" ? "Please wait…" : waitingToSend ? `Try again in ${delay}s` : usePassword ? (signup ? "Create account" : "Sign in") : "Continue with SSO"}</button>
            <button type="button" disabled={!!pending} className={secondary} onClick={() => { setUsePassword(!usePassword); setError(""); setNotice("") }}>
              {usePassword ? "Use an email code instead" : signup ? "Create Password" : "Sign in with Password"}</button>
            {!signup && usePassword && <a className="underline" href="/forgot-password">Forgot password?</a>}
          </>}
        </form>
        {!challenge && !sessionUser && <>
          <div className="my-4 flex items-center gap-3 text-xs text-[#666]"><hr className="flex-1" />OR<hr className="flex-1" /></div>
          <div className="grid gap-2">{(Object.keys(providers) as SocialProviderId[]).sort((a,b)=>Number(b===selectedProvider)-Number(a===selectedProvider)).map(id =>
            <button type="button" key={id} className={secondary} disabled={!!pending} onClick={() => social(id)}>
              {id === "google" ? <GoogleGlyph width="18" /> : id === "github" ? <GitHubGlyph width="18" /> : <svg width="17" height="17" viewBox="0 0 17 17" aria-hidden="true">{["#f25022","#7fba00","#00a4ef","#ffb900"].map((fill,i) => <rect key={fill} x={(i%2)*9} y={Math.floor(i/2)*9} width="8" height="8" fill={fill}/>)}</svg>}
              {pending === id ? `Connecting to ${providers[id]}…` : `Continue with ${providers[id]}`}
            </button>)}</div>
        </>}
        {(!challenge || sessionUser) && verificationError}
        {notice && <p className="mt-4" role="status">{notice}</p>}
        <p className="mt-5">{signup ? "Already have an account?" : "Don't have an account?"} <CampaignLink className="underline" href={(signup ? "/signin" : "/signup") + query}>{signup ? "Sign in" : "Sign up"}</CampaignLink></p>
        {allowGuest && <a className="mt-3 block underline" href="/mac-test?guest=1">Continue in local mode</a>}
      </div>}
      <p className="mt-5 text-xs text-[#575757]"><a href="/legal/terms">Terms of Service</a> and <a href="/privacy-policy">Privacy Policy</a></p>
    </section>
  </main>
}
