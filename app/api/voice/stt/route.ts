import { NextRequest } from "next/server"
import { voiceRequest } from "@/lib/voice-server"
export const runtime = "nodejs"
export const POST = (request: NextRequest) => voiceRequest(request, "stt")
