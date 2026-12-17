import "server-only"
import { getAdminAuth } from "@/lib/firebase-admin"
import { getResendClient, resolveFromEmail } from "@/lib/email/mailer"
import { authBody, authError, reply } from "./auth-http"
import { AuthFailure, cooldown, emailAddress } from "./code-policy"
import { reserve, redeem } from "./code-store"

function purposeOf(value:unknown) {
  if(value==="signup"||value==="signin"||value==="password-signup"||value==="verify-password") return value
  throw new AuthFailure("Choose a sign-in method.")
}
async function passwordOwner(email:string,token:unknown) {
  const claims=typeof token==="string" && token.length<16000 ? await getAdminAuth().verifyIdToken(token,true).catch((error: {code?:string}) => {
    if (/^auth\/(?:argument-error|invalid-id-token|id-token-expired|id-token-revoked|user-disabled)$/.test(error.code ?? "")) return null
    throw error
  }) : null
  if(!claims || claims.email?.toLowerCase()!==email || claims.firebase.sign_in_provider!=="password" || Date.now()/1000-claims.auth_time>900)
    throw new AuthFailure("Sign in with your password again to verify this email.",401)
  return claims.uid
}
export async function sendAuthCode(request:Request) {
  let operation = "reserve-email-challenge"
  try {
    const b=await authBody(request),email=emailAddress(b.email),purpose=purposeOf(b.purpose)
    if(purpose==="verify-password")await passwordOwner(email,b.idToken)
    const client=getResendClient()
    if(!client) throw new AuthFailure("Email delivery is unavailable. Please try again later.",503)
    const {id,code}=await reserve(email,purpose,request)
    operation = "deliver-email-challenge"
    const sent=await client.emails.send({from:resolveFromEmail(),to:email,subject:"Your Turaen verification code",
      text:`Your Turaen verification code is ${code}. It expires in 10 minutes. If you did not request this code, you can ignore this email.`})
    if(sent.error || !sent.data?.id) {
      console.error("Resend rejected verification email", {reason: sent.error?.name ?? "missing-message-id"})
      throw new AuthFailure("We could not send the email. Please try again after the cooldown.",503,cooldown)
    }
    return reply({id,cooldown})
  } catch(error){return authError(error, operation, "We couldn't send a sign-in code. Try again shortly or use another sign-in method.")}
}

async function accountForMailbox(email: string, password?: string) {
  const admin = getAdminAuth()
  try { return { user: await admin.getUserByEmail(email), created: false } }
  catch (error) { if ((error as { code?: string }).code !== "auth/user-not-found") throw error }
  try { return { user: await admin.createUser({ email, emailVerified: true, ...(password !== undefined && { password }) }), created: true } }
  catch (error) {
    if ((error as { code?: string }).code !== "auth/email-already-exists") throw error
    return { user: await admin.getUserByEmail(email), created: false }
  }
}
async function issueCredential(email: string, purpose: ReturnType<typeof purposeOf>, owner: string | null, password: unknown) {
    const admin=getAdminAuth()
    if(owner) {
      const existing=await admin.getUser(owner)
      if(existing.disabled || existing.email?.toLowerCase()!==email)throw new AuthFailure("Sign in again to verify your email.",401)
      await admin.updateUser(owner,{emailVerified:true})
      return reply({verified:true})
    }
    const { user, created } = await accountForMailbox(email, purpose === "password-signup" ? password as string : undefined)
    if (user.disabled || user.multiFactor?.enrolledFactors?.length) throw new AuthFailure("Use your original sign-in method for this account.",403)
    // Proof applies to this session, not to any previously registered, unverified password.
    const token = await admin.createCustomToken(user.uid, { turaenOtpEmail: email })
    return reply({token, created})
}

export async function verifyAuthCode(request:Request) {
  try {
    const b=await authBody(request),email=emailAddress(b.email),purpose=purposeOf(b.purpose)
    if(purpose==="password-signup" && (typeof b.password!=="string"||b.password.length<8||b.password.length>128)) throw new AuthFailure("Choose a password between 8 and 128 characters.")
    const owner=purpose==="verify-password"?await passwordOwner(email,b.idToken):null
    const id = String(b.id)
    return await redeem(email,id,b.code,purpose,() => issueCredential(email,purpose,owner,b.password).catch(error => {
      if (error instanceof AuthFailure) throw error
      // Keep Firebase diagnostics server-side; never log tokens, email addresses or request bodies.
      console.error("Firebase credential issuance failed", {code:error?.code ?? "unknown", name:error?.name})
      throw new AuthFailure("Your code matched, but Firebase could not complete sign-in. Try verifying again.",502)
    }))
  } catch(error){
    const code=(error as {code?:string})?.code
    if(code==="auth/email-already-exists") return authError(new AuthFailure("An account already uses this email. Sign in instead.",409))
    if(code==="auth/user-not-found") return authError(new AuthFailure("No account uses this email yet. Choose Sign up to create one.",404))
    return authError(error, "otp-store", "The verification database is unavailable. Please try again shortly.")
  }
}
