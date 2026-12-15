"use client"
import {auth} from "@/lib/firebase"

export async function workspaceCloudRequest(path: "ollama"|"telemetry"|"snapshot"|"night-shift", options: {body?:object; snapshotId?:string; jobId?:string; signal?:AbortSignal}) {
  const user = auth.currentUser
  if (!user || user.isAnonymous) throw new Error("Sign in before using the Azure workspace service.")
  const token = await user.getIdToken()
  const search = options.snapshotId ? `?snapshotId=${encodeURIComponent(options.snapshotId)}` : options.jobId ? `?jobId=${encodeURIComponent(options.jobId)}` : ""
  const response = await fetch(`/api/azure/${path}${search}`,{
    method:options.body ? "POST" : "GET",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},
    body: options.body ? JSON.stringify(options.body) : undefined, signal:options.signal, cache:"no-store",
  })
  const data=await response.json()
  if (!response.ok) throw Object.assign(new Error(typeof data.error==="string" ? data.error : `Azure returned HTTP ${response.status}.`),{upgradeTier:data.upgradeTier})
  return data
}
