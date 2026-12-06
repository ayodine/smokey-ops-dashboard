import type { StorePickupOrder } from './smokeyData.ts'
import {
  extractNumericOrderId,
  getCanonicalOrderRef,
  isStorePickupOrder,
} from './orderCanonical.ts'
import {
  formatDateRangeLabel,
  matchesDateRange,
  toSortableTimestamp,
  type DateRange,
} from './dateFilterUtils.ts'

export interface StorePickupMetrics {
  totalPickups: number
  readyCount: number
  collectedCount: number
  totalValue: number
  collectedValue: number
  pendingValue: number
  collectionRate: number
  periodLabel: string
  isFiltered: boolean
  collectedCardTitle: string
}

/**
 * Normalizes bare UTC-like database/cache timestamps (`YYYY-MM-DD HH:mm:ss`)
 * into explicit UTC ISO strings (`YYYY-MM-DDTHH:mm:ssZ`) so local business-day
 * matching (e.g. Africa/Lagos GMT+1) never drifts across midnight.
 */
export function normalizePickupTimestamp(raw?: string | null): string {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  const bareMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/)
  if (bareMatch) {
    return `${bareMatch[1]}T${bareMatch[2]}Z`
  }
  return trimmed
}

/**
 * Canonical audit timestamp for a Store Pickup order (`packaged_at || collected_at`),
 * aligned 1:1 with the "Ready Since" column so KPI totals and table rows reconcile exactly.
 */
export function getStorePickupAuditDate(
  order: Pick<StorePickupOrder, 'packaged_at' | 'collected_at'>
): string {
  return normalizePickupTimestamp(order.packaged_at || order.collected_at || '')
}

/**
 * Maps an authoritative Supabase `orders` row into a `StorePickupOrder`,
 * returning `null` for non-pickup orders or orders still awaiting packaging.
 */
export function mapAuthoritativeOrderToStorePickup(raw: any): StorePickupOrder | null {
  if (!raw || raw.deleted_at) return null

  const normStatus = String(raw.status || '').trim().toLowerCase()
  if (['pending_payment', 'cancelled', 'refunded'].includes(normStatus)) {
    return null
  }

  if (!isStorePickupOrder(raw)) {
    return null
  }

  const normPkgStatus = String(raw.packaging_status || '').trim().toLowerCase()
  const normDelivStatus = String(raw.delivery_status || '').trim().toLowerCase()
  const isDelivered =
    normStatus === 'delivered' ||
    normDelivStatus === 'delivered' ||
    normDelivStatus === 'collected' ||
    Boolean(raw.delivered_at)

  const isPackagedPickup = Boolean(
    normPkgStatus === 'packaged' ||
      normPkgStatus === 'dispatched' ||
      raw.packaged_at ||
      normDelivStatus === 'ready_for_pickup' ||
      isDelivered
  )

  if (!isPackagedPickup) {
    return null
  }

  const orderRef = getCanonicalOrderRef(raw) || String(raw.id || '').trim()
  if (!orderRef) return null

  const numericId = extractNumericOrderId(raw.id ?? orderRef, 0)
  const customerName = String(raw.customer_name || 'Walk-in Customer').trim() || 'Walk-in Customer'
  const phone = String(raw.customer_phone || raw.phone || '').trim()
  const address = String(raw.delivery_address || raw.address || 'Store Pickup Counter').trim()

  const noteText = String(raw.notes || '')
  const noteMatch = noteText.match(
    /\[Store Pickup Collected by:\s*([^,\]]+?),\s*Handover:\s*([^,\]]+?)(?:,\s*Phone:\s*([^\]]+?))?\]/i
  )

  const collectedBy =
    noteMatch?.[1]?.trim() ||
    raw.collected_by ||
    (isDelivered ? customerName : null)
  const handoverStaff = noteMatch?.[2]?.trim() || raw.handover_staff || null
  const collectorPhone = noteMatch?.[3]?.trim() || raw.collector_phone || (phone || null)

  const rawItems = Array.isArray(raw.order_items) ? raw.order_items : []
  const itemsSummary =
    rawItems.length > 0
      ? rawItems
          .map((item: any) => {
            const qty = Number(item?.qty) || 1
            const name = String(item?.name || 'Item').trim()
            return `${qty}x ${name}`
          })
          .join(', ')
      : String(raw.items_summary || 'Store Pickup Order')

  return {
    id: numericId,
    order_ref: orderRef,
    customer_name: customerName,
    phone,
    address,
    total_amount: Number(raw.total ?? raw.total_amount) || 0,
    payment_status: 'paid',
    order_status: isDelivered ? 'collected' : 'ready_for_pickup',
    packaged_at: String(raw.packaged_at || raw.created_at || ''),
    collected_at: isDelivered
      ? String(raw.delivered_at || raw.pickup_at || raw.updated_at || raw.created_at || '') || null
      : null,
    collected_by: collectedBy,
    handover_staff: handoverStaff,
    collector_phone: collectorPhone,
    items_summary: itemsSummary,
  }
}

