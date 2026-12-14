const encode = (bytes:Uint8Array) => {
  let text=""
  for(let i=0;i<bytes.length;i+=8192) text+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(text)
}
const decode = (value:string) => Uint8Array.from(atob(value),c=>c.charCodeAt(0))
async function derive(passphrase:string,salt:Uint8Array<ArrayBuffer>) {
  if (passphrase.length<12) throw new Error("Use a backup passphrase of at least 12 characters.")
  const material=await crypto.subtle.importKey("raw",new TextEncoder().encode(passphrase),"PBKDF2",false,["deriveKey"])
  return crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",iterations:600000,salt},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"])
}
type Envelope={snapshotId:string;iv:string;salt:string;ciphertext:string}
export async function sealWorkspaceBackup(value:object,passphrase:string) {
  const plain=new TextEncoder().encode(JSON.stringify(value))
  if (plain.length>256*1024-16) throw new Error("Snapshot exceeds 256 KiB. Try a manifest without the Git diff.")
  const snapshotId=crypto.randomUUID(), iv=crypto.getRandomValues(new Uint8Array(12)),salt=crypto.getRandomValues(new Uint8Array(16))
  const key=await derive(passphrase,salt)
  const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:new TextEncoder().encode(snapshotId)},key,plain)
  return {snapshotId,cloudConsent:true,iv:encode(iv),salt:encode(salt),ciphertext:encode(new Uint8Array(cipher))}
}
export async function openWorkspaceBackup(data:Envelope,passphrase:string) {
  const key=await derive(passphrase,decode(data.salt))
  try {
    return await crypto.subtle.decrypt({name:"AES-GCM",iv:decode(data.iv),additionalData:new TextEncoder().encode(data.snapshotId)},key,decode(data.ciphertext))
  } catch { throw new Error("Could not decrypt this backup. Check the ID and passphrase.") }
}
