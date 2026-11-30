/**
 * Canonical order reference normalization and deduplication utilities.
 * Ensures that numeric IDs (e.g. 11394) and string order references (e.g. "SHD-11394", "shd-11394 ")
 * resolve to a single canonical identifier ("SHD-11394").
 */

export function getCanonicalOrderRef(item: any): string {
  if (!item) return ''
  if (typeof item === 'string' || typeof item === 'number') {
    const raw = String(item).trim().toUpperCase()
    if (!raw) return ''
    if (raw.startsWith('SHD-')) return raw
    const digits = raw.replace(/\D/g, '')
    return digits ? `SHD-${digits}` : raw
  }

  const refCandidate = item.order_ref ?? item.orderRef ?? item.id
  if (refCandidate === undefined || refCandidate === null) return ''
  const raw = String(refCandidate).trim().toUpperCase()
  if (!raw) return ''
  if (raw.startsWith('SHD-')) return raw
  const digits = raw.replace(/\D/g, '')
  return digits ? `SHD-${digits}` : raw
}

export function extractNumericOrderId(rawId: unknown, fallback = 0): number {
  if (typeof rawId === 'number' && Number.isFinite(rawId)) return rawId
  const digits = String(rawId ?? '').replace(/\D/g, '')
  const parsed = parseInt(digits, 10)
  return Number.isFinite(parsed) ? parsed : fallback
}

export function deduplicateByOrderRef<T>(items: T[], preferHigherStage?: (a: T, b: T) => T): T[] {
  const map = new Map<string, T>()
  for (const item of items) {
    const key = getCanonicalOrderRef(item)
    if (!key) continue
    const existing = map.get(key)
    if (!existing) {
      map.set(key, item)
    } else if (preferHigherStage) {
      map.set(key, preferHigherStage(existing, item))
    }
  }
  return Array.from(map.values())
}

const EXPLICIT_PICKUP_ADDRESS_RE =
  /\b(store\s*pickup|storefront\s*counter\s*pickup|in-store\s*retail\s*counter|counter\s*pickup|self[\s-]*pickup)\b/i

/**
 * Canonical classifier for Store Pickup / Counter Pickup orders.
 * Ensures genuine pickup/POS orders never leak onto the Logistics Dispatch Board,
 * while free-delivery promo orders (delivery_fee = 0 with a delivery zone / base_delivery_fee > 0)
 * remain regular door deliveries even when the customer address is in Yaba or Sabo.
 */
export function isStorePickupOrder(order: any): boolean {
  if (!order) return false
  const address = String(order.delivery_address ?? order.address ?? '').trim().toLowerCase()
  const zone = String(order.delivery_zone ?? '').trim().toLowerCase()
  const notes = String(order.notes ?? '').toLowerCase()
  const delivStatus = String(order.delivery_status ?? '').trim().toLowerCase()
  const deliveryType = String(order.delivery_type ?? order.fulfillment_type ?? '').trim().toLowerCase()
  const channel = String(order.channel ?? '').trim().toLowerCase()
  const baseFee = Number(order.base_delivery_fee) || 0

  if (delivStatus === 'collected') return true

  // A positive base_delivery_fee or a non-pickup delivery zone always indicates door delivery
  if (baseFee > 0) return false
  if (zone && !zone.includes('pickup')) return false

  return Boolean(
    zone.includes('pickup') ||
    deliveryType === 'pickup' ||
    channel === 'walk-in pos' ||
    notes.includes('[via walk-in pos]') ||
    EXPLICIT_PICKUP_ADDRESS_RE.test(address) ||
    delivStatus === 'ready_for_pickup'
  )
}

/**
 * True when an order received free customer delivery via a promo/discount while still
 * carrying a positive underlying zone rate in base_delivery_fee for rider accounting.
 */
export function isFreeDeliveryPromoOrder(order: any): boolean {
  if (!order || isStorePickupOrder(order)) return false
  const customerFee = Number(order.customer_delivery_fee ?? order.delivery_fee) || 0
  const baseFee = Number(order.base_delivery_fee) || 0
  return customerFee === 0 && baseFee > 0
}

/**
 * Returns the fee used for rider trip accounting and dispatch payout:
 * - 0 for Store Pickup / Walk-in POS
 * - customer-paid delivery_fee when > 0
 * - underlying zone base_delivery_fee when delivery_fee === 0 (free-delivery promo)
 * - fallback (default 3000) only when neither fee is present
 */
export function getEffectiveRiderDeliveryFee(order: any, fallback = 3000): number {
  if (!order) return fallback
  if (isStorePickupOrder(order)) return 0
  const fee = Number(order.delivery_fee)
  if (Number.isFinite(fee) && fee > 0) return fee
  const baseFee = Number(order.base_delivery_fee)
  if (Number.isFinite(baseFee) && baseFee > 0) return baseFee
  return fallback
}


