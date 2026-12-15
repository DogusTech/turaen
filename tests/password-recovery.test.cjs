const {test} = require("node:test")
const assert = require("node:assert/strict")
const Module = require("node:module")
require("tsx/cjs")
const original = Module._load
const jar = new Map()
let challenge, lastMail
Module._load = function(name,...args) {
  if(name==="server-only") return {}
  if(name==="next/headers") return {cookies:async()=>({get:key=>jar.get(key)})}
  if(name==="@/lib/auth/code-store") return {
    reserve:async(email,purpose)=>challenge={email,purpose,id:"test-challenge",code:"012345"},
    consume:async(email,id,code,purpose)=>{
      if(!challenge || email!==challenge.email || id!==challenge.id || code!==challenge.code || purpose!==challenge.purpose)
        throw new (require("../lib/auth/code-policy").AuthFailure)("That code is invalid or has expired.")
      challenge=null
    },
  }
  if(name==="@/lib/firebase-admin") return {getAdminAuth:()=>({
    getUserByEmail:async()=>({disabled:false}),
    generatePasswordResetLink:async()=> "https://test.invalid/action?oobCode=fixture-grant",
  })}
  if(name==="@/lib/email/mailer") return {resolveFromEmail:()=>"fixture",getResendClient:()=>({emails:{send:async mail=>{lastMail=mail;return {data:{id:"mail-id"}}}}})}
  return original.call(this,name,...args)
}
const send=require("../app/api/auth/forgot-password/send-code/route").POST
const verify=require("../app/api/auth/forgot-password/verify-code/route").POST
const reset=require("../app/api/auth/forgot-password/reset-password/route").POST
Module._load=original
const post=(route,body)=>route(new Request("https://app.test/api/auth",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}))
test("recovery requires the delivered code and redeems the Firebase grant instead of trusting a replayed browser cookie",async t=>{
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY="fixture"
  let redeemed=false
  t.mock.method(globalThis,"fetch",async (url,opts)=>{
    assert.equal(new URL(url).hostname,"identitytoolkit.googleapis.com")
    assert.deepEqual(JSON.parse(opts.body),{oobCode:"fixture-grant",newPassword:"test-password"})
    if(redeemed)return Response.json({error:{message:"INVALID_OOB_CODE"}},{status:400})
    redeemed=true;return Response.json({})
  })
  const sent=await post(send,{email:" Test@Example.invalid "});assert.equal(sent.status,200)
  assert.equal(lastMail.to,"test@example.invalid")
  const c=sent.cookies.get("ta_fp_challenge");assert.ok(c.httpOnly);jar.set(c.name,c)
  assert.equal((await post(verify,{code:"000000"})).status,400)
  const verified=await post(verify,{code:"012345"});assert.equal(verified.status,200)
  const g=verified.cookies.get("ta_fp_reset");assert.ok(g.httpOnly);jar.set(g.name,g)
  assert.equal((await post(verify,{code:"012345"})).status,400)
  assert.equal((await post(reset,{password:"short"})).status,400)
  assert.equal((await post(reset,{password:"test-password"})).status,200)
  assert.equal((await post(reset,{password:"test-password"})).status,400)
})
