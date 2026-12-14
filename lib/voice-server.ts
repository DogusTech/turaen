import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { getAdminAuth } from "./firebase-admin"
import { providerSecret } from "./server/azure/secrets"

const usage = new Map<string, { expires: number; count: number }>()
let catalog: {expires:number;voices:{id:string;name:string}[]} | undefined
async function availableVoices(key:string,signal:AbortSignal) {
  if (catalog && Date.now()<catalog.expires) return catalog.voices
  const result=await fetch("https://api.elevenlabs.io/v2/voices?page_size=100",{headers:{"xi-api-key":key},cache:"no-store",signal})
  if(!result.ok)throw new Error(`Could not list ElevenLabs voices (HTTP ${result.status}).`)
  const data=await result.json()
  const voices:{id:string;name:string}[]=[]
  for(const voice of data.voices ?? []) if(typeof voice.name==="string" && /^[A-Za-z0-9]{10,50}$/.test(voice.voice_id)) voices.push({id:voice.voice_id,name:voice.name})
  if(!voices.length)throw new Error("No voices are available on this ElevenLabs account.")
  catalog={voices,expires:Date.now()+300000}
  return voices
}
const fail = (error: string, status: number) => NextResponse.json({error}, {status, headers: {"Cache-Control":"no-store"}})
export async function voiceRequest(req: NextRequest, mode: "tts" | "stt" | "voices") {
  const origin = req.headers.get("origin")
  if (origin !== `${req.nextUrl.protocol}//${req.headers.get("host")}`) return fail("Voice requires a same-origin request.", 403)
  let uid = "development"
  if (!(process.env.NODE_ENV === "development" && ["localhost","127.0.0.1","[::1]"].includes(req.nextUrl.hostname))) {
    const token = req.cookies.get("session")?.value
    if (!token) return fail("Sign in to use cloud voice.", 401)
    try { uid = (await getAdminAuth().verifySessionCookie(token, true)).uid } catch { return fail("Please sign in again to use voice.", 401) }
  }
  const key = await providerSecret("ELEVENLABS_API_KEY")
  if (!key) return fail("ElevenLabs is not configured on this server.", 503)
  const now = Date.now()
  for (const [id, slot] of usage) if (slot.expires <= now) usage.delete(id)
  const slot = usage.get(uid) ?? {expires: now + 60_000, count: 0}
  if (++slot.count > 12) return fail("Voice request limit reached. Try again in a minute.", 429)
  usage.set(uid, slot)
  if(mode==="voices"){
    try { return NextResponse.json({voices:await availableVoices(key,AbortSignal.any([req.signal,AbortSignal.timeout(12000)]))},{headers:{"Cache-Control":"no-store"}}) }
    catch(err){return fail(err instanceof Error?err.message:"Could not list voices.",502)}
  }
  const limit = mode === "tts" ? 16_384 : 2_000_000
  if (Number(req.headers.get("content-length")) > limit) return fail("Voice input is too large.", 413)
  const reader = req.body?.getReader()
  if (!reader) return fail("Voice input is empty.", 400)
  let length = 0
  const chunks: ArrayBuffer[] = []
  for (;;) {
    const {done, value} = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > limit) { await reader.cancel(); return fail("Voice input is too large.", 413) }
    chunks.push(new Uint8Array(value).buffer)
  }
  if (!length) return fail("Voice input is empty.", 400)
  const headers = new Headers({"xi-api-key": key})
  let path: string, body: BodyInit
  if (mode === "tts") {
    let input
    try { input = JSON.parse(await new Blob(chunks).text()) } catch { return fail("Invalid speech request.", 400) }
    if (!input || typeof input.text !== "string" || !input.text.trim() || input.text.length > 2400 || !(input.voiceId==="auto" || /^[A-Za-z0-9]{10,50}$/.test(input.voiceId ?? ""))) return fail("Invalid voice or speech length.", 400)
    let voiceId = input.voiceId
    if(voiceId==="auto") {
      try { voiceId=(await availableVoices(key,AbortSignal.any([req.signal,AbortSignal.timeout(12000)])))[0].id }
      catch(err){return fail(err instanceof Error?err.message:"Could not load the default voice.",502)}
    }
    path = `text-to-speech/${voiceId}`
    headers.set("Content-Type","application/json")
    body = JSON.stringify({text: input.text, model_id:"eleven_flash_v2_5"})
  } else {
    const type = req.headers.get("content-type")?.split(";")[0]
    if (!type || !["audio/webm","audio/mp4","audio/ogg","audio/mpeg"].includes(type)) return fail("Unsupported microphone recording format.", 415)
    path = "speech-to-text"
    const data = new FormData()
    data.append("model_id","scribe_v1"); data.append("file", new Blob(chunks,{type}), `speech.${type.slice(6)}`)
    body = data
  }
  try {
    const response = await fetch(`https://api.elevenlabs.io/v1/${path}`, {method:"POST",headers,body,cache:"no-store",signal:AbortSignal.any([req.signal, AbortSignal.timeout(45000)])})
    if (response.status === 402) return fail("ElevenLabs requires billing or credits for this voice request (HTTP 402).", 402)
    if (!response.ok) return fail(`ElevenLabs rejected the ${mode.toUpperCase()} request (HTTP ${response.status}).`, response.status === 429 ? 429 : 502)
    if (mode === "stt") {
      const result = await response.json()
      if (typeof result.text !== "string" || !result.text.trim()) return fail("No speech detected.", 422)
      return NextResponse.json({text:result.text},{headers:{"Cache-Control":"no-store"}})
    }
    return new Response(response.body, {headers:{"Content-Type":"audio/mpeg","Cache-Control":"no-store"}})
  } catch { return fail("ElevenLabs could not be reached.", 502) }
}
