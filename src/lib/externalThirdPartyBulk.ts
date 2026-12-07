export interface BulkExternal3PTransferCandidate {
  status?: string | null
  rider_type?: string | null
  customer_delivery_fee?: number | null
}

export interface BulkExternal3PHandoverCandidate {
  external_rider_status?: string | null
  customer_delivery_fee?: number | null
}

export function filterEligibleBulkExternal3PTransferOrders<T extends BulkExternal3PTransferCandidate>(
  items: T[]
): T[] {
  return items.filter((item) => {
    const status = String(item.status || '').toLowerCase().trim()
    if (status === 'delivered' || status === 'cancelled' || status === 'failed') {
      return false
    }
    return item.rider_type !== 'external_third_party'
  })
}

export function filterEligibleBulkExternal3PHandoverOrders<T extends BulkExternal3PHandoverCandidate>(
  items: T[]
): T[] {
  return items.filter(
    (item) => String(item.external_rider_status || '').toLowerCase().trim() !== 'collected'
  )
}

export function resolveBulkExternal3PHandoverPayout(
  customerDeliveryFee: number,
  requestedPayout?: number | null,
  preferredMethod: 'cash' | 'bank_transfer' | 'none' = 'cash'
):
  | { valid: true; payoutAmount: number; payoutMethod: 'cash' | 'bank_transfer' | 'none' }
  | { valid: false; error: string } {
  const maxAllowed = Math.max(0, Number(customerDeliveryFee) || 0)
  const payout =
    requestedPayout === undefined || requestedPayout === null
      ? maxAllowed
      : Number(requestedPayout)

  if (!Number.isFinite(payout) || payout < 0) {
    return { valid: false, error: 'Payout amount must be 0 or greater.' }
  }
  if (payout > maxAllowed) {
    return {
      valid: false,
      error: `Payout amount (₦${payout.toLocaleString()}) cannot exceed the customer paid fee (₦${maxAllowed.toLocaleString()}).`,
    }
  }
  if (payout === 0) {
    return { valid: true, payoutAmount: 0, payoutMethod: 'none' }
  }
  if (preferredMethod !== 'cash' && preferredMethod !== 'bank_transfer') {
    return { valid: false, error: 'Select Cash or Bank Transfer as the payout method.' }
  }
  return { valid: true, payoutAmount: payout, payoutMethod: preferredMethod }
}

export function summarizeBulkTransferOrders(
  items: Array<{ customer_delivery_fee?: number | null }>
): {
  totalCount: number
  paidCount: number
  freeCount: number
  totalPayoutQueue: number
} {
  let paidCount = 0
  let freeCount = 0
  let totalPayoutQueue = 0

  for (const item of items) {
    const fee = Math.max(0, Number(item.customer_delivery_fee) || 0)
    if (fee > 0) {
      paidCount += 1
      totalPayoutQueue += fee
    } else {
      freeCount += 1
    }
  }

  return {
    totalCount: items.length,
    paidCount,
    freeCount,
    totalPayoutQueue,
  }
}
