import assert from "node:assert/strict"
import { test } from "node:test"
import { campaignHref, campaignTags } from "../lib/channel-attribution"

test("only campaign labels travel to plans or signup, not arbitrary query data", () => {
  const tags = campaignTags("?utm_source=glama&utm_medium=referral&utm_campaign=local&email=a@b.co&token=123")
  assert.equal(campaignHref("/#plans", tags), "/?utm_source=glama&utm_medium=referral&utm_campaign=local#plans")
  assert.equal(campaignHref("/signup?returnTo=%2Fmac-test", tags), "/signup?returnTo=%2Fmac-test&utm_source=glama&utm_medium=referral&utm_campaign=local")
  assert.equal(campaignHref("https://apps.microsoft.com/example?cid=abc", tags), "https://apps.microsoft.com/example?cid=abc")
  assert.equal(campaignTags("?utm_source=a@b.co&utm_medium=" + "a".repeat(65)).size, 0)
})
