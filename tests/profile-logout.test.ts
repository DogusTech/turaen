import assert from "node:assert/strict"
import test from "node:test"
import { endAccountSession } from "../lib/auth/logout"

test("logout clears both credential stores and tries every session even when the network fails", async () => {
  const keys = ["ideaai_openai_api_key", "turaen_azure_api_key", "turaen_plan_state", "turaen:verification:signin", "turaen_projects"]
  const local = new Set(keys), session = new Set(keys)
  const original = Object.getOwnPropertyDescriptor(globalThis, "window")
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    localStorage: { removeItem: (key: string) => local.delete(key) },
    sessionStorage: { removeItem: (key: string) => session.delete(key) },
  } })
  try {
    const calls: string[] = []
    await assert.rejects(endAccountSession(async () => { calls.push("cloud"); throw new Error("offline") },
      async () => calls.push("firebase"), async () => calls.push("electron")), /retry/)
    assert.deepEqual(calls.sort(), ["cloud", "electron", "firebase"])
    assert.deepEqual([...local], ["turaen_projects"])
    assert.deepEqual([...session], ["turaen_projects"])
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original)
    else Reflect.deleteProperty(globalThis, "window")
  }
})
