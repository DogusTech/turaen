import assert from "node:assert/strict"
import { test } from "node:test"
import { proPricing } from "../lib/server/pro-pricing"

test("inline subscription price follows checkout cents, not a stale Price ID label", () => {
  assert.equal(proPricing({}).label, "$20 USD / month")
  assert.equal(proPricing({ STRIPE_PRO_MONTHLY_AMOUNT_CENTS: "2550", NEXT_PUBLIC_PRO_PRICE_LABEL: "Old price" }).label, "$25.50 USD / month")
  assert.equal(proPricing({ STRIPE_PRO_MONTHLY_AMOUNT_CENTS: "invalid" }).label, null)
})

test("a configured Stripe Price never advertises the inline fallback", () => {
  assert.equal(proPricing({ STRIPE_PRICE_ID: "fixture" }).label, null)
  assert.equal(proPricing({ STRIPE_PRO_PRICE_ID: "fixture", NEXT_PUBLIC_PRO_PRICE_LABEL: "€120 / year" }).label, "€120 / year")
})
