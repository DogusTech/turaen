/**
 * Smart GPU billing: usage ledger, invoice lifecycle and the payment
 * lock/unlock rules for the on-demand (scale-to-zero) Modal Cloud GPU.
 *
 * # Lifecycle
 *
 * Metered GPU seconds accrue onto the *current* invoice as a `draft`, then it is
 * `open`ed (issued) and becomes payable. Every invoice has a 7-day due date:
 *
 *   draft ──issue──▶ open ──pay──▶ paid
 *                      │
 *                      └── past dueDate ──▶ overdue ──pay──▶ paid
 *
 * Access rules enforced by `/api/gpu/chat`:
 *   - `overdue` (past due date, unpaid)  → BLOCK with HTTP 402 `BILLING_OVERDUE`
 *   - `open` / `draft` / `paid`          → allowed (subject to quota/credits)
 *   - paying an open/overdue invoice clears the lock immediately.
 *
 * # Billing safety
 *
 * `accrueUsage` only records seconds when `succeeded === true`, so a timeout,
 * 5xx or network failure never adds a billable second and never advances the
 * invoice balance.
 *
 * This module is dependency-free (no Stripe/Firestore import) so it can run in a
 * route handler, an Electron main process or a test harness.
 */

import {
  type GpuMeterInput,
  GPU_EFFECTIVE_RATE_PER_SECOND,
  PRO_PLAN_GPU_SECONDS,
  computeGpuUsage,
  gpuUsagePercent,
  roundCurrency,
} from "./gpu-metering"

/** Days after issue before an unpaid invoice becomes overdue. */
export const INVOICE_DUE_DAYS = 7
/** Milliseconds in the invoice grace period. */
export const INVOICE_DUE_MS = INVOICE_DUE_DAYS * 24 * 60 * 60 * 1000

export type InvoiceStatus = "draft" | "open" | "paid" | "overdue"

export interface GpuInvoice {
  /** Stable invoice identifier, e.g. `inv_1700000000000_abcd12`. */
  invoiceId: string
  /** Total amount billed on this invoice, in USD (2x-marked-up GPU seconds). */
  amountUsd: number
  /** Total metered active GPU seconds on this invoice. */
  activeSeconds: number
  status: InvoiceStatus
  /** ISO timestamp the invoice was issued. */
  issuedAt: string
  /** ISO timestamp the invoice becomes overdue (issuedAt + 7 days). */
  dueDate: string
  /** ISO timestamp the invoice was settled, when paid. */
  paidAt?: string
}

/** The full per-account billing ledger. */
export interface GpuBillingLedger {
  /** Every invoice ever issued for the account, newest last. */
  invoices: GpuInvoice[]
  /** GPU seconds metered onto the current draft invoice. */
  draftActiveSeconds: number
  /** USD accrued onto the current draft invoice. */
  draftAmountUsd: number
  /** Pay-As-You-Go credit balance remaining, in USD. */
  creditsUsd: number
  /** GPU seconds consumed from the Pro Plan allowance. */
  usedGpuSeconds: number
}

/** A concise, client-facing billing snapshot. */
export interface GpuBillingSnapshot {
  /** The invoice the user must pay, when a bill is due or overdue. */
  dueInvoice: GpuInvoice | null
  /** True when `dueInvoice` is past its due date and unpaid. */
  locked: boolean
  /** Exact unpaid amount the user owes right now, in USD. */
  amountDueUsd: number
  /** Due date of the outstanding invoice, ISO string. */
  dueDate: string | null
  /** Pro Plan GPU usage percentage (0–100). */
  usagePercent: number
  /** Pay-As-You-Go credit balance remaining, in USD. */
  remainingCredits: number
  /** GPU seconds remaining in the Pro Plan allowance. */
  remainingQuota: number
  /** True when the local-dev entitlement bypasses billing entirely. */
  unlimited: boolean
}

/** Creates an empty ledger for a new account. */
export function createLedger(): GpuBillingLedger {
  return { invoices: [], draftActiveSeconds: 0, draftAmountUsd: 0, creditsUsd: 0, usedGpuSeconds: 0 }
}

let invoiceCounter = 0

/** Generates a stable, collision-resistant invoice id. */
export function createInvoiceId(now: number = Date.now()): string {
  invoiceCounter += 1
  const suffix = Math.random().toString(36).slice(2, 8)
  return `inv_${now}_${invoiceCounter.toString(36)}${suffix}`
}

/**
 * True when an issued invoice's due date has passed while it is still unpaid.
 * `draft` invoices are not yet issued, and `paid` invoices are settled.
 */
export function isInvoiceOverdue(invoice: GpuInvoice, now: number = Date.now()): boolean {
  if (invoice.status === "paid" || invoice.status === "draft") return false
  const due = Date.parse(invoice.dueDate)
  if (!Number.isFinite(due)) return false
  return now > due
}

/** Re-evaluates an invoice's status against the current clock. */
export function refreshInvoiceStatus(invoice: GpuInvoice, now: number = Date.now()): GpuInvoice {
  if (invoice.status === "paid" || invoice.status === "draft") return invoice
  return isInvoiceOverdue(invoice, now) ? { ...invoice, status: "overdue" } : invoice
}

