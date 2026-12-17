"use client"

import { useEffect, useState } from "react"
import { requiresProForModel, type PlanState } from "@/lib/plan-entitlements"
import { useWorkspaceSettings } from "@/components/ai/workspace-settings"
import type { ModelChoice } from "./provider-model-picker"

const row = "turaen-settings-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
const select = "max-w-full rounded-lg border border-[var(--turaen-hairline)] bg-[var(--turaen-surface)] px-3 py-1.5 text-xs text-[var(--turaen-ink)]"
const action = "turaen-hover-pill rounded-full border border-[var(--turaen-hairline)] px-4 py-2 text-xs font-medium disabled:opacity-50"
const headings = {
  general: ["Workspace", "Choose where requests can run and how work is handed off."],
  appearance: ["Appearance", "Adjust the look and scale of your workspace."],
  voice: ["Voice", "Choose how you listen to replies and which microphone to use."],
  agent: ["Agent & Autonomy", "Choose how the agent reviews and verifies changes."],
  terminal: ["Terminal & Shell", "Set the shell for new terminals and the size of terminal text."],
  models: ["Models", "Choose the model to start with in the workspace."],
}

function Picker<T extends string | number>({ label, value, choices, onChange, format, disabled }: {
  label: string; value: T; choices: readonly T[]; onChange: (value: T) => void; format?: (value: T) => string; disabled?: boolean
}) {
  return <label className={row}>{label}
    <select className={select} value={value} disabled={disabled} onChange={(event) => {
      const next = choices.find((choice) => String(choice) === event.target.value)
      if (next !== undefined) onChange(next)
    }}>
      {choices.map((item) => <option key={item} value={item}>{format ? format(item) : item}</option>)}
    </select>
  </label>
}

function Toggle({ label, value, onChange, disabled }: {
  label: string; value: boolean; onChange: (next: boolean) => void; disabled?: boolean
}) {
  return <label className={row}>{label}
    <input type="checkbox" role="switch" className="h-4 w-4 accent-[var(--turaen-action)]" checked={value} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
  </label>
}

