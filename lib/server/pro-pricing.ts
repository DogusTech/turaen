export function proPricing(env: Readonly<Record<string, string | undefined>> = process.env) {
  const priceId = env.STRIPE_PRO_PRICE_ID || env.STRIPE_PRICE_ID || ""
  const monthlyCents = Number(env.STRIPE_PRO_MONTHLY_AMOUNT_CENTS || "2000")
  const validAmount = Number.isSafeInteger(monthlyCents) && monthlyCents > 0
  const label = priceId ? env.NEXT_PUBLIC_PRO_PRICE_LABEL?.trim() || null
    : validAmount ? `${new Intl.NumberFormat("en-US", {
      style: "currency", currency: "USD", minimumFractionDigits: monthlyCents % 100 ? 2 : 0,
    }).format(monthlyCents / 100)} USD / month` : null
  return { priceId, monthlyCents, validAmount, label }
}