/**
 * Issues the current draft invoice: it becomes payable (`open`) with a due date
 * of `INVOICE_DUE_DAYS` days from now. A zero-value draft is left untouched.
 */
export function issueInvoice(
  ledger: GpuBillingLedger,
  now: number = Date.now(),
): { ledger: GpuBillingLedger; invoice: GpuInvoice | null } {
  if (ledger.draftActiveSeconds <= 0 && ledger.draftAmountUsd <= 0) {
    return { ledger, invoice: null }
  }
  const issuedAt = new Date(now).toISOString()
  const invoice: GpuInvoice = {
    invoiceId: createInvoiceId(now),
    amountUsd: roundCurrency(ledger.draftAmountUsd),
    activeSeconds: roundCurrency(ledger.draftActiveSeconds),
    status: "open",
    issuedAt,
    dueDate: new Date(now + INVOICE_DUE_MS).toISOString(),
  }
  return {
    ledger: { ...ledger, invoices: [...ledger.invoices, invoice], draftActiveSeconds: 0, draftAmountUsd: 0 },
    invoice,
  }
}

/**
 * Records one completed GPU call against the ledger.
 *
 * Subtracting metered seconds from the Pro Plan allowance is free (already
 * covered by the subscription); seconds beyond the allowance are billable and
 * accrue onto the current draft invoice at the 2x-marked-up rate.
 *
 * A failed call (`succeeded === false`) records nothing.
 */
export function accrueUsage(
  ledger: GpuBillingLedger,
  input: { activeSeconds: number; succeeded: boolean },
): GpuBillingLedger {
  const activeSeconds = Math.max(0, Number(input.activeSeconds) || 0)
  if (!input.succeeded || activeSeconds === 0) return ledger

  const remainingQuota = Math.max(0, PRO_PLAN_GPU_SECONDS - ledger.usedGpuSeconds)
  const freeSeconds = Math.min(remainingQuota, activeSeconds)
  const billableSeconds = Math.max(0, activeSeconds - freeSeconds)
  const billedAmount = roundCurrency(billableSeconds * GPU_EFFECTIVE_RATE_PER_SECOND)

  return {
    ...ledger,
    // Clamp at the cap: over-consuming seconds must bill, never over-credit.
    usedGpuSeconds: Math.min(PRO_PLAN_GPU_SECONDS, ledger.usedGpuSeconds + freeSeconds),
    draftActiveSeconds: roundCurrency(ledger.draftActiveSeconds + billableSeconds),
    draftAmountUsd: roundCurrency(ledger.draftAmountUsd + billedAmount),
  }
}

/**
 * Settles an invoice by id, marking it `paid` and stamping `paidAt`.
 * Returns the updated ledger plus whether a matching invoice was found.
 */
export function payInvoice(
  ledger: GpuBillingLedger,
  invoiceId: string,
  now: number = Date.now(),
): { ledger: GpuBillingLedger; invoice: GpuInvoice | null; found: boolean } {
  let found: GpuInvoice | null = null
  const invoices = ledger.invoices.map((invoice) => {
    if (invoice.invoiceId !== invoiceId || invoice.status === "paid") return invoice
    const paid: GpuInvoice = { ...refreshInvoiceStatus(invoice, now), status: "paid", paidAt: new Date(now).toISOString() }
    found = paid
    return paid
  })
  return { ledger: { ...ledger, invoices }, invoice: found, found: Boolean(found) }
}

/** The earliest unpaid (`open`/`overdue`) invoice, if any. */
export function outstandingInvoice(ledger: GpuBillingLedger, now: number = Date.now()): GpuInvoice | null {
  const unpaid = ledger.invoices
    .map((invoice) => refreshInvoiceStatus(invoice, now))
    .filter((invoice) => invoice.status === "open" || invoice.status === "overdue")
  if (!unpaid.length) return null
  // Overdue invoices take priority: they are what blocks access.
  return unpaid.find((invoice) => invoice.status === "overdue") ?? unpaid[0]
}

/**
 * Builds the client-facing billing snapshot, including the exact unpaid amount
 * and due date used to explain a `BILLING_OVERDUE` lock.
 */
export function billingSnapshot(
  ledger: GpuBillingLedger,
  meter: GpuMeterInput,
  now: number = Date.now(),
): GpuBillingSnapshot {
  const usage = computeGpuUsage(meter)
  const due = outstandingInvoice(ledger, now)
  return {
    dueInvoice: due,
    locked: Boolean(due && due.status === "overdue"),
    amountDueUsd: due ? roundCurrency(due.amountUsd) : 0,
    dueDate: due ? due.dueDate : null,
    usagePercent: gpuUsagePercent(meter),
    remainingCredits: ledger.creditsUsd,
    remainingQuota: usage.unlimited ? Number.POSITIVE_INFINITY : usage.remainingQuota,
    unlimited: usage.unlimited,
  }
}

/** Human-readable money formatting shared by API responses and the UI. */
export function formatUsd(value: number): string {
  return `$${roundCurrency(Math.max(0, value)).toFixed(2)}`
}