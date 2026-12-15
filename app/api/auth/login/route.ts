import { getAdminAuth } from "@/lib/firebase-admin"
import { authBody, authError, cookieOptions, reply } from "@/lib/auth/auth-http"
import { AuthFailure } from "@/lib/auth/code-policy"
import { cloudIdentity } from "@/lib/auth/cloud-identity"

export async function POST(request:Request) {
  try {
    const {idToken}=await authBody(request)
    if(typeof idToken!=="string" || idToken.length>16000) throw new AuthFailure("Sign in to continue.",401)
    const admin=getAdminAuth(),claims=await admin.verifyIdToken(idToken,true)
    if(!cloudIdentity(claims.firebase.sign_in_provider,claims.email_verified,claims.email,claims.turaenOtpEmail) || Date.now()/1000-claims.auth_time>300)
      throw new AuthFailure("Sign in again with a verified email address.",401)
    const maxAge=5*24*60*60
    const cookie=await admin.createSessionCookie(idToken,{expiresIn:maxAge*1000})
    const response=reply({success:true,email:claims.email ?? null,displayName:typeof claims.name==="string"?claims.name:null})
    response.cookies.set("session",cookie,{...cookieOptions,maxAge})
    return response
  } catch(error){
    return authError(/^auth\/(?:argument-error|invalid-id-token|id-token-revoked|id-token-expired|user-disabled)$/.test((error as {code?:string})?.code||"") ? new AuthFailure("Sign in again.",401) : error)
  }
}
