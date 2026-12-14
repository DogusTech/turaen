"use client"
import {useCallback, useEffect, useRef, useState} from "react"
import {useWorkspaceSettings} from "./workspace-settings"

type LocalRecognizer = {
  processLocally: boolean; interimResults: boolean; continuous: boolean; lang: string
  onresult: ((e:{results:ArrayLike<ArrayLike<{transcript:string}>>})=>void)|null
  abort():void; start():void
}
type LocalRecognizerConstructor = {new():LocalRecognizer; available?(options:{langs:string[];processLocally:boolean}):Promise<string>}
export function useWorkspaceVoice(session: string, busy: boolean, reply: string, submit: (text: string) => void) {
  const {settings} = useWorkspaceSettings()
  const enabled = settings.voiceEnabled && !settings.localOnly
  const [phase, setPhase] = useState<"Ready"|"Listening"|"Thinking"|"Speaking">("Ready")
  const [notice, setNotice] = useState("")
  const [transcript, setTranscript] = useState("")
  const active = useRef<AbortController | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const playback = useRef<HTMLAudioElement | null>(null)
  const meter = useRef<HTMLSpanElement>(null)
  const metering = useRef<(()=>void)|null>(null)
  const preview = useRef<LocalRecognizer|null>(null)
  const measure = useCallback((input:MediaStream|HTMLAudioElement)=>{
    const context = new AudioContext()
    const analyser = context.createAnalyser()
    const source = input instanceof HTMLAudioElement ? context.createMediaElementSource(input) : context.createMediaStreamSource(input)
    source.connect(analyser)
    if (input instanceof HTMLAudioElement) analyser.connect(context.destination)
    const samples = new Uint8Array(256)
    analyser.fftSize = 256
    const timer = setInterval(()=>{
      analyser.getByteTimeDomainData(samples)
      const bars = meter.current?.children
      if (!bars) return
      for (let i=0;i<bars.length;i++) {
        let peak=0
        for(let j=Math.floor(i*samples.length/bars.length);j<(i+1)*samples.length/bars.length;j++) peak=Math.max(peak,Math.abs(samples[j]-128))
        ;(bars[i] as HTMLElement).style.transform=`scaleY(${Math.min(1,0.15+peak/64)})`
      }
    },70)
    metering.current=()=>{clearInterval(timer);source.disconnect();void context.close()}
  },[])
  const latest = useRef({settings, submit, enabled,busy})
  latest.current = {settings, submit, enabled,busy}
  const cleanup = useCallback(() => {
    preview.current?.abort();preview.current=null
    metering.current?.();metering.current=null
    active.current?.abort(); active.current = null
    const rec = recorder.current
    if (rec && rec.state !== "inactive") rec.stop()
    rec?.stream.getTracks().forEach(track => track.stop()); recorder.current = null
    if (playback.current) { playback.current.pause(); URL.revokeObjectURL(playback.current.src); playback.current = null }
    setPhase("Ready")
  }, [])
  useEffect(() => { setNotice(""); setTranscript(""); return cleanup }, [session,enabled,cleanup])
  useEffect(() => { if (settings.muted && playback.current) cleanup() }, [settings.muted,cleanup])
  const speak = useCallback(async (text: string) => {
    const {settings,enabled} = latest.current
    if (!enabled || settings.muted || active.current || !text.trim()) return
    const ctrl = new AbortController(); active.current = ctrl; setPhase("Thinking")
    try {
      const res = await fetch("/api/voice/tts",{method:"POST",signal:ctrl.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({text:text.slice(0,2400),voiceId:settings.voiceId})})
      if (!res.ok) throw new Error((await res.json()).error)
      const blob = await res.blob()
      if (ctrl.signal.aborted || latest.current.settings.muted || !latest.current.enabled) { if (!ctrl.signal.aborted) cleanup(); return }
      const audio = new Audio(URL.createObjectURL(blob)); playback.current = audio
      measure(audio)
      audio.onended = cleanup; audio.onerror = () => { setNotice("Audio playback failed."); cleanup() }
      await audio.play(); if (!ctrl.signal.aborted) setPhase("Speaking")
    } catch (err) { if (!ctrl.signal.aborted) { setNotice(err instanceof Error ? err.message : "Speech failed."); cleanup() } }
  }, [cleanup,measure])
  const record = async () => {
    if (recorder.current?.state === "recording") { recorder.current.stop(); return }
    if (!enabled || active.current || busy) return
    const ctrl = new AbortController(); active.current = ctrl; setNotice(""); setTranscript("")
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw new Error("Microphone capture requires a supported secure browser or the desktop app.")
      const stream = await navigator.mediaDevices.getUserMedia({audio:settings.micId && settings.micId !== "default" ? {deviceId:{exact:settings.micId}} : true})
      if (ctrl.signal.aborted) { stream.getTracks().forEach(track=>track.stop()); return }
      let rec: MediaRecorder
      try { rec = new MediaRecorder(stream) } catch (err) { stream.getTracks().forEach(track => track.stop()); throw err }
      recorder.current = rec
      measure(stream)
      const chunks: Blob[] = []
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      rec.onstop = async () => {
        preview.current?.abort();preview.current=null
        metering.current?.();metering.current=null
        clearTimeout(timeout); stream.getTracks().forEach(track=>track.stop())
        if (ctrl.signal.aborted || !latest.current.enabled) return
        setPhase("Thinking")
        try {
          const res = await fetch("/api/voice/stt",{method:"POST",signal:ctrl.signal,body:new Blob(chunks,{type:rec.mimeType})})
          const data = await res.json()
          if (!res.ok) throw new Error(data.error)
          if (!ctrl.signal.aborted && latest.current.enabled) { setTranscript(data.text); latest.current.submit(data.text) }
        } catch (err) { if (!ctrl.signal.aborted) setNotice(err instanceof Error ? err.message : "Transcription failed.") }
        finally { if (!ctrl.signal.aborted) cleanup() }
      }
      rec.start()
      const timeout = setTimeout(() => { if (rec.state === "recording") rec.stop() },60000)
      setPhase("Listening")
      // Optional on-device interim captions; never fall back to browser cloud dictation.
      const browser = window as Window & {SpeechRecognition?:LocalRecognizerConstructor;webkitSpeechRecognition?:LocalRecognizerConstructor}
      const Local = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
      if (Local?.available) {
        void Local.available({langs:["en-US"],processLocally:true}).then(status=>{
          if(status!=="available" || ctrl.signal.aborted || rec.state!=="recording")return
          const captions=new Local()
          if(!("processLocally" in captions))return
          captions.processLocally=true;captions.lang="en-US";captions.interimResults=true;captions.continuous=true
          captions.onresult=e=>{if(!ctrl.signal.aborted && rec.state==="recording")setTranscript(Array.from(e.results,r=>r[0]?.transcript||"").join(" "))}
          preview.current=captions;captions.start()
        }).catch(()=>{ /* ElevenLabs supplies the final transcript when recording ends. */ })
      }
    } catch (err) { if (!ctrl.signal.aborted) {setNotice(err instanceof Error ? err.message : "Microphone unavailable."); cleanup()} }
  }
  const wasBusy = useRef(false)
  useEffect(() => {
    if (wasBusy.current && !busy && reply && settings.autoSpeak) void speak(reply)
    wasBusy.current = busy
  },[busy,reply,settings.autoSpeak,speak])
  useEffect(() => {
    if (!session || !enabled || !settings.idleEnabled || !settings.idleMinutes || settings.muted || busy) return
    let timer: ReturnType<typeof setTimeout>
    const reset = () => {clearTimeout(timer); if (!document.hidden) timer = setTimeout(() => {
      if (active.current || document.hidden) return
      const message = "Still there? Let me know if you want me to run the tests or inspect the next file."
      setNotice(message); void speak(message)
    },settings.idleMinutes * 60000)}
    const events = ["pointerdown","pointermove","keydown","wheel","visibilitychange"]
    events.forEach(e=>document.addEventListener(e,reset,{passive:true})); reset()
    return () => { clearTimeout(timer); events.forEach(e=>document.removeEventListener(e,reset)) }
  },[enabled,session,busy,settings.idleEnabled,settings.idleMinutes,settings.muted,speak])
  return {meter,enabled,phase: enabled && busy && phase === "Ready" ? "Thinking" : phase,record,notice,transcript,dismiss:()=>{cleanup();setNotice("");setTranscript("")}}
}
