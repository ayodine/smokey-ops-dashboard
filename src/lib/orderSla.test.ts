import test from 'node:test'
import assert from 'node:assert/strict'
import {
  computeOrderSla,
  computeScheduleCountdown,
  formatElapsedDuration,
  parseSlaTimestamp,
} from './orderSla.ts'

test('formatElapsedDuration formats minutes, hours, and days cleanly', () => {
  assert.equal(formatElapsedDuration(0), '<1m')
  assert.equal(formatElapsedDuration(14), '14m')
  assert.equal(formatElapsedDuration(60), '1h')
  assert.equal(formatElapsedDuration(72), '1h 12m')
  assert.equal(formatElapsedDuration(24 * 60 + 180), '1d 3h')
})

test('parseSlaTimestamp parses ISO and bare Postgres timestamps and rejects invalid input', () => {
  assert.equal(parseSlaTimestamp(null), null)
  assert.equal(parseSlaTimestamp('not-a-date'), null)
  const isoMs = parseSlaTimestamp('2026-12-04T06:00:00Z')
  assert.equal(typeof isoMs, 'number')
  // Bare Postgres timestamps normalize to Lagos UTC+1
  const pgMs = parseSlaTimestamp('2026-12-04 07:00:00')
  assert.equal(pgMs, isoMs)
})

test('computeOrderSla enforces queue-specific warning and urgent thresholds', () => {
  const base = Date.parse('2026-12-04T08:00:00Z')

  // Packaging: 15m warn / 30m urgent
  const pkgNormal = computeOrderSla('2026-12-04T07:50:00Z', 'packaging', base)
  assert.deepEqual(pkgNormal, { elapsedMinutes: 10, severity: 'normal', label: '10m', isOverdue: false })

  const pkgWarn = computeOrderSla('2026-12-04T07:45:00Z', 'packaging', base)
  assert.equal(pkgWarn?.severity, 'warning')
  assert.equal(pkgWarn?.isOverdue, false)

  const pkgUrgent = computeOrderSla('2026-12-04T07:25:00Z', 'packaging', base)
  assert.equal(pkgUrgent?.severity, 'urgent')
  assert.equal(pkgUrgent?.isOverdue, true)
  assert.equal(pkgUrgent?.label, '35m')

  // Dispatch unassigned: 20m warn / 40m urgent
  const dispWarn = computeOrderSla('2026-12-04T07:38:00Z', 'dispatch_unassigned', base)
  assert.equal(dispWarn?.severity, 'warning')
  assert.equal(dispWarn?.isOverdue, false)

  const dispUrgent = computeOrderSla('2026-12-04T07:15:00Z', 'dispatch_unassigned', base)
  assert.equal(dispUrgent?.severity, 'urgent')
  assert.equal(dispUrgent?.isOverdue, true)

  // Store pickup & External 3P: 30m warn / 60m urgent
  const pickupWarn = computeOrderSla('2026-12-04T07:20:00Z', 'store_pickup', base)
  assert.equal(pickupWarn?.severity, 'warning')
  assert.equal(pickupWarn?.isOverdue, false)

  const extUrgent = computeOrderSla('2026-12-04T06:50:00Z', 'external_3p', base)
  assert.equal(extUrgent?.severity, 'urgent')
  assert.equal(extUrgent?.isOverdue, true)
  assert.equal(extUrgent?.label, '1h 10m')
})

test('computeScheduleCountdown distinguishes overdue, imminent (<2h), and future slots', () => {
  const now = Date.parse('2026-12-04T08:00:00Z')

  const past = computeScheduleCountdown('2026-12-04T07:45:00Z', now)
  assert.equal(past?.severity, 'urgent')
  assert.equal(past?.isOverdue, true)
  assert.equal(past?.label, 'Overdue 15m')

  const soon = computeScheduleCountdown('2026-12-04T08:45:00Z', now)
  assert.equal(soon?.severity, 'warning')
  assert.equal(soon?.isOverdue, false)
  assert.equal(soon?.label, 'Due in 45m')

  const later = computeScheduleCountdown('2026-12-04T13:00:00Z', now)
  assert.equal(later?.severity, 'normal')
  assert.equal(later?.isOverdue, false)
  assert.equal(later?.label, 'In 5h')
})
