"use client"

import { useEffect, useState, type FormEvent } from "react"
import { OAuthProvider, getRedirectResult, signInWithCustomToken, signInWithEmailAndPassword, signInWithPopup, signInWithRedirect, type User } from "firebase/auth"
import { auth } from "@/lib/firebase"
import { buildGoogleProvider, buildGithubProvider, describeAuthError, preferRedirectSignIn } from "@/lib/auth-providers"
import { createSession } from "@/lib/api/auth"
import { safeReturnTo } from "@/lib/auth/navigation"
import { RobotEmblem } from "../ai/workspace-onboarding"
import { GitHubGlyph, GoogleGlyph } from "./ta-icons"

function NightSky() {
  return <svg aria-hidden="true" viewBox="0 0 600 800" preserveAspectRatio="xMidYMid slice" className="h-full w-full">
    <defs><linearGradient id="night" x2="0" y2="1"><stop stopColor="#040613"/><stop offset=".64" stopColor="#1e2451"/><stop offset=".69" stopColor="#695582"/><stop offset="1" stopColor="#0c1025"/></linearGradient></defs>
    <rect width="600" height="800" fill="url(#night)"/>{Array.from({length:108},(_,i)=><circle key={i} cx={(i*137+13)%599} cy={(i*i*73+27)%528} r={i%7===0?1.8:.85} fill="#eff3ff"/>)}
    <g stroke="#b0a4da" opacity=".34">{Array.from({length:21},(_,i)=><path key={i} d={`M300 545 L${(i-10)*180+300} 800`}/>)}{[548,552,560,574,596,629,680,754].map(y=><path key={y} d={`M0 ${y}h600`}/>)}</g>
    <g transform="translate(233 431)" fill="#f9fafb" stroke="#182035" strokeWidth="4"><ellipse cx="57" cy="126" rx="64" ry="8" fill="#202039" opacity=".5" stroke="none"/><rect x="29" y="92" width="17" height="32" rx="8"/><rect x="68" y="92" width="17" height="32" rx="8"/><rect x="24" y="54" width="68" height="54" rx="22"/><rect x="9" y="64" width="16" height="34" rx="8"/><rect x="90" y="64" width="16" height="34" rx="8"/><g transform="rotate(-14 57 33)"><path d="M55 9V-5"/><circle cx="55" cy="-9" r="5"/><rect x="4" width="102" height="65" rx="22"/><g fill="#10131f"><ellipse cx="31" cy="26" rx="8" ry="14"/><ellipse cx="72" cy="26" rx="8" ry="14"/></g></g></g>
  </svg>
}

async function finish(user: User) {
  await createSession(await user.getIdToken(true))
  location.assign(safeReturnTo(new URLSearchParams(location.search).get("returnTo")))
}

