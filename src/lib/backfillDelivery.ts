import { isStorePickupOrder } from './orderCanonical.ts'

export const SUPER_ADMIN_BACKFILL_EMAIL = 'fivedigita@gmail.com'

export type BackfillDispatchMode = 'internal' | 'third_party' | 'external_third_party'

export interface BackfillActorAccount {
  email?: string | null
  role?: string | null
}

export interface BackfillOrderCandidate {
  status?: string | null
  fulfillment_status?: string | null
  payment_status?: string | null
  delivery_status?: string | null
  delivery_zone?: string | null
  delivery_address?: string | null
  address?: string | null
  assigned_rider?: string | null
  rider_name?: string | null
  rider_type?: string | null
}

export function getTodayLagosDate(now: Date = new Date()): string {
  try {
    return now.toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' })
  } catch {
    return now.toISOString().split('T')[0]
  }
}

export function toLagosDateYMD(raw?: string | Date | null): string {
  if (!raw) return ''
  if (raw instanceof Date) {
    return isNaN(raw.getTime()) ? '' : getTodayLagosDate(raw)
  }
  const trimmed = String(raw).trim()
  if (!trimmed) return ''
  const bareMatch = /^(\d{4}-\d{2}-\d{2})$/.exec(trimmed)
  if (bareMatch) {
    const [y, m, d] = bareMatch[1].split('-').map(Number)
    const check = new Date(Date.UTC(y, m - 1, d))
    if (
      check.getUTCFullYear() === y &&
      check.getUTCMonth() + 1 === m &&
      check.getUTCDate() === d
    ) {
      return bareMatch[1]
    }
    return ''
  }
  const parsed = new Date(trimmed)
  if (!isNaN(parsed.getTime())) {
    return getTodayLagosDate(parsed)
  }
  const prefixMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed)
  return prefixMatch ? prefixMatch[1] : ''
}

export function resolveHistoricalOrderDateYMD(
  order?: {
    delivered_at?: string | null
    pickup_at?: string | null
    external_rider_paid_at?: string | null
    external_rider_collected_at?: string | null
    external_rider_transferred_at?: string | null
    scheduled_delivery_date?: string | null
    dispatch_date?: string | null
    created_at?: string | null
  } | null,
  todayDate: string = getTodayLagosDate()
): string {
  if (!order) return todayDate
  const candidates = [
    order.delivered_at,
    order.pickup_at,
    order.external_rider_paid_at,
    order.external_rider_collected_at,
    order.external_rider_transferred_at,
    order.scheduled_delivery_date,
    order.dispatch_date,
    order.created_at,
  ]
  for (const candidate of candidates) {
    const ymd = toLagosDateYMD(candidate)
    if (ymd) {
      return ymd > todayDate ? todayDate : ymd
    }
  }
  return todayDate
}

export function isSuperAdminBackfillActor(account?: BackfillActorAccount | null): boolean {
  if (!account?.email) return false
  return account.email.toLowerCase().trim() === SUPER_ADMIN_BACKFILL_EMAIL
}

export function canBackfillAssignedOrder(
  account?: BackfillActorAccount | null,
  order?: BackfillOrderCandidate | null
): boolean {
  if (!isSuperAdminBackfillActor(account) || !order) return false
  const status = String(order.status || order.fulfillment_status || '').toLowerCase()
  const payment = String(order.payment_status || '').toLowerCase()
  if (status === 'cancelled' || status === 'refunded' || payment === 'refunded') {
    return false
  }
  return !isStorePickupOrder(order)
}

export function validateBackfillDeliveryInput(input: {
  deliveryDate?: string | null
  deliveryTime?: string | null
  dispatchMode?: BackfillDispatchMode
  riderName?: string | null
  bookedFee?: number | null
  todayDate?: string
}):
  | { valid: true; deliveryDate: string; deliveryTime: string; riderName: string; dispatchMode: BackfillDispatchMode }
  | { valid: false; error: string } {
  const deliveryDate = String(input.deliveryDate || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)) {
    return { valid: false, error: 'Choose a valid historical backfill date (YYYY-MM-DD).' }
  }
  const [y, m, d] = deliveryDate.split('-').map(Number)
  const parsed = new Date(Date.UTC(y, m - 1, d))
  if (
    parsed.getUTCFullYear() !== y ||
    parsed.getUTCMonth() + 1 !== m ||
    parsed.getUTCDate() !== d
  ) {
    return { valid: false, error: 'Calendar date is invalid.' }
  }

  const todayDate = input.todayDate || getTodayLagosDate()
  if (deliveryDate > todayDate) {
    return {
      valid: false,
      error: 'Backfill date cannot be in the future. Choose today or an earlier historical date.',
    }
  }

  const rawTime = String(input.deliveryTime || '18:00').trim()
  const timeMatch = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(rawTime)
  if (!timeMatch) {
    return { valid: false, error: 'Enter a valid 24-hour backfill time (HH:MM).' }
  }
  const hh = Number(timeMatch[1])
  const mm = Number(timeMatch[2])
  if (hh > 23 || mm > 59) {
    return { valid: false, error: 'Backfill time must be between 00:00 and 23:59.' }
  }
  const deliveryTime = `${timeMatch[1]}:${timeMatch[2]}`

  const dispatchMode: BackfillDispatchMode = input.dispatchMode || 'internal'
  const riderName = String(input.riderName || '').trim()

  if (dispatchMode !== 'external_third_party') {
    if (!riderName || riderName.toLowerCase() === 'unassigned') {
      return {
        valid: false,
        error:
          dispatchMode === 'third_party'
            ? 'Select a third-party courier before backfilling this order.'
            : 'Select an assigned rider before backfilling this order.',
      }
    }
  }

  if (dispatchMode === 'third_party' && input.bookedFee !== undefined && input.bookedFee !== null) {
    if (!Number.isFinite(input.bookedFee) || input.bookedFee < 0) {
      return { valid: false, error: 'Booked delivery fee cannot be negative.' }
    }
  }

  return { valid: true, deliveryDate, deliveryTime, riderName, dispatchMode }
}

export function buildLagosIsoTimestamp(deliveryDate: string, deliveryTime = '18:00'): string {
  const normalizedTime = /^\d{2}:\d{2}:\d{2}$/.test(deliveryTime) ? deliveryTime : `${deliveryTime}:00`
  return `${deliveryDate}T${normalizedTime}+01:00`
}

export function formatLagosBackfillDisplay(deliveryDate: string, deliveryTime = '18:00'): string {
  if (!deliveryDate) return 'Choose a date'
  return `${deliveryDate} at ${deliveryTime.slice(0, 5)} WAT`
}
