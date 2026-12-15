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
  const user={...data,uid:"verified-user"};users.set(data.email,user);return user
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
  assert.equal((await post(verify,first)).status,400)
  assert.equal((await post(verify,{...second,purpose:"signin"})).status,400)
  const done=await post(verify,second);assert.equal(done.status,200);assert.equal((await done.json()).token,"test:verified-user")
  assert.equal(users.get(email).emailVerified,true)
  assert.equal((await post(verify,second)).status,400)
  now+=61000
  assert.equal((await post(verify,{...await issue(),password:"changed password"})).status,409)
  assert.equal(users.get(email).password,password)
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
  for(const [name,overrides,status] of [["oauth",{},200],["unverified",{emailVerified:false},403],["disabled",{disabled:true},403],["mfa",{multiFactor:{enrolledFactors:[{}]}},403]]){
    const email=name+"@example.invalid",user={uid:name,email,emailVerified:true,...overrides}
    users.set(email,user)
    const response=await run(email,"signup");assert.equal(response.status,status)
    if(status===200)assert.equal((await response.json()).token,"test:oauth")
    assert.equal(users.get(email),user)
  }
})
