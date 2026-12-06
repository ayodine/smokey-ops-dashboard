import type { LogisticsDelivery, ThirdPartyWeeklySummary } from './smokeyData.ts'
import {
  formatDateRangeLabel,
  formatLocalDateToYMD,
  matchesDateRange,
  parseLocalYMD,
  toBusinessDateYMD,
  type DateRange,
} from './dateFilterUtils.ts'

export interface ThirdPartyMetrics {
  totalDeliveriesCount: number
  totalOrderFees: number
  totalBookedFees: number
  netVariance: number
  pendingAuditCount: number
  approvedCount: number
  flaggedCount: number
  periodLabel: string
  isFiltered: boolean
}

/**
 * Normalizes bare UTC-like database/cache timestamps (`YYYY-MM-DD HH:mm:ss`)
 * into explicit UTC ISO strings (`YYYY-MM-DDTHH:mm:ssZ`) so local business-day
 * matching (Africa/Lagos GMT+1) and rolling time windows stay exact.
 */
export function normalizeThirdPartyTimestamp(raw?: string | null): string {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  const bareMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/)
  if (bareMatch) {
    return `${bareMatch[1]}T${bareMatch[2]}Z`
  }
  return trimmed
}

/**
 * Canonical audit date/timestamp for a Third-Party courier delivery,
 * aligned with DataTable date filtering precedence.
 */
export function getThirdPartyAuditDate(
  delivery: Pick<LogisticsDelivery, 'delivered_at' | 'pickup_at' | 'dispatch_date'>
): string {
  return normalizeThirdPartyTimestamp(
    delivery.delivered_at || delivery.pickup_at || delivery.dispatch_date || ''
  )
}

/**
 * Filters third-party deliveries against the active DateRange.
 */
export function filterThirdPartyDeliveriesByDateRange(
  deliveries: LogisticsDelivery[],
  dateRange: DateRange | null | undefined,
  now: Date = new Date()
): LogisticsDelivery[] {
  if (!dateRange || (dateRange.presetKey === 'all' && !dateRange.start && !dateRange.end)) {
    return deliveries
  }
  return deliveries.filter((d) => matchesDateRange(getThirdPartyAuditDate(d), dateRange, now))
}

/**
 * Computes date-reactive Third Party Delivery & Invoice Audit KPIs and status badge counts.
 */
export function computeThirdPartyMetrics(
  dateFilteredDeliveries: LogisticsDelivery[],
  dateRange: DateRange | null | undefined
): ThirdPartyMetrics {
  let totalOrderFees = 0
  let totalBookedFees = 0
  let pendingAuditCount = 0
  let approvedCount = 0
  let flaggedCount = 0

  for (const d of dateFilteredDeliveries) {
    totalOrderFees += Number(d.delivery_fee) || 0
    totalBookedFees += Number(d.booked_fee) || 0
    if (d.fee_verify_status === 'approved') {
      approvedCount += 1
    } else if (d.fee_verify_status === 'flagged') {
      flaggedCount += 1
    } else {
      pendingAuditCount += 1
    }
  }

  const periodLabel = formatDateRangeLabel(dateRange)

  return {
    totalDeliveriesCount: dateFilteredDeliveries.length,
    totalOrderFees,
    totalBookedFees,
    netVariance: totalOrderFees - totalBookedFees,
    pendingAuditCount,
    approvedCount,
    flaggedCount,
    periodLabel,
    isFiltered: periodLabel !== 'All Records',
  }
}

/**
 * Groups date-filtered third-party deliveries by local Monday–Sunday calendar week
 * without UTC midnight day-shift drift.
 */
export function buildThirdPartyWeeklySummaries(
  dateFilteredDeliveries: LogisticsDelivery[],
  fallbackDate: Date = new Date()
): ThirdPartyWeeklySummary[] {
  if (dateFilteredDeliveries.length === 0) return []

  const weekMap = new Map<string, LogisticsDelivery[]>()
  const fallbackYMD = formatLocalDateToYMD(fallbackDate)

  for (const d of dateFilteredDeliveries) {
    const bizYMD = toBusinessDateYMD(getThirdPartyAuditDate(d)) || fallbackYMD
    const localDt = parseLocalYMD(bizYMD) || fallbackDate
    const day = localDt.getDay() // 0 = Sun, 1 = Mon ...
    const diffToMon = (day === 0 ? -6 : 1) - day

    const mon = new Date(localDt.getFullYear(), localDt.getMonth(), localDt.getDate() + diffToMon)
    const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6)
    const key = `${formatLocalDateToYMD(mon)}_${formatLocalDateToYMD(sun)}`

    const bucket = weekMap.get(key)
    if (bucket) {
      bucket.push(d)
    } else {
      weekMap.set(key, [d])
    }
  }

  const summaries: ThirdPartyWeeklySummary[] = []
  for (const [key, dels] of weekMap.entries()) {
    const [start, end] = key.split('_')
    const orderFees = dels.reduce((acc, d) => acc + (Number(d.delivery_fee) || 0), 0)
    const bookedFees = dels.reduce((acc, d) => acc + (Number(d.booked_fee) || 0), 0)
    const lossCount = dels.filter((d) => (Number(d.delivery_fee) || 0) < (Number(d.booked_fee) || 0)).length
    const gainCount = dels.filter((d) => (Number(d.delivery_fee) || 0) > (Number(d.booked_fee) || 0)).length
    const evenCount = dels.length - lossCount - gainCount

    const startDt = parseLocalYMD(start)
    const endDt = parseLocalYMD(end)
    const startFormatted = startDt
      ? startDt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
      : start
    const endFormatted = endDt
      ? endDt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
      : end

    summaries.push({
      week_start: start,
      week_end: end,
      label: `${startFormatted} – ${endFormatted}`,
      delivery_count: dels.length,
      order_fees: orderFees,
      booked_fees: bookedFees,
      net: orderFees - bookedFees,
      loss_count: lossCount,
      gain_count: gainCount,
      even_count: evenCount,
    })
  }

  return summaries.sort((a, b) => b.week_start.localeCompare(a.week_start))
}
