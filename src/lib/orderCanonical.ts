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
  const rawCustomerFee = order.customer_delivery_fee ?? order.delivery_fee
  const customerFee = Number(rawCustomerFee)
  const baseFee = Number(order.base_delivery_fee) || 0
  return (rawCustomerFee === null || rawCustomerFee === undefined || customerFee === 0) && baseFee > 0
}

/**
 * True when an order received EITHER free delivery (₦0) OR a reduced-fee promo override
 * (e.g., customer paid ₦500 on a ₦4,500 zone) where rider accounting still owes the full base zone fee.
 */
export function isSubsidizedDeliveryPromoOrder(order: any): boolean {
  if (!order || isStorePickupOrder(order)) return false
  const baseFee = Number(order.base_delivery_fee) || 0
  if (baseFee <= 0) return false
  const rawCustomerFee = order.customer_delivery_fee ?? order.delivery_fee
  const customerFee = rawCustomerFee === null || rawCustomerFee === undefined ? 0 : Number(rawCustomerFee)
  return Number.isFinite(customerFee) && customerFee >= 0 && customerFee < baseFee
}

/**
 * Returns the fee used for rider trip accounting and dispatch payout:
 * - 0 for Store Pickup / Walk-in POS
 * - MAX(delivery_fee, base_delivery_fee) when either is > 0:
 *     * Free delivery promo (0 vs 4000) -> 4000
 *     * Reduced-fee promo override (500 vs 4500) -> 4500
 *     * 2x Dedicated Dispatch surcharge (8000 vs 4000) -> 8000
 * - fallback (default 3000) only when neither fee is present
 */
export function getEffectiveRiderDeliveryFee(order: any, fallback = 3000): number {
  if (!order) return fallback
  if (isStorePickupOrder(order)) return 0
  const fee = Number(order.delivery_fee)
  const baseFee = Number(order.base_delivery_fee)
  const bestFee = Math.max(
    Number.isFinite(fee) && fee > 0 ? fee : 0,
    Number.isFinite(baseFee) && baseFee > 0 ? baseFee : 0
  )
  if (bestFee > 0) return bestFee
  return fallback
}

/**
 * Cross-browser timestamp parser safe in Safari/WebKit, Chrome, and Node.
 * Normalizes space-separated timestamps ("2026-12-02 08:00:00"), 12-hour strings
 * ("2026-12-02 12:00 PM"), and bare dates ("2026-12-02") to Lagos UTC+1 ISO-8601.
 */
export function parseOpsTimestamp(raw?: string | null): number {
  if (!raw || typeof raw !== 'string') return NaN
  const s = raw.trim()
  if (!s) return NaN

  // Bare date "YYYY-MM-DD" -> 08:00 AM Lagos opening time
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return Date.parse(`${s}T08:00:00+01:00`)
  }

  // "YYYY-MM-DD H:MM AM/PM" or "YYYY-MM-DD HH:MM:SS AM/PM"
  const ampmMatch = s.match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i)
  if (ampmMatch) {
    const [, datePart, rawH, min, sec = '00', mer] = ampmMatch
    let h = Number(rawH)
    const isPm = mer.toUpperCase() === 'PM'
    if (isPm && h < 12) h += 12
    if (!isPm && h === 12) h = 0
    return Date.parse(`${datePart}T${String(h).padStart(2, '0')}:${min}:${sec}+01:00`)
  }

  // Space-separated "YYYY-MM-DD HH:MM(:SS)" -> Safari-safe ISO with Lagos offset if no tz present
  const spaceMatch = s.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)(.*)$/)
  if (spaceMatch) {
    const [, datePart, timePart, tzRest] = spaceMatch
    const normalizedTime = timePart.length === 5 ? `${timePart}:00` : timePart
    const trimmedTz = (tzRest || '').trim()
    if (!trimmedTz) {
      return Date.parse(`${datePart}T${normalizedTime}+01:00`)
    }
    return Date.parse(`${datePart}T${normalizedTime}${trimmedTz.replace(/\s+/g, '')}`)
  }

  return Date.parse(s)
}

/**
 * Authoritative Website Order fulfillment stage resolver aligned between
 * SmokeyOpsContext hydration and WebsiteOrdersPage server pagination.
 */
export function deriveWebsiteOrderFulfillmentStatus(
  raw: any
): 'in_intake' | 'packaging' | 'ready_for_dispatch' | 'in_transit' | 'delivered' {
  if (!raw) return 'in_intake'
  const delivStatus = String(raw.delivery_status || '').toLowerCase().trim()
  const pkgStatus = String(raw.packaging_status || '').toLowerCase().trim()
  const orderStatus = String(raw.status || '').toLowerCase().trim()
  const rawRider = String(raw.rider_name || '').trim()
  const hasRider = Boolean(
    rawRider &&
    rawRider !== 'Unassigned' &&
    rawRider !== 'Pending Rider' &&
    rawRider !== 'Dispatched Courier'
  )

  if (
    Boolean(raw.delivered_at) ||
    delivStatus.includes('deliver') ||
    delivStatus === 'collected' ||
    orderStatus === 'delivered'
  ) {
    return 'delivered'
  }

  if (
    hasRider &&
    (Boolean(raw.pickup_at) ||
      delivStatus.includes('transit') ||
      delivStatus.includes('out_for_delivery') ||
      delivStatus.includes('on_road'))
  ) {
    return 'in_transit'
  }

  if (
    pkgStatus === 'packaged' ||
    Boolean(raw.packaged_at) ||
    delivStatus.includes('ready for dispatch') ||
    delivStatus.includes('ready for pickup') ||
    delivStatus.includes('ready_for_dispatch') ||
    delivStatus.includes('ready_for_pickup') ||
    delivStatus === 'packaged' ||
    (delivStatus.includes('assigned') && hasRider) ||
    hasRider
  ) {
    return 'ready_for_dispatch'
  }

  if (
    pkgStatus === 'in_packaging' ||
    delivStatus.includes('in packaging') ||
    delivStatus.includes('pack') ||
    orderStatus === 'processing' ||
    delivStatus.includes('reschedul') ||
    delivStatus.includes('schedul')
  ) {
    return 'packaging'
  }

  return 'in_intake'
}