export function AccountAccess({signup}:{signup:boolean}) {
  const [email,setEmail]=useState(""),[password,setPassword]=useState(""),[code,setCode]=useState("")
  const [id,setId]=useState(""),[showPassword,setShowPassword]=useState(false),[purpose,setPurpose]=useState(""),[pending,setPending]=useState(false)
  const [error,setError]=useState(""),[delay,setDelay]=useState(0),[notice,setNotice]=useState("")
  const [query,setQuery]=useState("")
  useEffect(()=>{
    setQuery(location.search)
    let alive=true
    getRedirectResult(auth).then(result=>{if(alive && result)return finish(result.user)}).catch(e=>{if(alive)setError(describeAuthError(e))})
    return ()=>{alive=false}
  },[])
  useEffect(()=>{if(delay<=0)return;const t=setTimeout(()=>setDelay(delay-1),1000);return ()=>clearTimeout(t)},[delay])
  async function post(path:string, body:object) {
    const res=await fetch(`/api/auth/${path}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})
    const data=await res.json()
    if(!res.ok){setDelay(Number(res.headers.get("retry-after"))||0);throw new Error(data.error||"Please try again.")}
    return data
  }
  async function act(work:()=>Promise<void>){
    setPending(true);setError("");setNotice("")
    try{await work()}catch(e){setError(describeAuthError(e))}finally{setPending(false)}
  }
  async function send(method:string){
    const data=await post("send-code",{email,purpose:method,...(method==="verify-password"?{idToken:await auth.currentUser?.getIdToken()}: {})})
    setId(data.id);setPurpose(method);setDelay(data.cooldown);setCode("");setNotice("Verification email sent.")
  }
  function submit(e:FormEvent){
    e.preventDefault()
    void act(async()=>{
      if(id){
        const user=auth.currentUser
        const data=await post("verify-code",{email,purpose,id,code,...(purpose==="password-signup"?{password}:purpose==="verify-password"?{idToken:await user?.getIdToken()}:{})})
        if(data.verified && user){await user.reload();await finish(user)}
        else await finish((await signInWithCustomToken(auth,data.token)).user)
      }
      else if(showPassword&&!signup){
        const {user}=await signInWithEmailAndPassword(auth,email,password)
        if(user.emailVerified)await finish(user)
        else await send("verify-password")
      }
      else await send(signup?(showPassword?"password-signup":"signup"):"signin")
    })
  }
  const primary="w-full rounded-lg bg-[#171717] px-4 py-3 font-medium text-white disabled:opacity-50"
  const secondary="flex w-full items-center justify-center gap-3 rounded-lg border border-[#d1d1d1] bg-white px-4 py-2.5 hover:bg-[#f4f4f4] disabled:opacity-50"
  const field="w-full rounded-lg border border-[#ccc] bg-white px-3 py-3 text-[#111]"
  return <main style={{fontFamily:"'Turaen Sans', sans-serif",colorScheme:"light"}} className="grid min-h-dvh bg-[#fafafa] text-[#111] md:grid-cols-2">
    <aside className="relative hidden min-h-full overflow-hidden md:block"><div className="absolute inset-0"><NightSky/></div></aside>
    <section className="m-auto w-full max-w-md px-5 py-10 text-center"><div className="flex justify-center"><RobotEmblem/></div>
      <h1 className="mb-7 mt-4 text-3xl font-semibold">{id?"Check your email":signup?"Create your Turaen account":"Welcome back to Turaen"}</h1>
      <div className="rounded-2xl border border-[#ddd] bg-white p-6 text-sm"><form onSubmit={submit} className="grid gap-3">
        {id?<><label htmlFor="code">Enter the verification code sent to {email}.</label><input id="code" autoFocus className={field} value={code} onChange={e=>setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required/><button disabled={pending} className={primary}>Verify email</button>
          <button type="button" disabled={pending||delay>0} className={secondary} onClick={()=>void act(()=>send(purpose))}>{delay?`Resend email in ${delay}s`:"Resend email"}</button><button type="button" disabled={pending} onClick={()=>{setId("");setCode("");setError("");setNotice("")}}>Change email</button></>:
          <><input aria-label="Email" className={field} type="email" autoComplete="email" placeholder="Enter your email" required value={email} onChange={e=>setEmail(e.target.value)}/>
            {showPassword&&<input aria-label="Password" className={field} type="password" autoComplete={signup?"new-password":"current-password"} minLength={signup?8:1} maxLength={128} required placeholder="Enter your password" value={password} onChange={e=>setPassword(e.target.value)}/>}
            <button disabled={pending||((!showPassword||signup)&&delay>0)} className={primary}>{delay>0&&(!showPassword||signup)?`Try again in ${delay}s`:showPassword?(signup?"Create account":"Sign in"):"Continue with SSO"}</button>
            <button type="button" disabled={pending} className={secondary} onClick={()=>setShowPassword(!showPassword)}>{showPassword?"Use an email code instead":signup?"Create Password":"Sign in with Password"}</button></>}
      </form>
      {!id&&<><div className="my-4 flex items-center gap-3 text-xs text-[#666]"><hr className="flex-1"/>OR<hr className="flex-1"/></div><div className="grid gap-2">{(["Google","Microsoft","GitHub"] as const).map(name=><button key={name} className={secondary} disabled={pending} onClick={()=>void act(async()=>{
        const provider=name==="Google"?buildGoogleProvider():name==="GitHub"?buildGithubProvider():new OAuthProvider("microsoft.com")
        if(preferRedirectSignIn()&&!/Electron/i.test(navigator.userAgent))await signInWithRedirect(auth,provider)
        else await finish((await signInWithPopup(auth,provider)).user)
      })}>{name==="Google"?<GoogleGlyph width="18"/>:name==="GitHub"?<GitHubGlyph width="18"/>:<svg width="17" height="17" viewBox="0 0 17 17" aria-hidden="true">{["#f25022","#7fba00","#00a4ef","#ffb900"].map((fill,i)=><rect key={fill} x={(i%2)*9} y={Math.floor(i/2)*9} width="8" height="8" fill={fill}/>)}</svg>}Continue with {name}</button>)}</div></>}
      {error&&<p className="mt-4 text-red-700" role="alert">{error}</p>}{notice&&<p className="mt-4" role="status">{notice}</p>}
      <p className="mt-5">{signup?"Already have an account?":"Don't have an account?"} <a className="underline" href={(signup?"/signin":"/signup")+query}>{signup?"Sign in":"Sign up"}</a></p></div>
      <p className="mt-5 text-xs text-[#575757]"><a href="/legal/terms">Terms of Service</a> and <a href="/privacy-policy">Privacy Policy</a></p></section></main>
}
