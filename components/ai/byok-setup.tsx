"use client"
import { useState } from "react"
import { byokConfig, byokProviders, type ByokProvider } from "@/lib/byok"

export function ByokSetup({ onChoose }: { onChoose?: (value: ByokProvider) => void }) {
  const [provider,setProvider] = useState<ByokProvider>("OpenAI GPT-4.1")
  const [config,setConfig] = useState(() => byokConfig("OpenAI GPT-4.1"))
  const [notice,setNotice] = useState("")
  const field = "mt-1 block w-full rounded-lg border border-current/20 bg-transparent px-3 py-2"
  return <form className="grid gap-3 text-sm" onSubmit={e=>{
    e.preventDefault()
    try {
      const id=byokProviders[provider].key
      sessionStorage.setItem(id,config.key.trim()); localStorage.removeItem(id)
      localStorage.setItem(`${id}:model`,config.model.trim())
      if(provider==="Azure OpenAI")localStorage.setItem("turaen_azure_resource",config.resource.trim())
      setNotice("Provider saved for this session."); onChoose?.(provider)
    } catch { setNotice("Your browser could not save this configuration. Allow session storage and try again.") }
  }}>
    <label>Provider<select className={field} value={provider} onChange={e=>{const p=e.target.value as ByokProvider;setProvider(p);setConfig(byokConfig(p));setNotice("")}}>{Object.entries(byokProviders).map(([id,p])=><option key={id} value={id}>{p.label}</option>)}</select></label>
    {provider==="Azure OpenAI" && <label>Azure resource name<input required pattern="[A-Za-z0-9][A-Za-z0-9\-]{1,61}[A-Za-z0-9]" placeholder="my-resource" className={field} value={config.resource} onChange={e=>setConfig({...config,resource:e.target.value})}/></label>}
    <label>{provider==="Azure OpenAI"?"Deployment name":"Model ID"}<input required maxLength={180} className={field} value={config.model} onChange={e=>setConfig({...config,model:e.target.value})}/></label>
    <label>API key<input required type="password" autoComplete="off" maxLength={4096} className={field} value={config.key} onChange={e=>setConfig({...config,key:e.target.value})}/></label>
    <p className="text-xs leading-5 opacity-75">Your key stays in this browser session and passes through Turaen’s proxy only when you send a request. Your provider bills you directly.</p>
    <button className="rounded-lg bg-[#161616] px-4 py-2 font-medium text-white">{onChoose?"Use this provider":"Save provider"}</button>
    {notice && <p role="status">{notice}</p>}
  </form>
}
