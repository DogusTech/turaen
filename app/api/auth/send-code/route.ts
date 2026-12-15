import { sendAuthCode } from "@/lib/auth/email-flow"

export const runtime = "nodejs"
export const POST = (req: Request) => sendAuthCode(req)
