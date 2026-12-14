import { NextResponse } from "next/server"
import { resolveRequestEntitlement } from "@/lib/server/entitlement"
import { formatUsd, outstandingInvoice, payInvoice } from "@/lib/gpu-billing"
import { GPU_MODEL_LABEL } from "@/lib/gpu-metering"
import { gpuBillingState, readLedger, writeLedger } from "@/lib/server/gpu-ledger"

const NO_STORE = { "Cache-Control": "no-store" }

/**
 * Settles an open/overdue GPU invoice and immediately clears the billing lock.
 *
 * Body: `{ invoiceId?: string }`. When `invoiceId` is omitted the earliest
 * outstanding invoice is paid, which is what the UI `Pay Invoice` action uses.
 *
 * On success the Cloud GPU is re-enabled at once: the response includes the
 * refreshed billing snapshot with `locked: false`.
 */
export async function POST(request: Request) {
  const entitlement = resolveRequestEntitlement(request)

  let body: { invoiceId?: unknown } = {}
  try {
    body = await request.json()
  } catch {
    // An empty body is valid: default to the earliest outstanding invoice.
  }

  const ledger = readLedger(request)
  const requestedId = typeof body.invoiceId === "string" ? body.invoiceId : ""
  const target = requestedId
    ? ledger.invoices.find((invoice) => invoice.invoiceId === requestedId) ?? null
    : outstandingInvoice(ledger)

  if (!target) {
    return NextResponse.json(
      {
        error: requestedId
          ? `Invoice ${requestedId} was not found for this account.`
          : "There is no outstanding GPU invoice to pay.",
        code: "NO_OUTSTANDING_INVOICE",
        billing: gpuBillingState(entitlement.tier, entitlement.unlimited, ledger),
      },
      { status: 404, headers: NO_STORE },
    )
  }

  if (target.status === "paid") {
    return NextResponse.json(
      {
        error: `Invoice ${target.invoiceId} is already paid.`,
        code: "INVOICE_ALREADY_PAID",
        invoice: target,
        billing: gpuBillingState(entitlement.tier, entitlement.unlimited, ledger),
      },
      { status: 409, headers: NO_STORE },
    )
  }

  const { ledger: paidLedger, invoice } = payInvoice(ledger, target.invoiceId)
  writeLedger(request, paidLedger)
  const snapshot = gpuBillingState(entitlement.tier, entitlement.unlimited, paidLedger)

  return NextResponse.json(
    {
      paid: true,
      invoice,
      clearedLock: snapshot.locked === false,
      message: `Invoice ${target.invoiceId} (${formatUsd(target.amountUsd)}) paid. ${GPU_MODEL_LABEL} is re-enabled.`,
      invoices: paidLedger.invoices,
      billing: snapshot,
      usagePercent: snapshot.usagePercent,
      remainingQuota: snapshot.unlimited ? null : snapshot.remainingQuota,
      remainingCredits: snapshot.remainingCredits,
    },
    { headers: NO_STORE },
  )
}