"use client"
import {useEffect,useRef,useState} from "react"
import {AgentBridge} from "@/app/utils/agent-bridge"
import {workspaceCloudRequest} from "@/lib/azure-workspace-client"
import {openWorkspaceBackup,sealWorkspaceBackup} from "@/lib/workspace-backup"

export function WorkspaceBackupPanel({root}:{root:string}) {
  const [pass,setPass]=useState(""),[id,setId]=useState(""),[diff,setDiff]=useState(false)
  const [status,setStatus]=useState(""),[busy,setBusy]=useState(false)
  const active=useRef<AbortController|null>(null)
  useEffect(()=>()=>active.current?.abort(),[])
  async function run(restore:boolean) {
    if(active.current)return
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setStatus("")
    try {
      if(restore) {
        const data=await workspaceCloudRequest("snapshot",{snapshotId:id,signal:ctrl.signal})
        if(data.snapshotId!==id)throw new Error("Backup ID does not match the requested snapshot.")
        const bytes=await openWorkspaceBackup(data,pass)
        ctrl.signal.throwIfAborted()
        const url=URL.createObjectURL(new Blob([bytes],{type:"application/json"}))
        const link=document.createElement("a");link.download=`turaen-backup-${id}.json`;link.href=url;link.click()
        setTimeout(()=>URL.revokeObjectURL(url),10000)
        setStatus("Decrypted backup downloaded. No workspace files were overwritten.")
      } else {
        const tree=await AgentBridge.inspectWorkspace(root)
        if(!tree.success || !tree.content) throw new Error(tree.error || "Cannot inspect the selected workspace.")
        let patch:string|undefined
        if(diff) {
          const result=await AgentBridge.getGitDiff(root)
          if(!result.success || typeof result.diff!=="string") throw new Error(result.error || "Cannot read Git diff.")
          patch=result.diff
        }
        const body=await sealWorkspaceBackup({version:1,createdAt:new Date().toISOString(),manifest:tree.content.filter(x=>!x.isDirectory).map(x=>x.path),gitDiff:patch},pass)
        ctrl.signal.throwIfAborted()
        await workspaceCloudRequest("snapshot",{signal:ctrl.signal,body})
        setId(body.snapshotId);setStatus("Backup saved. Keep the ID and passphrase for recovery.")
      }
      setPass("")
    } catch(err){ if(!ctrl.signal.aborted)setStatus(err instanceof Error?err.message:"Backup failed.") }
    finally{active.current=null;if(!ctrl.signal.aborted)setBusy(false)}
  }
  return <details className="turaen-settings-card p-5"><summary className="cursor-pointer text-sm font-semibold">Encrypted Azure backup</summary>
    <div className="mt-3 grid gap-3 text-xs"><p>Save a snapshot of the workspace file list, optionally with tracked changes against Git HEAD. Only ciphertext reaches your private Azure storage. This is not a full file archive.</p>
    <label><input type="checkbox" checked={diff} onChange={e=>setDiff(e.target.checked)}/> Include Git diff</label>
    <label>Backup passphrase<input type="password" className="ml-2 rounded border bg-transparent p-1" autoComplete="off" value={pass} onChange={e=>setPass(e.target.value)}/></label>
    <label>Backup ID<input className="ml-2 w-64 max-w-full rounded border bg-transparent p-1" value={id} onChange={e=>setId(e.target.value.trim().toLowerCase())}/></label>
    <div className="flex gap-3"><button disabled={busy||pass.length<12||!root||!AgentBridge.isElectron()} onClick={()=>void run(false)} className="turaen-action-pill rounded-full px-3 py-1 disabled:opacity-50">Encrypt and upload</button>
      <button disabled={busy||pass.length<12||!/^[\da-f-]{36}$/i.test(id)} onClick={()=>void run(true)} className="rounded-full border px-3 py-1 disabled:opacity-50">Download and decrypt</button></div>
    <p role="status">{busy?"Working…":status || "Use at least 12 characters. The passphrase is never sent or saved."}</p></div>
  </details>
}
