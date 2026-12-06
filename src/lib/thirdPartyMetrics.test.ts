import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildThirdPartyWeeklySummaries,
  computeThirdPartyMetrics,
  filterThirdPartyDeliveriesByDateRange,
  getThirdPartyAuditDate,
  normalizeThirdPartyTimestamp,
} from './thirdPartyMetrics.ts'
import { createPresetDateRange } from './dateFilterUtils.ts'
import type { LogisticsDelivery } from './smokeyData.ts'

const makeThirdPartyDelivery = (
  id: number,
  deliveredAt: string,
  deliveryFee: number,
  bookedFee: number,
  verifyStatus: 'none' | 'pending' | 'approved' | 'flagged' = 'approved'
): LogisticsDelivery => ({
  id,
  delivery_ref: `DEL-${id}`,
  order_id: id,
  order_ref: `SHD-${id}`,
  customer_name: `Customer ${id}`,
  phone: '08000000000',
  address: 'Victoria Island, Lagos',
  total_amount: 15000,
  delivery_fee: deliveryFee,
  booked_fee: bookedFee,
  rider_type: 'third_party',
  assigned_rider: 'Uber Connect',
  third_party_provider: 'Uber Connect',
  status: 'delivered',
  dispatch_date: deliveredAt.slice(0, 10),
  pickup_at: deliveredAt,
  delivered_at: deliveredAt,
  fee_evidence_path: null,
  fee_verify_status: verifyStatus,
  items_summary: '1x Smoked Beef Brisket',
})

test('date-filtered Third Party metrics recompute trip counts, fees, variance, and audit status badges per range', () => {
  const fixedNow = new Date(2026, 11, 4, 10, 0, 0) // Dec 4, 2026

  const deliveries: LogisticsDelivery[] = [
    // Dec 1 (older day): 3 trips
    makeThirdPartyDelivery(101, '2026-12-01T12:00:00Z', 4000, 4500, 'approved'),
    makeThirdPartyDelivery(102, '2026-12-01T15:00:00Z', 3500, 3000, 'flagged'),
    makeThirdPartyDelivery(103, '2026-12-01T17:00:00Z', 3000, 3000, 'pending'),
    // Yesterday (Dec 3): 2 trips
    makeThirdPartyDelivery(201, '2026-12-03T11:00:00Z', 4500, 5000, 'pending'),
    makeThirdPartyDelivery(202, '2026-12-03T16:00:00Z', 3500, 3000, 'approved'),
    // Today (Dec 4): 1 trip
    makeThirdPartyDelivery(301, '2026-12-04T09:00:00Z', 5000, 4200, 'none'),
  ]

  // All Records
  const allRange = { start: null, end: null, presetKey: 'all' }
  const allFiltered = filterThirdPartyDeliveriesByDateRange(deliveries, allRange, fixedNow)
  const allMetrics = computeThirdPartyMetrics(allFiltered, allRange)
  assert.equal(allMetrics.totalDeliveriesCount, 6)
  assert.equal(allMetrics.totalOrderFees, 23500)
  assert.equal(allMetrics.totalBookedFees, 22700)
  assert.equal(allMetrics.netVariance, 800)
  assert.equal(allMetrics.approvedCount, 2)
  assert.equal(allMetrics.flaggedCount, 1)
  assert.equal(allMetrics.pendingAuditCount, 3)
  assert.equal(allMetrics.isFiltered, false)
  assert.equal(allMetrics.periodLabel, 'All Records')

  // Yesterday only
  const yesterdayRange = createPresetDateRange('yesterday', fixedNow)
  const yesterdayFiltered = filterThirdPartyDeliveriesByDateRange(deliveries, yesterdayRange, fixedNow)
  const yesterdayMetrics = computeThirdPartyMetrics(yesterdayFiltered, yesterdayRange)
  assert.equal(yesterdayMetrics.totalDeliveriesCount, 2)
  assert.equal(yesterdayMetrics.totalOrderFees, 8000)
  assert.equal(yesterdayMetrics.totalBookedFees, 8000)
  assert.equal(yesterdayMetrics.netVariance, 0)
  assert.equal(yesterdayMetrics.approvedCount, 1)
  assert.equal(yesterdayMetrics.pendingAuditCount, 1)
  assert.equal(yesterdayMetrics.flaggedCount, 0)
  assert.equal(yesterdayMetrics.isFiltered, true)
  assert.equal(yesterdayMetrics.periodLabel, 'Yesterday')

  // Custom multi-day range (Dec 1 – Dec 3)
  const customRange = {
    start: new Date(2026, 11, 1, 0, 0, 0, 0),
    end: new Date(2026, 11, 3, 23, 59, 59, 999),
    presetKey: 'custom',
  }
  const customFiltered = filterThirdPartyDeliveriesByDateRange(deliveries, customRange, fixedNow)
  const customMetrics = computeThirdPartyMetrics(customFiltered, customRange)
  assert.equal(customMetrics.totalDeliveriesCount, 5)
  assert.equal(customMetrics.periodLabel, '1 Dec – 3 Dec 2026')
})

