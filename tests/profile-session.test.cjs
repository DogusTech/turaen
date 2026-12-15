const test = require("node:test")
const assert = require("node:assert/strict")
const Module = require("node:module")
require("tsx/cjs")

test("desktop profile is restored only from verified claims; logout revokes the session and expires scoped cookies", async () => {
  let cookie = "renderer-session", revoked
  const admin = {
    async verifySessionCookie(value, checkRevoked) {
      assert.equal(value, "renderer-session")
      if (checkRevoked && revoked) throw new Error("revoked")
      return { sub: "member", name: "Member", email: "member@example.invalid" }
    },
    async revokeRefreshTokens(uid) { revoked = uid },
  }
  const load = Module._load
  let profile, logout
  try {
    Module._load = function (id, ...args) {
      if (id === "next/headers") return { cookies: async () => ({ get: () => cookie ? { value: cookie } : undefined }) }
      if (id === "@/lib/firebase-admin") return { getAdminAuth: () => admin }
      return load.call(this, id, ...args)
    }
    profile = require("../app/api/auth/session/route").GET
    logout = require("../app/api/auth/logout/route").POST
  } finally { Module._load = load }
  assert.deepEqual((await (await profile()).json()).member, { displayName: "Member", email: "member@example.invalid" })
  const url = "https://app.test/api/auth/logout"
  assert.equal((await logout(new Request(url, { method: "POST", headers: { origin: "https://other.test" } }))).status, 403)
  assert.equal(revoked, undefined)
  const result = await logout(new Request(url, { method: "POST" }))
  assert.equal(result.status, 200)
  assert.equal(revoked, "member")
  for (const key of ["session", "turaen_plan", "ta_fp_challenge", "ta_fp_reset"]) {
    assert.equal(result.cookies.get(key)?.maxAge, 0)
    assert.equal(result.cookies.get(key)?.httpOnly, true)
  }
  assert.equal((await (await profile()).json()).member, null)
  cookie = null
  assert.equal((await (await profile()).json()).member, null)
})