function MicrophonePicker() {
  const { settings, update } = useWorkspaceSettings()
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState("")
  const [error, setError] = useState(false)
  const scan = async () => {
    setBusy(true)
    setStatus("")
    setError(false)
    let stream: MediaStream | undefined
    try {
      if (!navigator.mediaDevices?.getUserMedia || !navigator.mediaDevices.enumerateDevices) {
        throw new Error("Microphone access is unavailable. Open the desktop app or a secure browser window.")
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const inputs = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "audioinput" && device.deviceId)
      setDevices(inputs)
      setStatus(inputs.length ? "Microphone list updated." : "No microphones found. Connect one and refresh.")
    } catch (cause) {
      setError(true)
      setStatus(cause instanceof DOMException && cause.name === "NotAllowedError" ? "Microphone permission was denied. Allow access in your system or browser settings and try again."
        : cause instanceof DOMException && cause.name === "NotFoundError" ? "No microphone found. Connect one and refresh."
          : cause instanceof Error ? cause.message : "Could not read microphone devices.")
    } finally {
      stream?.getTracks().forEach((track) => track.stop())
      setBusy(false)
    }
  }
  // Preserve a saved device until the user has explicitly requested device access.
  const selected = settings.micId === "default" ? "" : settings.micId
  return <div className="space-y-2">
    <label className={row}>Microphone
      <select className={select} value={selected} onChange={(event) => update({ micId: event.target.value })}>
        <option value="">System default</option>
        {selected && !devices.some((device) => device.deviceId === selected) && <option value={selected}>Previously selected microphone</option>}
        {devices.filter((device) => device.deviceId !== "default").map((device, i) =>
          <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${i + 1}`}</option>)}
      </select>
    </label>
    <button type="button" className={action} disabled={busy} onClick={() => void scan()}>{busy ? "Checking microphones…" : "Find microphones"}</button>
    {status && <p role={error ? "alert" : "status"} className="text-xs text-[var(--turaen-ink-muted)]">{status}</p>}
  </div>
}

export function WorkspaceSettingsPanel({ tab, modelChoices = [], plan, manageModels, openBilling }: {
  tab: keyof typeof headings; modelChoices?: readonly ModelChoice[]; plan?: PlanState; manageModels?: () => void; openBilling?: () => void
}) {
  const { settings: s, update, ready } = useWorkspaceSettings()
  const [voices,setVoices]=useState<{id:string;name:string}[]>([])
  const [voiceError,setVoiceError]=useState("")
  const [customVoice,setCustomVoice]=useState("")
  useEffect(()=>{
    if(tab!=="voice" || !s.voiceEnabled || s.localOnly)return
    const ctrl=new AbortController()
    setVoiceError("")
    void fetch("/api/voice/voices",{method:"POST",signal:ctrl.signal}).then(async res=>{
      const data=await res.json();if(!res.ok)throw new Error(data.error);setVoices(data.voices)
    }).catch(err=>{if(!ctrl.signal.aborted)setVoiceError(err.message)})
    return ()=>ctrl.abort()
  },[tab,s.voiceEnabled,s.localOnly])
  const modelOptions = modelChoices.filter((choice) => !choice.unavailable && (choice.provider !== "Local" || choice.installed) && (!s.localOnly || choice.provider === "Local"))
  const gated = (choice: ModelChoice) => {
    const [provider, model] = choice.value.split("::")
    return Boolean(plan && requiresProForModel(provider, model, plan))
  }
  return <section className="max-w-2xl space-y-5">
    <header>
      <h3 className="text-2xl font-semibold tracking-tight">{headings[tab][0]}</h3>
      <p className="mt-2 text-sm text-[var(--turaen-ink-muted)]">{headings[tab][1]}</p>
    </header>
    <fieldset disabled={!ready} className="min-w-0 space-y-3">
      {tab === "general" && <>
        <Toggle label="Use local models only" value={s.localOnly} onChange={(localOnly) => update({ localOnly, ...(localOnly && !s.defaultModel.startsWith("Local (Ollama)::") ? { defaultModel: "auto" } : {}) })} />
        <Picker label="Workspace handoff" value={s.handoff} choices={["manual", "local-only"] as const} format={(v) => v === "manual" ? "Manual" : "Local only"} onChange={(handoff) => update({ handoff })} />
        <Toggle label="Share task outcomes and duration with Turaen" disabled={s.localOnly} value={!s.localOnly && s.shareTaskMetrics} onChange={(shareTaskMetrics)=>update({shareTaskMetrics})}/>
        <p className="text-xs text-[var(--turaen-ink-muted)]">Signed-in sessions only. No prompts, source code, terminal output, or file paths.</p>
      </>}
      {tab === "appearance" && <>
        <Picker label="Theme" value={s.theme} choices={["light", "dark", "system"] as const} format={capitalize} onChange={(theme) => update({ theme })} />
        <Picker label="Interface font" value={s.font} choices={["Geist Sans", "Turaen Sans"] as const} onChange={(font) => update({ font })} />
        <Picker label="Interface zoom" value={s.zoom} choices={[100, 110, 120, 130] as const} format={(n) => `${n}%`} onChange={(zoom) => update({ zoom })} />
        <Picker label="Accent color" value={s.accent} choices={["indigo", "cyan", "emerald"] as const} format={capitalize} onChange={(accent) => update({ accent })} />
        <Picker label="Layout density" value={s.density} choices={["compact", "comfortable"] as const} format={capitalize} onChange={(density) => update({ density })} />
      </>}
      {tab === "voice" && <>
        <Toggle label="Enable voice" disabled={s.localOnly} value={!s.localOnly && s.voiceEnabled} onChange={(voiceEnabled) => update({ voiceEnabled })} />
        <p className="text-xs text-[var(--turaen-ink-muted)]">{s.localOnly ? "Voice is unavailable in local-only mode." : "Starting a recording sends microphone audio to ElevenLabs for transcription. Spoken replies send reply text for synthesis."}</p>
        <label className={row}>ElevenLabs voice
          <select className={select} disabled={!s.voiceEnabled} value={s.voiceId} onChange={(e) => update({ voiceId: e.target.value })}>
            <option value="auto">First available account voice</option>
            {s.voiceId!=="auto" && !voices.some((voice) => voice.id === s.voiceId) && <option value={s.voiceId}>Previously selected voice</option>}
            {voices.map((voice) => <option key={voice.id} value={voice.id}>{voice.name}</option>)}
          </select>
        </label>
        {voiceError && <div className="space-y-2"><p role="alert" className="text-xs">{voiceError} If the key does not allow listing voices, enter a voice ID from your ElevenLabs account.</p><label className={row}>Voice ID<input className={select} maxLength={50} value={customVoice} onChange={e=>setCustomVoice(e.target.value.trim())}/></label><button type="button" className={action} disabled={!/^[A-Za-z0-9]{10,50}$/.test(customVoice)} onClick={()=>update({voiceId:customVoice})}>Use voice ID</button></div>}
        <Toggle label="Speak replies automatically" disabled={!s.voiceEnabled} value={s.autoSpeak} onChange={(autoSpeak) => update({ autoSpeak })} />
        <Toggle label="Idle voice prompts" disabled={!s.voiceEnabled} value={s.idleEnabled} onChange={(idleEnabled) => update({ idleEnabled, ...(idleEnabled && !s.idleMinutes ? { idleMinutes: 2 } : {}) })} />
        <Picker label="Idle interval" disabled={!s.voiceEnabled || !s.idleEnabled} value={s.idleMinutes} choices={[0, 2, 5, 10] as const} format={(v) => v === 0 ? "Off" : `${v} minutes`} onChange={(idleMinutes) => update({ idleMinutes, idleEnabled: idleMinutes !== 0 })} />
        <Toggle label="Mute voice" value={s.muted} onChange={(muted) => update({ muted })} />
        <MicrophonePicker />
      </>}
      {tab === "agent" && <>
        <Picker label="Approval mode" value={s.autonomy} choices={["Manual Review", "Smart Guard", "Full Autonomy"] as const} onChange={(autonomy) => update({ autonomy })} />
        <Toggle label="Automatically verify changes" value={s.autoVerify} onChange={(autoVerify) => update({ autoVerify })} />
      </>}
      {tab === "terminal" && <>
        <Picker label="Default shell" value={s.shell} choices={["PowerShell", "CMD", "Git Bash"] as const} onChange={(shell) => update({ shell })} />
        <Picker label="Terminal font size" value={s.terminalFontSize} choices={Array.from({ length: 15 }, (_, i) => i + 10)} format={(n) => `${n} px`} onChange={(terminalFontSize) => update({ terminalFontSize })} />
      </>}
      {tab === "models" && <>
        <label className={row}>Default model
          <select value={s.defaultModel} className={select} onChange={(e) => update({ defaultModel: e.target.value })}>
            <option value="auto">Automatic</option>
            {s.defaultModel !== "auto" && !modelOptions.some((choice) => choice.value === s.defaultModel) && <option disabled value={s.defaultModel}>{s.defaultModel.split("::").pop()} (unavailable)</option>}
            {modelOptions.map((choice) => <option key={choice.value} value={choice.value} disabled={gated(choice)}>{choice.label} · {choice.provider}{gated(choice) ? " · Pro" : ""}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          {manageModels && <button type="button" className={action} onClick={manageModels}>Manage local models</button>}
          {openBilling && modelOptions.some(gated) && <button type="button" className={action} onClick={openBilling}>View Pro plan</button>}
        </div>
      </>}
    </fieldset>
  </section>
}

function capitalize<T extends string>(s: T) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