test('buildThirdPartyWeeklySummaries groups deliveries accurately in local Monday–Sunday weeks without UTC drift', () => {
  // Dec 3, 2026 is Thursday (week Mon Nov 30 – Sun Dec 6).
  // Nov 29, 2026 is Sunday (week Mon Nov 23 – Sun Nov 29).
  const deliveries = [
    makeThirdPartyDelivery(401, '2026-11-29T18:00:00Z', 3000, 3500, 'flagged'),
    makeThirdPartyDelivery(402, '2026-11-30T10:00:00Z', 4000, 3500, 'approved'),
    makeThirdPartyDelivery(403, '2026-12-03T14:00:00Z', 3000, 3000, 'approved'),
  ]

  const allWeeks = buildThirdPartyWeeklySummaries(deliveries)
  assert.equal(allWeeks.length, 2)
  assert.equal(allWeeks[0].week_start, '2026-11-30')
  assert.equal(allWeeks[0].week_end, '2026-12-06')
  assert.equal(allWeeks[0].delivery_count, 2)
  assert.equal(allWeeks[0].order_fees, 7000)
  assert.equal(allWeeks[0].booked_fees, 6500)
  assert.equal(allWeeks[0].net, 500)
  assert.equal(allWeeks[0].gain_count, 1)
  assert.equal(allWeeks[0].even_count, 1)
  assert.equal(allWeeks[0].loss_count, 0)

  assert.equal(allWeeks[1].week_start, '2026-11-23')
  assert.equal(allWeeks[1].week_end, '2026-11-29')
  assert.equal(allWeeks[1].loss_count, 1)
  assert.equal(allWeeks[1].net, -500)

  // Filtered to Nov 30 – Dec 6 only produces 1 summary row
  const range = {
    start: new Date(2026, 10, 30, 0, 0, 0, 0),
    end: new Date(2026, 11, 6, 23, 59, 59, 999),
    presetKey: 'custom',
  }
  const filteredWeeks = buildThirdPartyWeeklySummaries(
    filterThirdPartyDeliveriesByDateRange(deliveries, range)
  )
  assert.equal(filteredWeeks.length, 1)
  assert.equal(filteredWeeks[0].week_start, '2026-11-30')
})

test('normalizeThirdPartyTimestamp appends UTC Z to bare timestamp strings cleanly', () => {
  assert.equal(normalizeThirdPartyTimestamp('2026-12-03 23:30:00'), '2026-12-03T23:30:00Z')
  assert.equal(
    getThirdPartyAuditDate({
      delivered_at: null,
      pickup_at: '2026-12-03 19:45:00',
      dispatch_date: '2026-12-03',
    }),
    '2026-12-03T19:45:00Z'
  )
})
