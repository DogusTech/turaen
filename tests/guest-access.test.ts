import test from "node:test"
import assert from "node:assert/strict"
import { POST } from "../app/api/byok/route"
import { requiresProForModel, requestQuotaCost, DEFAULT_PLAN_STATE } from "../lib/plan-entitlements"
import { byokProviders } from "../lib/byok"
import { evaluate, charge, digest } from "../lib/auth/code-policy"
import { safeReturnTo } from "../lib/auth/navigation"

test("self-funded inference does not require a subscription or consume hosted quota",()=>{
  for(const provider of ["Local (Ollama)","BYOK"]){
    assert.equal(requiresProForModel(provider,"llama3.3:70b",DEFAULT_PLAN_STATE),false)
    assert.equal(requestQuotaCost("llama3.3:70b",provider,"high"),0)
  }
})
test("signed-out providers receive only the supplied credential at the selected destination",async t=>{
  for(const [provider,cfg] of Object.entries(byokProviders)){
    const key="customer-test-key"
    const mock=t.mock.method(globalThis,"fetch",async(input:string|URL,init:RequestInit)=>{
      const headers=new Headers(init.headers)
      const expected=provider==="Azure OpenAI"?["my-resource.openai.azure.com","api-key",key]:
        provider==="Anthropic Claude"?["api.anthropic.com","x-api-key",key]:
        [provider==="OpenRouter"?"openrouter.ai":"api.openai.com","authorization","Bearer "+key]
      assert.equal(new URL(input).hostname,expected[0]);assert.equal(headers.get(expected[1]),expected[2])
      assert.equal(init.redirect,"error");assert.equal(headers.has("cookie"),false)
      return Response.json(provider==="Anthropic Claude"?{content:[{type:"text",text:"OK"}]}:{choices:[{message:{content:"OK"}}]})
    })
    const response=await POST(new Request("https://app.test/api/byok",{method:"POST",headers:{"x-api-key":key},
      body:JSON.stringify({model:cfg.model||"deployment",provider,resource:"my-resource",messages:[{role:"user",content:"Hello"}]})}))
    assert.equal(response.status,200);assert.deepEqual(await response.json(),{response:"OK"});assert.equal(mock.mock.callCount(),1);mock.mock.restore()
  }
})
test("email codes are purpose-bound, time-limited, attempt-limited and resend-limited",()=>{
  const proof=digest("s".repeat(32),"id","012345"),challenge={id:"id",purpose:"signup" as const,proof,expires:100,attempts:0}
  assert.equal(evaluate(challenge,"id","signup",proof,99),"consume")
  assert.equal(evaluate(challenge,"id","signin",proof,99),"inactive")
  assert.equal(evaluate(challenge,"id","signup",proof,100),"inactive")
  assert.equal(evaluate({...challenge,attempts:5},"id","signup",proof,1),"inactive")
  assert.equal(evaluate(challenge,"id","signup",digest("s".repeat(32),"id","000000"),1),"count")
  const first=charge(undefined,1000,5,60000)
  assert.throws(()=>charge(first,60999,5,60000),/wait/)
  assert.equal(charge(first,61000,5,60000).count,2)
})
test("post-auth destinations stay on this origin",()=>{
  for(const value of ["//example.test","/%2fexample.test","/\\example.test","https://example.test","/signin?returnTo=/signin","/logout"])assert.equal(safeReturnTo(value),"/mac-test")
  assert.equal(safeReturnTo("/mac-test?welcome=1"),"/mac-test?welcome=1")
})
