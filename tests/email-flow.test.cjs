const {test}=require("node:test")
const assert=require("node:assert/strict")
const Module=require("node:module")
require("tsx/cjs")
const load=Module._load,docs=new Map(),users=new Map(),mail=[]
const db={collection:collection=>({doc:id=>`${collection}/${id}`}),runTransaction:async fn=>{
  const get=async key=>({data:()=>docs.get(key)})
  return fn({get,getAll:(...keys)=>Promise.all(keys.map(get)),set:(k,v)=>docs.set(k,v),update:(k,v)=>docs.set(k,{...docs.get(k),...v}),delete:k=>docs.delete(k)})
}}
const auth={createUser:async data=>{
  if(users.has(data.email))throw Object.assign(Error(),{code:"auth/email-already-exists"})
  const user={uid:"verified-user",...data};users.set(data.email,user);return user
},getUserByEmail:async email=>{
  if(!users.has(email))throw Object.assign(Error(),{code:"auth/user-not-found"})
  return users.get(email)
},createCustomToken:async uid=>`test:${uid}`}
Module._load=function(name,...rest){
  if(name==="server-only")return {}
  if(name==="@/lib/firebase-admin")return {getAdminDb:()=>db,getAdminAuth:()=>auth}
  if(name==="@/lib/email/mailer")return {resolveFromEmail:()=>"test@example.invalid",getResendClient:()=>({emails:{send:async body=>{mail.push(body);return {data:{id:"fixture"}}}}})}
  return load.call(this,name,...rest)
}
const send=require("../app/api/auth/send-code/route").POST
const verify=require("../app/api/auth/verify-code/route").POST
const login=require("../app/api/auth/login/route").POST
Module._load=load
test("password registration requires delivered code, enforces cooldown, and cannot replay or overwrite an account",async t=>{
  process.env.AUTH_OTP_SECRET="test-only".repeat(5)
  let now=Date.now();t.mock.method(Date,"now",()=>now)
  const email="person@example.invalid",purpose="password-signup",password="example password"
  const post=(handler,data)=>handler(new Request("https://app.test/api/auth",{method:"POST",headers:{"content-type":"application/json",origin:"https://app.test"},body:JSON.stringify(data)}))
  const issue=async()=>{const res=await post(send,{email,purpose});assert.equal(res.status,200);return {...await res.json(),email,purpose,password,code:mail.at(-1).text.match(/\b\d{6}\b/)[0]}}
  const first=await issue()
  assert.equal(users.size,0)
  const blocked=await post(send,{email,purpose});assert.equal(blocked.status,429);assert.equal(blocked.headers.get("retry-after"),"60")
  now+=61000
  const second=await issue()
  assert.equal((await post(verify,first)).status,409)
  assert.equal((await post(verify,{...second,purpose:"signin"})).status,409)
  const done=await post(verify,second);assert.equal(done.status,200);assert.deepEqual(await done.json(),{token:`test:${users.get(email).uid}`,created:true})
  assert.equal(users.get(email).emailVerified,true)
  assert.equal((await post(verify,second)).status,409)
  now+=61000
  const existing=await post(verify,{...await issue(),password:"changed password"})
  assert.equal(existing.status,200);assert.deepEqual(await existing.json(),{token:`test:${users.get(email).uid}`,created:false})
  assert.equal(users.get(email).password,password)
})
test("in-flight verification is exclusive and a token-mint failure leaves password signup retryable",async t=>{
  process.env.AUTH_OTP_SECRET="test-only".repeat(5)
  const post=(handler,data)=>handler(new Request("https://app.test/api/auth",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)}))
  const email="retry@example.invalid",purpose="password-signup",password="test-password"
  const {id}=await (await post(send,{email:" RETRY@example.invalid ",purpose})).json()
  const payload={id,email,purpose,password,code:mail.at(-1).text.match(/\b\d{6}\b/)[0]}
  let release, entered
  const started=new Promise(resolve=>{entered=resolve})
  const mint=t.mock.method(auth,"createCustomToken",async()=>{
    entered();await new Promise(resolve=>{release=resolve})
    throw Object.assign(new Error("fixture"),{code:"auth/insufficient-permission"})
  })
  const first=post(verify,payload);await started
  assert.equal((await post(verify,payload)).status,409)
  release();assert.equal((await first).status,502);mint.mock.restore()
  assert.equal((await post(verify,payload)).status,200)
  assert.equal((await post(verify,payload)).status,409)
})
test("email OTP signs up from signin, reuses a verified provider UID from signup, and respects account restrictions",async()=>{
  process.env.AUTH_OTP_SECRET="test-only".repeat(5)
  const post=(handler,data)=>handler(new Request("https://app.test/api/auth",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)}))
  const run=async(email,purpose)=>{
    const issue=await post(send,{email,purpose});assert.equal(issue.status,200)
    return post(verify,{...await issue.json(),email,purpose,code:mail.at(-1).text.match(/\b\d{6}\b/)[0]})
  }
  assert.equal((await run(" New@Example.invalid ","signin")).status,200)
  assert.equal(users.get("new@example.invalid").emailVerified,true)
  for(const [name,overrides,status] of [["oauth",{},200],["unverified",{emailVerified:false},200],["disabled",{disabled:true},403],["mfa",{multiFactor:{enrolledFactors:[{}]}},403]]){
    const email=name+"@example.invalid",user={uid:name,email,emailVerified:true,...overrides}
    users.set(email,user)
    const response=await run(email,"signup");assert.equal(response.status,status)
    if(status===200)assert.equal((await response.json()).token,`test:${name}`)
    assert.equal(users.get(email),user)
  }
})
test("existing unverified signup receives a session only for the mailbox-proven custom identity",async t=>{
  process.env.AUTH_OTP_SECRET="test-only".repeat(5)
  const email="returning@example.invalid",uid="existing-member",purpose="signup"
  const account={uid,email,emailVerified:false,password:"untouched"}
  users.set(email,account)
  let claims
  t.mock.method(auth,"createCustomToken",async (id,proof)=>{
    assert.equal(id,uid)
    claims={uid:id,email,email_verified:false,firebase:{sign_in_provider:"custom"},auth_time:Date.now()/1000,...proof}
    return "custom-fixture"
  })
  const post=(handler,data)=>handler(new Request("https://app.test/api/auth",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)}))
  const {id}=await (await post(send,{email:" Returning@Example.Invalid ",purpose})).json()
  assert.equal((await post(verify,{id,email,purpose,code:mail.at(-1).text.match(/\b\d{6}\b/)[0]})).status,200)
  auth.verifyIdToken=async()=>claims
  auth.createSessionCookie=async()=>"fixture-session"
  try {
    const response=await post(login,{idToken:"fixture-id-token"})
    assert.equal(response.status,200);assert.equal(response.cookies.get("session")?.httpOnly,true)
    claims.firebase.sign_in_provider="password"
    assert.equal((await post(login,{idToken:"fixture-id-token"})).status,401)
    claims.firebase.sign_in_provider="custom";claims.email="other@example.invalid"
    assert.equal((await post(login,{idToken:"fixture-id-token"})).status,401)
    assert.equal(users.get(email),account);assert.equal(account.emailVerified,false)
  } finally {delete auth.verifyIdToken;delete auth.createSessionCookie}
})
