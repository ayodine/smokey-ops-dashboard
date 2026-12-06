import {
  getCanonicalOrderRef,
  getEffectiveRiderDeliveryFee,
  isFreeDeliveryPromoOrder,
} from './orderCanonical.ts'
import { matchesDateRange, toBusinessDateYMD, type DateRange } from './dateFilterUtils.ts'

export type NormalizedTripStatus = 'delivered' | 'in_transit' | 'failed' | 'cancelled'

export type TripStatusFilter =
  | 'all'
  | 'delivered'
  | 'in_transit'
  | 'failed_cancelled'
  | 'failed'
  | 'cancelled'

export type TripSortKey =
  | 'effective_date'
  | 'order_ref'
  | 'rider_name'
  | 'customer_name'
  | 'location'
  | 'order_total'
  | 'delivery_fee'
  | 'transit_minutes'
  | 'normalized_status'

export interface KnownDeliveryArea {
  name: string
  aliases?: string[] | null
  zone_name?: string | null
}

export interface RiderIdentityRef {
  rider_user_id: number
  rider_name: string
}

export interface TripOrderItem {
  name: string
  qty: number
  price: number
}

export interface RiderAuditTrip {
  order_ref: string
  order_id?: number | string
  rider_user_id?: number
  rider_name: string
  customer_name: string
  customer_phone: string
  address: string
  delivery_zone: string | null
  location: string
  raw_status: string
  delivery_status: string | null
  normalized_status: NormalizedTripStatus
  delivery_fee: number
  customer_delivery_fee: number
  base_delivery_fee: number | null
  is_free_delivery_promo: boolean
  order_total: number
  payment_method: string
  created_at: string | null
  packaged_at: string | null
  dispatch_date: string | null
  pickup_at: string | null
  delivered_at: string | null
  effective_date: string
  transit_minutes: number | null
  is_late: boolean
  items_summary: string
  items: TripOrderItem[]
  notes: string
  decline_reason: string
  source: 'database' | 'ledger' | 'live'
}

export interface LocationRankEntry {
  name: string
  count: number
  deliveredCount: number
  failedCancelledCount: number
  inTransitCount: number
  sharePct: number
  earnings: number
}

export interface RiderAuditSummaryEntry {
  rider_user_id?: number
  rider_name: string
  totalTrips: number
  deliveredCount: number
  inTransitCount: number
  failedCancelledCount: number
  uniqueLocations: number
  earnings: number
  onTimeRatePct: number
}

export interface RiderAuditTrendSeries {
  bucketLabels: string[]
  deliveredSeries: number[]
  failedCancelledSeries: number[]
  earningsSeries: number[]
  transitSeries: number[]
  orderValueSeries: number[]
}

export interface RiderAuditMetrics {
  totalTrips: number
  deliveredCount: number
  inTransitCount: number
  failedCount: number
  cancelledCount: number
  failedOrCancelledCount: number
  successRatePct: number
  failureRatePct: number
  uniqueLocationsCount: number
  avgTripsPerLocation: number
  topLocation: LocationRankEntry | null
  topLocations: LocationRankEntry[]
  totalTripEarnings: number
  avgTripFee: number
  onTimeRatePct: number
  onTimeCount: number
  lateDeliveriesCount: number
  avgTransitMinutes: number
  measuredTransitCount: number
  activeWorkingDays: number
  avgTripsPerActiveDay: number
  totalOrderValueDelivered: number
  avgOrderValue: number
  riderSummaries: RiderAuditSummaryEntry[]
  trendSeries: RiderAuditTrendSeries
  leadTrip: RiderAuditTrip | null
}

const KNOWN_3PL_NAMES = new Set([
  'uber connect',
  'indrive courier',
  'gokada',
  'bolt',
  'gig logistics',
])

