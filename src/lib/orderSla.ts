import { parseOpsTimestamp } from './orderCanonical.ts'

export type SlaQueueKind =
  | 'packaging'
  | 'dispatch_unassigned'
  | 'dispatch_transit'
  | 'store_pickup'
  | 'external_3p'

export type SlaSeverity = 'normal' | 'warning' | 'urgent'

export interface SlaThreshold {
  warningMinutes: number
  urgentMinutes: number
}

export const SLA_THRESHOLDS: Record<SlaQueueKind, SlaThreshold> = {
  packaging: { warningMinutes: 15, urgentMinutes: 30 },
  dispatch_unassigned: { warningMinutes: 20, urgentMinutes: 40 },
  dispatch_transit: { warningMinutes: 20, urgentMinutes: 40 },
  store_pickup: { warningMinutes: 30, urgentMinutes: 60 },
  external_3p: { warningMinutes: 30, urgentMinutes: 60 },
}

export interface OrderSlaStatus {
  elapsedMinutes: number
  severity: SlaSeverity
  label: string
  isOverdue: boolean
}

export interface ScheduleCountdown {
  diffMinutes: number
  severity: SlaSeverity
  label: string
  isOverdue: boolean
}

/**
 * Parses an ISO or Postgres operational timestamp into epoch milliseconds, returning null if invalid.
 */
export function parseSlaTimestamp(ts: string | null | undefined): number | null {
  if (!ts) return null
  const ms = parseOpsTimestamp(ts)
  return Number.isFinite(ms) ? ms : null
}

/**
 * Formats an integer duration in minutes into a compact operational label (e.g. "<1m", "14m", "1h 12m", "2d 3h").
 */
export function formatElapsedDuration(totalMinutes: number): string {
  const safe = Math.max(0, Math.floor(totalMinutes))
  if (safe < 1) return '<1m'
  if (safe < 60) return `${safe}m`
  const hours = Math.floor(safe / 60)
  const mins = safe % 60
  if (hours < 24) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`
  }
  const days = Math.floor(hours / 24)
  const remHours = hours % 24
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`
}

/**
 * Computes live SLA aging status for a fulfillment queue item using Smokey Hut defaults.
 */
export function computeOrderSla(
  timestamp: string | null | undefined,
  queue: SlaQueueKind,
  nowMs: number = Date.now()
): OrderSlaStatus | null {
  const ms = parseSlaTimestamp(timestamp)
  if (ms === null) return null

  const elapsedMinutes = Math.max(0, Math.floor((nowMs - ms) / 60_000))
  const threshold = SLA_THRESHOLDS[queue]

  let severity: SlaSeverity = 'normal'
  if (elapsedMinutes >= threshold.urgentMinutes) {
    severity = 'urgent'
  } else if (elapsedMinutes >= threshold.warningMinutes) {
    severity = 'warning'
  }

  return {
    elapsedMinutes,
    severity,
    label: formatElapsedDuration(elapsedMinutes),
    isOverdue: severity === 'urgent',
  }
}

/**
 * Computes a countdown / overdue indicator for scheduled pre-orders.
 */
export function computeScheduleCountdown(
  scheduledAt: string | null | undefined,
  nowMs: number = Date.now()
): ScheduleCountdown | null {
  const targetMs = parseSlaTimestamp(scheduledAt)
  if (targetMs === null) return null

  const diffMinutes = Math.round((targetMs - nowMs) / 60_000)

  if (diffMinutes < 0) {
    const overdueMins = Math.abs(diffMinutes)
    return {
      diffMinutes,
      severity: 'urgent',
      label: `Overdue ${formatElapsedDuration(overdueMins)}`,
      isOverdue: true,
    }
  }

  if (diffMinutes <= 120) {
    return {
      diffMinutes,
      severity: 'warning',
      label: diffMinutes === 0 ? 'Due now' : `Due in ${formatElapsedDuration(diffMinutes)}`,
      isOverdue: false,
    }
  }

  return {
    diffMinutes,
    severity: 'normal',
    label: `In ${formatElapsedDuration(diffMinutes)}`,
    isOverdue: false,
  }
}
