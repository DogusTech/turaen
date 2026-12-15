const {test}=require("node:test")
const assert=require("node:assert/strict")
const Module=require("node:module")
require("tsx/cjs")
test("dedicated Cosmos sessions preserve owner isolation with either supported partition key",async()=>{
  const original=Module._load
  Object.assign(process.env,{COSMOS_ENDPOINT:"https://fixture.documents.azure.com",COSMOS_KEY:"fixture"})
  try {
    for(const path of ["/userId","/sessionId"]){
      const rows=new Map()
      const container={read:async()=>({resource:{partitionKey:{paths:[path]}}}),items:{
        create:async doc=>rows.set(doc.id,doc),query:({parameters})=>({fetchAll:async()=>({resources:[...rows.values()].filter(row=>row.userId===parameters[0].value)})})
      },item:(id,pk)=>({read:async()=>{const doc=rows.get(id);return {resource:doc?.[path.slice(1)]===pk?doc:null}}})}
      Module._load=function(name,...args){
        if(name==="server-only")return {}
        if(name==="@azure/cosmos")return {CosmosClient:class{database(db){assert.equal(db,process.env.COSMOS_DATABASE||"turaen");return {container:name=>{assert.equal(name,process.env.COSMOS_CONTAINER||"sessions");return container}}}}}
        return original.call(this,name,...args)
      }
      const loc=require.resolve("../lib/server/azure/session-store.ts");delete require.cache[loc]
      const store=require(loc)
      for(const pk of ["alice","bob"])await store.createItem({pk,id:"conversation-abc",sessionId:"abc",kind:"conversation"})
      assert.equal((await store.findItem("alice","conversation-abc")).userId,"alice")
      assert.equal(await store.findItem("mallory","conversation-abc"),null)
      const mailbox="ab".repeat(32),owner=`auth-code-${mailbox}`
      await store.createItem({pk:owner,id:mailbox,sessionId:mailbox,kind:"email-auth"})
      assert.equal((await store.findItem(owner,mailbox)).id,`${owner}:${mailbox}`)
      assert.deepEqual((await store.recentItems("bob","conversation")).map(x=>x.userId),["bob"])
    }
  } finally {Module._load=original}
})
test("connection-string Service Bus sends opaque references and settles a peek-locked delivery",async()=>{
  const original=Module._load,events=[]
  let message
  Object.assign(process.env,{SERVICEBUS_CONNECTION_STRING:"fixture",SERVICEBUS_QUEUE_NAME:"jobs"})
  Module._load=function(name,...args){
    if(name==="server-only")return {}
    if(name==="@azure/service-bus")return {ServiceBusClient:class{
      createSender(name){assert.equal(name,"jobs");return {sendMessages:async m=>{message=m},close:async()=>events.push("sender closed")}}
      createReceiver(name,options){assert.equal(options.receiveMode,"peekLock");return {receiveMessages:async()=>[message],
        completeMessage:async m=>{assert.equal(m,message);events.push("completed")},close:async()=>events.push("receiver closed")}}
    }}
    return original.call(this,name,...args)
  }
  try{
    const bus=require("../lib/server/azure/night-bus.ts")
    await bus.sendJob("owner","job")
    const item=await bus.receiveJob()
    assert.deepEqual(item.value,{pk:"owner",jobId:"job"})
    await item.complete();await item.close()
    assert.deepEqual(events,["sender closed","completed","receiver closed"])
  } finally {Module._load=original}
})