/**
 * Merges historical DB Store Pickup records with live in-memory context records,
 * deduplicating by canonical order reference and preserving live handover metadata.
 */
export function mergeStorePickupOrders(
  dbOrders: StorePickupOrder[],
  liveOrders: StorePickupOrder[]
): StorePickupOrder[] {
  const byRef = new Map<string, StorePickupOrder>()

  const upsert = (candidate: StorePickupOrder, preferCandidateOnTie: boolean) => {
    const key = getCanonicalOrderRef(candidate)
    if (!key) return
    const existing = byRef.get(key)
    if (!existing) {
      byRef.set(key, candidate)
      return
    }

    const existingCollected = existing.order_status === 'collected'
    const candidateCollected = candidate.order_status === 'collected'
    const isCollected = existingCollected || candidateCollected

    const primary =
      candidateCollected && !existingCollected
        ? candidate
        : existingCollected && !candidateCollected
          ? existing
          : preferCandidateOnTie
            ? candidate
            : existing
    const secondary = primary === candidate ? existing : candidate

    byRef.set(key, {
      ...secondary,
      ...primary,
      order_status: isCollected ? 'collected' : 'ready_for_pickup',
      packaged_at: primary.packaged_at || secondary.packaged_at,
      collected_at: isCollected ? (primary.collected_at || secondary.collected_at || null) : null,
      collected_by: isCollected ? (primary.collected_by || secondary.collected_by || null) : null,
      handover_staff: isCollected ? (primary.handover_staff || secondary.handover_staff || null) : null,
      collector_phone: primary.collector_phone || secondary.collector_phone || null,
      items_summary:
        primary.items_summary && primary.items_summary !== 'Store Pickup Order'
          ? primary.items_summary
          : secondary.items_summary || primary.items_summary,
    })
  }

  for (const row of dbOrders) {
    upsert(row, false)
  }
  for (const row of liveOrders) {
    upsert(row, true)
  }

  return Array.from(byRef.values()).sort((a, b) => {
    const tsB = toSortableTimestamp(getStorePickupAuditDate(b))
    const tsA = toSortableTimestamp(getStorePickupAuditDate(a))
    if (tsB !== tsA) return tsB - tsA
    return b.id - a.id
  })
}

/**
 * Filters Store Pickup orders against the active DateRange using the canonical audit timestamp.
 */
export function filterStorePickupsByDateRange(
  orders: StorePickupOrder[],
  dateRange: DateRange | null | undefined,
  now: Date = new Date()
): StorePickupOrder[] {
  if (!dateRange || (dateRange.presetKey === 'all' && !dateRange.start && !dateRange.end)) {
    return orders
  }
  return orders.filter((order) => matchesDateRange(getStorePickupAuditDate(order), dateRange, now))
}

/**
 * Computes reactive Store Pickup KPI metrics and dynamic labels for a date-filtered slice.
 */
export function computeStorePickupMetrics(
  dateFilteredOrders: StorePickupOrder[],
  dateRange: DateRange | null | undefined
): StorePickupMetrics {
  let readyCount = 0
  let collectedCount = 0
  let totalValue = 0
  let collectedValue = 0
  let pendingValue = 0

  for (const order of dateFilteredOrders) {
    const amount = Number(order.total_amount) || 0
    totalValue += amount
    if (order.order_status === 'collected') {
      collectedCount += 1
      collectedValue += amount
    } else {
      readyCount += 1
      pendingValue += amount
    }
  }

  const totalPickups = dateFilteredOrders.length
  const collectionRate = totalPickups > 0 ? Math.round((collectedCount / totalPickups) * 100) : 0
  const periodLabel = formatDateRangeLabel(dateRange)
  const isFiltered = periodLabel !== 'All Records'

  const collectedCardTitle =
    dateRange?.presetKey === 'today'
      ? 'Collected Today'
      : periodLabel === 'All Records'
        ? 'Total Collected'
        : `Collected (${periodLabel})`

  return {
    totalPickups,
    readyCount,
    collectedCount,
    totalValue,
    collectedValue,
    pendingValue,
    collectionRate,
    periodLabel,
    isFiltered,
    collectedCardTitle,
  }
}
