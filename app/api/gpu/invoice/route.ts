import { NextResponse } from "next/server"
import { resolveRequestEntitlement } from "@/lib/server/entitlement"
import { billingSnapshot, issueInvoice, outstandingInvoice, INVOICE_DUE_DAYS } from "@/lib/gpu-billing"
import { GPU_ISOLATION_SUMMARY, GPU_PRIVACY_BADGE, resolveGpuConfig } from "@/lib/gpu-metering"
import { gpuBillingState, gpuMeterInput, readLedger, writeLedger } from "@/lib/server/gpu-ledger"

const NO_STORE = { "Cache-Control": "no-store" }

/**
 * Returns the GPU billing ledger for the current account.
 *
 * `?issue=1` finalizes the current draft into a payable invoice (used when a
 * billing period closes), then returns the fresh snapshot.
 */
export async function GET(request: Request) {
  const entitlement = resolveRequestEntitlement(request)
  let ledger = readLedger(request)

  const url = new URL(request.url)
  if (url.searchParams.get("issue") === "1") {
    const issued = issueInvoice(ledger)
    if (issued.invoice) {
      ledger = issued.ledger
      writeLedger(request, ledger)
    }
  }

  const snapshot = gpuBillingState(entitlement.tier, entitlement.unlimited, ledger)
  return NextResponse.json(
    {
      tier: entitlement.tier,
      unlimited: entitlement.unlimited,
      dueDays: INVOICE_DUE_DAYS,
      dueInvoice: snapshot.dueInvoice,
      due: outstandingInvoice(ledger),
      locked: snapshot.locked,
      amountDueUsd: snapshot.amountDueUsd,
      dueDate: snapshot.dueDate,
      usagePercent: snapshot.usagePercent,
      remainingQuota: snapshot.unlimited ? null : snapshot.remainingQuota,
      remainingCredits: snapshot.remainingCredits,
      draftAmountUsd: ledger.draftAmountUsd,
      draftActiveSeconds: ledger.draftActiveSeconds,
      invoices: ledger.invoices,
      billing: snapshot,
      // Self-hosted GPU context for the billing panel (no internal URL leaked).
      configured: resolveGpuConfig().configured,
      privacy: { badge: GPU_PRIVACY_BADGE, summary: GPU_ISOLATION_SUMMARY },
    },
    { headers: NO_STORE },
  )
}

// Also expose the same snapshot via POST for clients that cannot use query params.
export async function POST(request: Request) {
  const entitlement = resolveRequestEntitlement(request)
  const ledger = readLedger(request)
  const meter = gpuMeterInput(entitlement.tier, entitlement.unlimited, ledger)
  return NextResponse.json(
    { invoices: ledger.invoices, billing: billingSnapshot(ledger, meter), draftAmountUsd: ledger.draftAmountUsd },
    { headers: NO_STORE },
  )
}