const BUILTIN_LAGOS_AREAS: string[] = [
  'Lekki Phase 1',
  'Lekki Phase 2',
  'Victoria Island',
  'Banana Island',
  'Lagos Island',
  'Amuwo Odofin',
  'Ebute Metta',
  'Eko Atlantic',
  'Ikota',
  'Chevron',
  'Sangotedo',
  'Abraham Adesanya',
  'Victoria Garden City',
  'VGC',
  'Oniru',
  'Ikoyi',
  'Parkview',
  'Osborne',
  'Ajah',
  'Badore',
  'Ogombo',
  'Sabo Yaba',
  'Yaba',
  'Akoka',
  'Unilag',
  'Jibowu',
  'Fadeyi',
  'Palmgrove',
  'Onipanu',
  'Somolu',
  'Shomolu',
  'Bariga',
  'Gbagada',
  'Anthony',
  'Maryland',
  'Ilupeju',
  'Mushin',
  'Oshodi',
  'Isolo',
  'Surulere',
  'Costain',
  'Oyingbo',
  'Apapa',
  'Festac',
  'Satellite Town',
  'Ikotun',
  'Igando',
  'Egbeda',
  'Alimosho',
  'Abule Egba',
  'Ikeja GRA',
  'Ikeja',
  'Alausa',
  'Oregun',
  'Omole',
  'Ogba',
  'Agege',
  'Ojodu',
  'Berger',
  'Magodo',
  'Shangisha',
  'Ogudu',
  'Ojota',
  'Ketu',
  'Mile 12',
  'Ikorodu',
  'Badagry',
  'Lekki',
]

