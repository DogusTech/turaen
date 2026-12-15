import "server-only"
import { azureFetch, CloudError, readJson, setting } from "./transport"
import { ServiceBusClient } from "@azure/service-bus"
import { dependency } from "./insights"

let client:ServiceBusClient|undefined
function sdkQueue() {
  const cs=process.env.SERVICEBUS_CONNECTION_STRING,name=process.env.SERVICEBUS_QUEUE_NAME
  if(!cs && !name)return null
  if(!cs||!name)throw new CloudError(503,"Cloud queue configuration is incomplete.")
  return {client:client??=new ServiceBusClient(cs,{retryOptions:{maxRetries:1,timeoutInMs:5000}}),name}
}

function queue() {
  const namespace = setting("AZURE_SERVICE_BUS_NAMESPACE", /^[a-z][a-z0-9-]{4,48}[a-z0-9]$/)
  const name = setting("AZURE_SERVICE_BUS_QUEUE", /^[a-z0-9][a-z0-9_-]{0,79}$/)
  return `https://${namespace}.servicebus.windows.net/${name}/messages`
}

export async function sendJob(pk: string, jobId: string) {
  const sdk=sdkQueue()
  if(sdk) {
    const sender=sdk.client.createSender(sdk.name)
    try { await dependency("bus",()=>sender.sendMessages({messageId:`${pk}.${jobId}`,contentType:"application/json",body:{pk,jobId}},{abortSignal:AbortSignal.timeout(10000)}),()=>201) }
    finally {await sender.close()}
    return
  }
  const res = await azureFetch("bus", queue(), { method: "POST",
    headers: { "content-type": "application/json", BrokerProperties: JSON.stringify({ MessageId: `${pk}.${jobId}` }) },
    body: JSON.stringify({ pk, jobId }),
  })
  if (res.status !== 201) throw new CloudError(503, "Cloud queue did not confirm submission. Retry using the same job ID.")
}

export async function receiveJob() {
  const sdk=sdkQueue()
  if(sdk){
    const receiver=sdk.client.createReceiver(sdk.name,{receiveMode:"peekLock",maxAutoLockRenewalDurationInMs:120000})
    try {
      const [msg]=await dependency("bus",()=>receiver.receiveMessages(1,{maxWaitTimeInMs:1000,abortSignal:AbortSignal.timeout(10000)}),()=>200)
      if(!msg){await receiver.close();return null}
      return {value:msg.body,complete:()=>receiver.completeMessage(msg),close:()=>receiver.close()}
    } catch(error){await receiver.close();throw error}
  }
  const base = queue()
  const res = await azureFetch("bus", `${base}/head?timeout=1`, { method: "POST" })
  if (res.status === 204) return null
  if (res.status !== 201) throw new CloudError(503, "Cloud queue unavailable.")
  const location = res.headers.get("location") || ""
  // Never forward a workload token to an untrusted broker response URL.
  if (!location.startsWith(`${base}/`) || !/^\d+\/[a-f\d-]{36}$/i.test(location.slice(base.length + 1)))
    throw new CloudError(503, "Invalid broker lock location.")
  const value = await readJson(res, 1024)
  return { value, close:async()=>{}, complete: async () => {
    const ack = await azureFetch("bus", location, { method: "DELETE" })
    if (ack.status !== 200 && ack.status !== 204) throw new CloudError(503, "Queue completion not confirmed.")
  } }
}
