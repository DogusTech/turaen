import "server-only"
import { CosmosClient, type Container } from "@azure/cosmos"
import { CloudError } from "./transport"
import { dependency } from "./insights"
import * as legacy from "./store"

// The sessions container is independent of the legacy /pk workload ledger.
export const sessionsConfigured = () => Boolean(process.env.COSMOS_ENDPOINT || process.env.COSMOS_KEY || process.env.AZURE_COSMOS_DB)
const dedicated = () => Boolean(process.env.COSMOS_ENDPOINT || process.env.COSMOS_KEY)
let connection: Promise<{container:Container; path:string}> | undefined
function connect() {
  return connection ??= (async()=>{
    const endpoint=process.env.COSMOS_ENDPOINT,key=process.env.COSMOS_KEY
    if(!endpoint || !key || !/^https:\/\/[a-z\d-]+\.documents\.azure\.com(?::443)?\/?$/i.test(endpoint))
      throw new CloudError(503,"Cosmos sessions are not configured.")
    const container=new CosmosClient({endpoint,key,connectionPolicy:{requestTimeout:5000}}).database(process.env.COSMOS_DATABASE||"turaen").container(process.env.COSMOS_CONTAINER||"sessions")
    const paths=(await container.read()).resource?.partitionKey?.paths
    if(paths?.length!==1 || !["/sessionId","/userId"].includes(paths[0])) throw new CloudError(503,"Unsupported sessions partition key.")
    return {container,path:paths[0]}
  })().catch(error=>{connection=undefined;throw error})
}
const status=(e:unknown)=>Number((e as {code?:number})?.code)
const instrument=<T>(work:()=>Promise<T>)=>dependency("cosmos",work,()=>200)
const itemId=(owner:string,id:string)=>`${owner}:${id}`
export async function findItem(owner:string,id:string) {
  if(!dedicated())return legacy.findItem(owner,id)
  return instrument(async()=>{
    const {container,path}=await connect()
    const session=id.replace(/^conversation-/,"")
    try {
      const result=await container.item(itemId(owner,id),path==="/userId"?owner:session).read()
      return result.resource?.userId===owner?result.resource:null
    } catch(error){if(status(error)===404)return null;throw error}
  })
}
type Item={id:string;pk:string;sessionId:string;[key:string]:unknown}
async function write(item:Item,etag?:string) {
  const {container,path}=await connect()
  const {pk,...fields}=item
  const doc={...fields,id:itemId(pk,item.id),userId:pk}
  try{
    if(etag)await container.item(doc.id,path==="/userId"?pk:item.sessionId).replace(doc,{accessCondition:{type:"IfMatch",condition:etag}})
    else await container.items.create(doc)
    return true
  }catch(error){if([409,412].includes(status(error)))return false;throw error}
}
export const createItem=(item:Item)=>dedicated()?instrument(()=>write(item)):legacy.createItem(item)
export const replaceItem=(item:Item,etag:string)=>dedicated()?instrument(()=>write(item,etag)):legacy.replaceItem(item,etag)
export async function recentItems(owner:string,kind:"conversation") {
  if(!dedicated())return legacy.recentItems(owner,kind)
  return instrument(async()=>{
    const {container,path}=await connect()
    const {resources}=await container.items.query({query:"SELECT TOP 25 * FROM c WHERE c.userId=@owner AND c.kind=@kind ORDER BY c.updatedAt DESC",
      parameters:[{name:"@owner",value:owner},{name:"@kind",value:kind}]},path==="/userId"?{partitionKey:owner}:{}).fetchAll()
    return resources
  })
}