export function isThirdPartyRiderRecord(record: any): boolean {
  if (!record || typeof record !== 'object') return false
  const rType = String(record.rider_type || '').trim().toLowerCase()
  if (rType === 'third_party' || rType === 'external_third_party') return true
  const rawName = String(record.assigned_rider || record.rider_name || '')
    .trim()
    .toLowerCase()
  if (!rawName) return false
  if (rawName.startsWith('external third party') || rawName.startsWith('external rider:')) return true
  return KNOWN_3PL_NAMES.has(rawName)
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function normalizeLabelWhitespace(val: string): string {
  return val.replace(/\s+/g, ' ').trim()
}

function toCleanTitleCase(val: string): string {
  const cleaned = normalizeLabelWhitespace(val)
  if (!cleaned) return ''
  // Preserve already mixed-case / uppercase tokens like VGC or GRA
  if (/^[A-Z]{2,4}$/.test(cleaned)) return cleaned
  return cleaned
    .split(' ')
    .map(word => {
      if (/^(gra|vgc|vi|ui)$/i.test(word)) return word.toUpperCase()
      return word.charAt(0).toUpperCase() + word.slice(1)
    })
    .join(' ')
}

export function resolveTripLocation(
  deliveryZone?: string | null,
  address?: string | null,
  knownAreas: KnownDeliveryArea[] = []
): string {
  const rawZone = normalizeLabelWhitespace(String(deliveryZone || ''))
  const lowerZone = rawZone.toLowerCase()
  if (
    rawZone &&
    lowerZone !== 'unspecified' &&
    lowerZone !== 'unknown' &&
    lowerZone !== 'n/a' &&
    !lowerZone.includes('pickup')
  ) {
    // Check if an authoritative area name matches rawZone for consistent casing
    const exactKnown = knownAreas.find(a => a.name.toLowerCase() === lowerZone)
    return exactKnown ? exactKnown.name : toCleanTitleCase(rawZone)
  }

  const rawAddress = normalizeLabelWhitespace(String(address || ''))
  if (!rawAddress) return 'Unspecified'
  const lowerAddr = rawAddress.toLowerCase()

  // 1. Match known DB delivery areas and aliases (longest pattern first)
  const areaCandidates: Array<{ pattern: string; canonical: string }> = []
  knownAreas.forEach(a => {
    if (a.name) areaCandidates.push({ pattern: a.name.trim(), canonical: a.name.trim() })
    if (Array.isArray(a.aliases)) {
      a.aliases.forEach(alias => {
        if (alias && alias.trim()) {
          areaCandidates.push({ pattern: alias.trim(), canonical: a.name.trim() })
        }
      })
    }
  })
  areaCandidates.sort((a, b) => b.pattern.length - a.pattern.length)

  for (const cand of areaCandidates) {
    const re = new RegExp(`\\b${escapeRegex(cand.pattern.toLowerCase())}\\b`, 'i')
    if (re.test(lowerAddr)) {
      return cand.canonical
    }
  }

  // 2. Match built-in Lagos neighborhood dictionary
  for (const area of BUILTIN_LAGOS_AREAS) {
    const re = new RegExp(`\\b${escapeRegex(area.toLowerCase())}\\b`, 'i')
    if (re.test(lowerAddr)) {
      return area === 'VGC' ? 'VGC' : area
    }
  }

  // 3. Fallback: pick most descriptive address segment excluding generic country/state/street noise
  const segments = rawAddress
    .split(',')
    .map(s => normalizeLabelWhitespace(s))
    .filter(s => {
      if (!s) return false
      const l = s.toLowerCase()
      if (l === 'lagos' || l === 'lagos state' || l === 'nigeria') return false
      if (/^\d+$/.test(l)) return false
      return true
    })

  if (segments.length > 0) {
    const candidate = segments[segments.length - 1]
    // Trim trailing "Lagos" or "State" if embedded
    const stripped = candidate.replace(/\b(lagos\s*state|lagos|nigeria)\b/gi, '').trim()
    if (stripped.length >= 2) {
      return toCleanTitleCase(stripped)
    }
    return toCleanTitleCase(candidate)
  }

  return 'Unspecified'
}

export function normalizeTripStatus(
  rawStatus?: string | null,
  deliveryStatus?: string | null,
  declineReason?: string | null
): NormalizedTripStatus {
  const s1 = String(rawStatus || '').trim().toLowerCase()
  const s2 = String(deliveryStatus || '').trim().toLowerCase()
  const combined = `${s1} ${s2}`.trim()

  if (
    s1 === 'cancelled' ||
    s1 === 'canceled' ||
    s1 === 'refunded' ||
    s2 === 'cancelled' ||
    s2 === 'canceled' ||
    s2 === 'refunded'
  ) {
    return 'cancelled'
  }

  if (
    s1 === 'failed' ||
    s1 === 'delivery_failed' ||
    s1 === 'returned' ||
    s1 === 'returned_to_hub' ||
    s1 === 'undelivered' ||
    s2 === 'failed' ||
    s2 === 'delivery_failed' ||
    s2 === 'returned' ||
    s2 === 'returned_to_hub' ||
    s2 === 'undelivered'
  ) {
    return 'failed'
  }

  if (
    s1 === 'delivered' ||
    s1 === 'completed' ||
    s2 === 'delivered' ||
    s2 === 'completed'
  ) {
    return 'delivered'
  }

  if (declineReason && String(declineReason).trim().length > 0 && !combined.includes('delivered')) {
    return 'failed'
  }

  return 'in_transit'
}

function parseItemsList(rawOrder: any): { items: TripOrderItem[]; summary: string } {
  const rawItems = Array.isArray(rawOrder?.order_items)
    ? rawOrder.order_items
    : Array.isArray(rawOrder?.items)
      ? rawOrder.items
      : []

  const items: TripOrderItem[] = rawItems.map((it: any) => ({
    name: String(it?.name || it?.product_name || 'Item').trim(),
    qty: Number(it?.qty ?? it?.quantity ?? 1) || 1,
    price: Number(it?.price ?? it?.unit_price ?? 0) || 0,
  }))

  const summary =
    String(rawOrder?.items_summary || '').trim() ||
    (items.length > 0 ? items.map(i => `${i.qty}x ${i.name}`).join(', ') : '')

  return { items, summary }
}

function computeTransitMinutes(
  startTs?: string | null,
  endTs?: string | null,
  status?: NormalizedTripStatus
): number | null {
  if (status !== 'delivered' || !startTs || !endTs) return null
  const startMs = new Date(startTs).getTime()
  const endMs = new Date(endTs).getTime()
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return null
  const mins = Math.round((endMs - startMs) / (1000 * 60))
  // Guard against corrupt legacy timestamps exceeding 12h for a single local bike run
  if (mins > 720) return null
  return mins
}

function resolveMatchedRider(
  riderIdRaw: unknown,
  riderNameRaw: unknown,
  riderById: Map<number, RiderIdentityRef>,
  riderByName: Map<string, RiderIdentityRef>
): { rider_user_id?: number; rider_name: string } {
  const numId = riderIdRaw !== undefined && riderIdRaw !== null && riderIdRaw !== '' ? Number(riderIdRaw) : NaN
  if (Number.isFinite(numId) && numId > 0) {
    const byId = riderById.get(numId)
    if (byId) {
      return { rider_user_id: byId.rider_user_id, rider_name: byId.rider_name }
    }
  }
  const cleanName = normalizeLabelWhitespace(String(riderNameRaw || ''))
  if (cleanName) {
    const byName = riderByName.get(cleanName.toLowerCase())
    if (byName) {
      return { rider_user_id: byName.rider_user_id, rider_name: byName.rider_name }
    }
    return {
      rider_user_id: Number.isFinite(numId) && numId > 0 ? numId : undefined,
      rider_name: cleanName,
    }
  }
  return {
    rider_user_id: Number.isFinite(numId) && numId > 0 ? numId : undefined,
    rider_name: 'Unassigned',
  }
}

export function mergeRiderAuditTrips(params: {
  dbOrders?: any[]
  ledgerTrips?: Record<string, any> | any[]
  liveDeliveries?: any[]
  riders?: RiderIdentityRef[]
  knownAreas?: KnownDeliveryArea[]
}): RiderAuditTrip[] {
  const {
    dbOrders = [],
    ledgerTrips = {},
    liveDeliveries = [],
    riders = [],
    knownAreas = [],
  } = params

  const riderById = new Map<number, RiderIdentityRef>()
  const riderByName = new Map<string, RiderIdentityRef>()
  riders.forEach(r => {
    if (r.rider_user_id) riderById.set(Number(r.rider_user_id), r)
    if (r.rider_name) riderByName.set(r.rider_name.toLowerCase().trim(), r)
  })

  const merged = new Map<string, RiderAuditTrip>()

  const upsertTrip = (
    raw: any,
    source: 'ledger' | 'database' | 'live'
  ) => {
    if (!raw || typeof raw !== 'object') return
    if (isThirdPartyRiderRecord(raw)) return

    const ref = getCanonicalOrderRef(raw.order_ref ?? raw.order_id ?? raw.id)
    if (!ref) return

    const riderRef = resolveMatchedRider(
      raw.rider_user_id ?? raw.assigned_rider_id ?? raw.rider_id,
      raw.assigned_rider ?? raw.rider_name,
      riderById,
      riderByName
    )
    if (!riderRef.rider_user_id && (!riderRef.rider_name || riderRef.rider_name === 'Unassigned')) {
      return
    }

    const existing = merged.get(ref)
    const createdAt = raw.created_at || existing?.created_at || null
    const packagedAt = raw.packaged_at || existing?.packaged_at || null
    const dispatchDate = raw.dispatch_date || existing?.dispatch_date || null
    const pickupAt = raw.pickup_at || existing?.pickup_at || null
    const deliveredAt = raw.delivered_at || existing?.delivered_at || null

    const rawStatus = String(raw.status ?? existing?.raw_status ?? 'pending')
    const delivStatus = raw.delivery_status ?? existing?.delivery_status ?? null
    const declineReason = String(raw.decline_reason ?? existing?.decline_reason ?? '').trim()
    const notes = String(raw.notes ?? existing?.notes ?? '').trim()

    // Authoritative terminal status protection: if existing is already cancelled/failed from DB, preserve it unless live explicitly marks delivered
    let normalizedStatus = normalizeTripStatus(rawStatus, delivStatus, declineReason)
    if (
      source === 'live' &&
      existing &&
      (existing.normalized_status === 'cancelled' || existing.normalized_status === 'failed') &&
      normalizedStatus === 'in_transit'
    ) {
      normalizedStatus = existing.normalized_status
    }

    const deliveryZone = raw.delivery_zone ?? existing?.delivery_zone ?? null
    const address = normalizeLabelWhitespace(String(raw.delivery_address ?? raw.address ?? existing?.address ?? ''))
    const location = resolveTripLocation(deliveryZone, address, knownAreas)

    const { items: parsedItems, summary: parsedSummary } = parseItemsList(raw)
    const items = parsedItems.length > 0 ? parsedItems : existing?.items || []
    const itemsSummary = parsedSummary || existing?.items_summary || ''

    const baseFeeRaw = raw.base_delivery_fee ?? existing?.base_delivery_fee ?? null
    const baseDeliveryFee = baseFeeRaw !== null && baseFeeRaw !== undefined ? Number(baseFeeRaw) : null
    const rawCustomerFee = raw.customer_delivery_fee ?? raw.delivery_fee ?? existing?.customer_delivery_fee ?? 0
    const customerDeliveryFee = Number(rawCustomerFee) || 0
    const computedRiderFee = getEffectiveRiderDeliveryFee(
      {
        delivery_fee: raw.delivery_fee ?? existing?.delivery_fee ?? 0,
        base_delivery_fee: baseDeliveryFee,
        customer_delivery_fee: customerDeliveryFee,
        delivery_zone: deliveryZone,
        delivery_address: address,
        delivery_status: delivStatus,
        notes,
      },
      Number(existing?.delivery_fee) || 0
    )

    const effectiveDate = String(
      deliveredAt || pickupAt || dispatchDate || createdAt || existing?.effective_date || ''
    )

    const transitStart = pickupAt || dispatchDate || createdAt
    const transitMinutes = computeTransitMinutes(transitStart, deliveredAt, normalizedStatus)
    const isLate = Boolean(
      normalizedStatus === 'delivered' &&
        ((notes && /delayed|late/i.test(notes)) || (transitMinutes !== null && transitMinutes > 45))
    )

    merged.set(ref, {
      order_ref: ref,
      order_id: raw.order_id ?? raw.id ?? existing?.order_id,
      rider_user_id: riderRef.rider_user_id ?? existing?.rider_user_id,
      rider_name: riderRef.rider_name !== 'Unassigned' ? riderRef.rider_name : existing?.rider_name || 'Unassigned',
      customer_name: normalizeLabelWhitespace(String(raw.customer_name ?? existing?.customer_name ?? 'Customer')) || 'Customer',
      customer_phone: String(raw.customer_phone ?? raw.phone ?? existing?.customer_phone ?? '').trim(),
      address: address || 'Address unavailable',
      delivery_zone: deliveryZone,
      location: location !== 'Unspecified' ? location : existing?.location || 'Unspecified',
      raw_status: rawStatus,
      delivery_status: delivStatus,
      normalized_status: normalizedStatus,
      delivery_fee: computedRiderFee,
      customer_delivery_fee: customerDeliveryFee,
      base_delivery_fee: baseDeliveryFee,
      is_free_delivery_promo: Boolean(
        raw.is_free_delivery_promo ||
          existing?.is_free_delivery_promo ||
          isFreeDeliveryPromoOrder({
            customer_delivery_fee: customerDeliveryFee,
            delivery_fee: customerDeliveryFee,
            base_delivery_fee: baseDeliveryFee,
            delivery_zone: deliveryZone,
            delivery_address: address,
          })
      ),
      order_total: Number(raw.total ?? raw.total_amount ?? raw.order_total ?? existing?.order_total ?? 0) || 0,
      payment_method: String(raw.payment_method ?? raw.payment_channel ?? existing?.payment_method ?? 'Paystack'),
      created_at: createdAt,
      packaged_at: packagedAt,
      dispatch_date: dispatchDate,
      pickup_at: pickupAt,
      delivered_at: deliveredAt,
      effective_date: effectiveDate,
      transit_minutes: transitMinutes,
      is_late: isLate,
      items_summary: itemsSummary,
      items,
      notes,
      decline_reason: declineReason,
      source: source === 'database' ? 'database' : existing?.source === 'database' ? 'database' : source,
    })
  }

  // 1. Ledger baseline
  const ledgerList = Array.isArray(ledgerTrips) ? ledgerTrips : Object.values(ledgerTrips || {})
  ledgerList.forEach(item => upsertTrip(item, 'ledger'))

  // 2. Authoritative database orders (includes cancelled / failed / delivered / items / zones)
  dbOrders.forEach(order => upsertTrip(order, 'database'))

  // 3. Live in-memory logisticsDeliveries overlay
  liveDeliveries.forEach(delivery => upsertTrip(delivery, 'live'))

  return Array.from(merged.values())
}

export function doesTripMatchRider(
  trip: RiderAuditTrip,
  isolatedRiderId?: number | string | null,
  isolatedRiderName?: string | null
): boolean {
  if (
    isolatedRiderId === undefined ||
    isolatedRiderId === null ||
    isolatedRiderId === '' ||
    String(isolatedRiderId).toLowerCase() === 'all'
  ) {
    return true
  }

  const targetId = Number(isolatedRiderId)
  if (Number.isFinite(targetId) && trip.rider_user_id !== undefined && Number(trip.rider_user_id) === targetId) {
    return true
  }

  const targetName = String(isolatedRiderName || '').trim().toLowerCase()
  if (targetName && trip.rider_name.trim().toLowerCase() === targetName) {
    return true
  }

  return false
}

export function sortRiderTrips(
  trips: RiderAuditTrip[],
  sortKey: TripSortKey | string = 'effective_date',
  sortDirection: 'asc' | 'desc' = 'desc'
): RiderAuditTrip[] {
  const dir = sortDirection === 'asc' ? 1 : -1
  return [...trips].sort((a, b) => {
    let valA: number | string = ''
    let valB: number | string = ''

    switch (sortKey) {
      case 'effective_date':
      case 'trip_date':
        valA = a.effective_date ? new Date(a.effective_date).getTime() || 0 : 0
        valB = b.effective_date ? new Date(b.effective_date).getTime() || 0 : 0
        break
      case 'order_total':
        valA = a.order_total
        valB = b.order_total
        break
      case 'delivery_fee':
        valA = a.delivery_fee
        valB = b.delivery_fee
        break
      case 'transit_minutes':
        valA = a.transit_minutes ?? (sortDirection === 'asc' ? Number.MAX_SAFE_INTEGER : -1)
        valB = b.transit_minutes ?? (sortDirection === 'asc' ? Number.MAX_SAFE_INTEGER : -1)
        break
      case 'order_ref':
        valA = a.order_ref
        valB = b.order_ref
        break
      case 'rider_name':
        valA = a.rider_name.toLowerCase()
        valB = b.rider_name.toLowerCase()
        break
      case 'customer_name':
        valA = a.customer_name.toLowerCase()
        valB = b.customer_name.toLowerCase()
        break
      case 'location':
        valA = a.location.toLowerCase()
        valB = b.location.toLowerCase()
        break
      case 'normalized_status':
      case 'status':
        valA = a.normalized_status
        valB = b.normalized_status
        break
      default:
        valA = a.effective_date ? new Date(a.effective_date).getTime() || 0 : 0
        valB = b.effective_date ? new Date(b.effective_date).getTime() || 0 : 0
        break
    }

    if (typeof valA === 'number' && typeof valB === 'number') {
      if (valA !== valB) return (valA - valB) * dir
    } else {
      const cmp = String(valA).localeCompare(String(valB))
      if (cmp !== 0) return cmp * dir
    }

    return a.order_ref.localeCompare(b.order_ref) * dir
  })
}

export function matchesTripSearch(trip: RiderAuditTrip, query: string): boolean {
  const normQuery = query.trim().toLowerCase()
  if (!normQuery) return true
  const haystack = [
    trip.order_ref,
    trip.rider_name,
    trip.customer_name,
    trip.customer_phone,
    trip.location,
    trip.address,
    trip.items_summary,
    trip.notes,
    trip.decline_reason,
  ]
    .join(' ')
    .toLowerCase()
  return haystack.includes(normQuery)
}

export function filterAndSortRiderTrips(
  trips: RiderAuditTrip[],
  filters: {
    isolatedRiderId?: number | string | null
    isolatedRiderName?: string | null
    dateRange?: DateRange | null
    statusFilter?: TripStatusFilter
    locationFilter?: string
    searchQuery?: string
    sortKey?: TripSortKey | string
    sortDirection?: 'asc' | 'desc'
  }
): RiderAuditTrip[] {
  const {
    isolatedRiderId = null,
    isolatedRiderName = null,
    dateRange = null,
    statusFilter = 'all',
    locationFilter = 'all',
    searchQuery = '',
    sortKey = 'effective_date',
    sortDirection = 'desc',
  } = filters

  const normLocFilter = locationFilter && locationFilter !== 'all' ? locationFilter.toLowerCase() : null

  const filtered = trips.filter(trip => {
    if (!doesTripMatchRider(trip, isolatedRiderId, isolatedRiderName)) return false

    if (dateRange && (dateRange.start || dateRange.end || (dateRange.presetKey && dateRange.presetKey !== 'all'))) {
      if (!matchesDateRange(trip.effective_date, dateRange)) return false
    }

    if (statusFilter && statusFilter !== 'all') {
      if (statusFilter === 'failed_cancelled') {
        if (trip.normalized_status !== 'failed' && trip.normalized_status !== 'cancelled') return false
      } else if (trip.normalized_status !== statusFilter) {
        return false
      }
    }

    if (normLocFilter && trip.location.toLowerCase() !== normLocFilter) {
      return false
    }

    if (!matchesTripSearch(trip, searchQuery)) {
      return false
    }

    return true
  })

  return sortRiderTrips(filtered, sortKey, sortDirection)
}

function buildTrendSeries(sortedTrips: RiderAuditTrip[], maxPoints = 12): RiderAuditTrendSeries {
  if (sortedTrips.length === 0) {
    return {
      bucketLabels: ['0', '1'],
      deliveredSeries: [0, 0],
      failedCancelledSeries: [0, 0],
      earningsSeries: [0, 0],
      transitSeries: [0, 0],
      orderValueSeries: [0, 0],
    }
  }

  // Group into balanced buckets in the active sort order so charts dynamically respond to sort changes as well as date filtering
  const bucketCount = Math.min(Math.max(2, sortedTrips.length), maxPoints)
  const chunkSize = sortedTrips.length / bucketCount

  const bucketLabels: string[] = []
  const deliveredSeries: number[] = []
  const failedCancelledSeries: number[] = []
  const earningsSeries: number[] = []
  const transitSeries: number[] = []
  const orderValueSeries: number[] = []

  for (let i = 0; i < bucketCount; i++) {
    const startIdx = Math.floor(i * chunkSize)
    const endIdx = i === bucketCount - 1 ? sortedTrips.length : Math.floor((i + 1) * chunkSize)
    const slice = sortedTrips.slice(startIdx, Math.max(startIdx + 1, endIdx))

    let deliv = 0
    let failCanc = 0
    let earn = 0
    let gmv = 0
    let transitSum = 0
    let transitCount = 0

    slice.forEach(t => {
      if (t.normalized_status === 'delivered') {
        deliv++
        earn += t.delivery_fee
        gmv += t.order_total
        if (t.transit_minutes !== null) {
          transitSum += t.transit_minutes
          transitCount++
        }
      } else if (t.normalized_status === 'failed' || t.normalized_status === 'cancelled') {
        failCanc++
      }
    })

    const firstRef = slice[0]?.order_ref || `#${i + 1}`
    bucketLabels.push(firstRef)
    deliveredSeries.push(deliv)
    failedCancelledSeries.push(failCanc)
    earningsSeries.push(earn)
    transitSeries.push(transitCount > 0 ? Math.round((transitSum / transitCount) * 10) / 10 : 0)
    orderValueSeries.push(gmv)
  }

  return {
    bucketLabels,
    deliveredSeries,
    failedCancelledSeries,
    earningsSeries,
    transitSeries,
    orderValueSeries,
  }
}

export function computeRiderAuditMetrics(sortedTrips: RiderAuditTrip[]): RiderAuditMetrics {
  const totalTrips = sortedTrips.length
  let deliveredCount = 0
  let inTransitCount = 0
  let failedCount = 0
  let cancelledCount = 0
  let totalTripEarnings = 0
  let totalOrderValueDelivered = 0
  let onTimeCount = 0
  let lateDeliveriesCount = 0
  let transitSum = 0
  let measuredTransitCount = 0

  const workingDays = new Set<string>()
  const locationMap = new Map<
    string,
    {
      name: string
      count: number
      deliveredCount: number
      failedCancelledCount: number
      inTransitCount: number
      earnings: number
    }
  >()

  const riderMap = new Map<
    string,
    {
      rider_user_id?: number
      rider_name: string
      totalTrips: number
      deliveredCount: number
      inTransitCount: number
      failedCancelledCount: number
      locations: Set<string>
      earnings: number
      onTimeCount: number
    }
  >()

  for (const trip of sortedTrips) {
    if (trip.normalized_status === 'delivered') {
      deliveredCount++
      totalTripEarnings += trip.delivery_fee
      totalOrderValueDelivered += trip.order_total
      if (trip.is_late) lateDeliveriesCount++
      else onTimeCount++
      if (trip.transit_minutes !== null) {
        transitSum += trip.transit_minutes
        measuredTransitCount++
      }
    } else if (trip.normalized_status === 'failed') {
      failedCount++
    } else if (trip.normalized_status === 'cancelled') {
      cancelledCount++
    } else {
      inTransitCount++
    }

    const dayKey = toBusinessDateYMD(trip.effective_date)
    if (dayKey) workingDays.add(dayKey)

    const locName = trip.location || 'Unspecified'
    const existingLoc = locationMap.get(locName) || {
      name: locName,
      count: 0,
      deliveredCount: 0,
      failedCancelledCount: 0,
      inTransitCount: 0,
      earnings: 0,
    }
    existingLoc.count++
    if (trip.normalized_status === 'delivered') {
      existingLoc.deliveredCount++
      existingLoc.earnings += trip.delivery_fee
    } else if (trip.normalized_status === 'failed' || trip.normalized_status === 'cancelled') {
      existingLoc.failedCancelledCount++
    } else {
      existingLoc.inTransitCount++
    }
    locationMap.set(locName, existingLoc)

    const riderKey = trip.rider_user_id ? `id:${trip.rider_user_id}` : `name:${trip.rider_name.toLowerCase()}`
    const existingRider = riderMap.get(riderKey) || {
      rider_user_id: trip.rider_user_id,
      rider_name: trip.rider_name,
      totalTrips: 0,
      deliveredCount: 0,
      inTransitCount: 0,
      failedCancelledCount: 0,
      locations: new Set<string>(),
      earnings: 0,
      onTimeCount: 0,
    }
    existingRider.totalTrips++
    if (locName && locName !== 'Unspecified') existingRider.locations.add(locName)
    if (trip.normalized_status === 'delivered') {
      existingRider.deliveredCount++
      existingRider.earnings += trip.delivery_fee
      if (!trip.is_late) existingRider.onTimeCount++
    } else if (trip.normalized_status === 'failed' || trip.normalized_status === 'cancelled') {
      existingRider.failedCancelledCount++
    } else {
      existingRider.inTransitCount++
    }
    riderMap.set(riderKey, existingRider)
  }

  const failedOrCancelledCount = failedCount + cancelledCount
  const resolvedDenominator = deliveredCount + failedOrCancelledCount
  const successRatePct =
    resolvedDenominator > 0 ? Math.round((deliveredCount / resolvedDenominator) * 1000) / 10 : 0
  const failureRatePct =
    resolvedDenominator > 0 ? Math.round((failedOrCancelledCount / resolvedDenominator) * 1000) / 10 : 0

  const topLocations: LocationRankEntry[] = Array.from(locationMap.values())
    .sort((a, b) => b.count - a.count || b.deliveredCount - a.deliveredCount || a.name.localeCompare(b.name))
    .map(loc => ({
      ...loc,
      sharePct: totalTrips > 0 ? Math.round((loc.count / totalTrips) * 1000) / 10 : 0,
    }))

  const uniqueLocationsCount = topLocations.filter(l => l.name !== 'Unspecified').length || topLocations.length
  const avgTripsPerLocation =
    uniqueLocationsCount > 0 ? Math.round((totalTrips / uniqueLocationsCount) * 10) / 10 : 0

  const topLocation = topLocations[0] || null

  const avgTripFee = deliveredCount > 0 ? Math.round(totalTripEarnings / deliveredCount) : 0
  const onTimeRatePct = deliveredCount > 0 ? Math.round((onTimeCount / deliveredCount) * 1000) / 10 : 100
  const avgTransitMinutes =
    measuredTransitCount > 0 ? Math.round((transitSum / measuredTransitCount) * 10) / 10 : 0
  const activeWorkingDays = workingDays.size
  const avgTripsPerActiveDay =
    activeWorkingDays > 0 ? Math.round((totalTrips / activeWorkingDays) * 10) / 10 : 0
  const avgOrderValue = deliveredCount > 0 ? Math.round(totalOrderValueDelivered / deliveredCount) : 0

  const riderSummaries: RiderAuditSummaryEntry[] = Array.from(riderMap.values())
    .map(r => ({
      rider_user_id: r.rider_user_id,
      rider_name: r.rider_name,
      totalTrips: r.totalTrips,
      deliveredCount: r.deliveredCount,
      inTransitCount: r.inTransitCount,
      failedCancelledCount: r.failedCancelledCount,
      uniqueLocations: r.locations.size,
      earnings: r.earnings,
      onTimeRatePct: r.deliveredCount > 0 ? Math.round((r.onTimeCount / r.deliveredCount) * 1000) / 10 : 100,
    }))
    .sort((a, b) => b.deliveredCount - a.deliveredCount || b.totalTrips - a.totalTrips)

  return {
    totalTrips,
    deliveredCount,
    inTransitCount,
    failedCount,
    cancelledCount,
    failedOrCancelledCount,
    successRatePct,
    failureRatePct,
    uniqueLocationsCount,
    avgTripsPerLocation,
    topLocation,
    topLocations,
    totalTripEarnings,
    avgTripFee,
    onTimeRatePct,
    onTimeCount,
    lateDeliveriesCount,
    avgTransitMinutes,
    measuredTransitCount,
    activeWorkingDays,
    avgTripsPerActiveDay,
    totalOrderValueDelivered,
    avgOrderValue,
    riderSummaries,
    trendSeries: buildTrendSeries(sortedTrips),
    leadTrip: sortedTrips[0] || null,
  }
}
