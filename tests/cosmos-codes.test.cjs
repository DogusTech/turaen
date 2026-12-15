const {test} = require("node:test")
const assert = require("node:assert/strict")
const Module = require("node:module")
require("tsx/cjs")
const load = Module._load, rows = new Map()
const key = (owner, id) => `${owner}:${id}`
Module._load = function(name, ...args) {
  if (name === "server-only") return {}
  if (name === "@/lib/server/azure/session-store") return {
    findItem: async (owner,id) => rows.get(key(owner,id)),
    createItem: async doc => {
      const k = key(doc.pk,doc.id)
      if (rows.has(k)) return false
      rows.set(k,{...doc,_etag:"1"}); return true
    },
    replaceItem: async (doc,etag) => {
      const k = key(doc.pk,doc.id)
      if (rows.get(k)?._etag !== etag) return false
      rows.set(k,{...doc,_etag:String(Number(etag)+1)}); return true
    },
  }
  return load.call(this,name,...args)
}
const {reserveCosmos,consumeCosmos} = require("../lib/auth/cosmos-codes")
Module._load = load
test("concurrent redemptions cannot both succeed; failed attempts, resend limits and expiration persist",async()=>{
  const proof="ab".repeat(32), id="12".repeat(32)
  const issue=(key,expires=Date.now()+600000)=>reserveCosmos(key,null,{purpose:"signin",id,attempts:0,expires,proof})
  const use=(key,input=proof)=>consumeCosmos(key,id,"signin",input)
  await issue("once")
  const redeemed=await Promise.allSettled([use("once"),use("once")])
  assert.equal(redeemed.filter(r=>r.status==="fulfilled"&&r.value).length,1)
  await assert.rejects(issue("once"),{status:429})
  await issue("limited")
  for(let n=0;n<5;n++) assert.equal(await use("limited","cd".repeat(32)),false)
  await assert.rejects(use("limited"),{status:400})
  await issue("expired",Date.now()-1)
  await assert.rejects(use("expired"),{status:400})
})
