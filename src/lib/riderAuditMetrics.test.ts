import test from 'node:test'
import assert from 'node:assert/strict'
import {
  resolveTripLocation,
  normalizeTripStatus,
  mergeRiderAuditTrips,
  filterAndSortRiderTrips,
  computeRiderAuditMetrics,
} from './riderAuditMetrics.ts'

const KNOWN_AREAS = [
  { name: 'Lekki Phase 1', aliases: ['lekki ph 1', 'admiralty way'], zone_name: 'Island' },
  { name: 'Yaba', aliases: ['sabo yaba', 'unilag', 'akoka'], zone_name: 'Mainland Core' },
  { name: 'Surulere', aliases: ['bode thomas', 'adeniran ogunsanya'], zone_name: 'Mainland Core' },
]

const RIDERS = [
  { rider_user_id: 601, rider_name: 'RIDER AMINU' },
  { rider_user_id: 602, rider_name: 'RIDER TUNDE' },
]

test('resolveTripLocation prefers delivery_zone and falls back to Lagos area matching from address', () => {
  assert.equal(resolveTripLocation('yaba', '13 McNeil Street', KNOWN_AREAS), 'Yaba')
  assert.equal(
    resolveTripLocation(null, '14 Admiralty Way, Lekki Phase 1, Lagos', KNOWN_AREAS),
    'Lekki Phase 1'
  )
  assert.equal(
    resolveTripLocation(null, '22 Bode Thomas Street, Lagos', KNOWN_AREAS),
    'Surulere'
  )
  assert.equal(
    resolveTripLocation('', 'Plot 5 Banana Island Estate, Ikoyi', KNOWN_AREAS),
    'Banana Island'
  )
})

test('normalizeTripStatus distinguishes delivered, in_transit, failed, and cancelled orders', () => {
  assert.equal(normalizeTripStatus('delivered', 'Delivered'), 'delivered')
  assert.equal(normalizeTripStatus('cancelled', 'Cancelled'), 'cancelled')
  assert.equal(normalizeTripStatus('refunded', null), 'cancelled')
  assert.equal(normalizeTripStatus('shipped', 'delivery_failed'), 'failed')
  assert.equal(normalizeTripStatus('processing', 'Out for Delivery', 'Customer unreachable'), 'failed')
  assert.equal(normalizeTripStatus('shipped', 'Out for Delivery'), 'in_transit')
})

test('mergeRiderAuditTrips merges DB, ledger, and live trips, keeps failed/cancelled, and excludes 3PL', () => {
  const merged = mergeRiderAuditTrips({
    riders: RIDERS,
    knownAreas: KNOWN_AREAS,
    ledgerTrips: {
      'SHD-1001': {
        order_ref: 'SHD-1001',
        rider_user_id: 601,
        rider_name: 'RIDER AMINU',
        customer_name: 'Tola',
        address: 'Sabo Yaba, Lagos',
        delivery_fee: 2000,
        status: 'delivered',
        dispatch_date: '2026-12-01T10:00:00Z',
      },
      'SHD-9999': {
        order_ref: 'SHD-9999',
        rider_type: 'external_third_party',
        rider_name: 'Uber Connect',
        delivery_fee: 3500,
        status: 'delivered',
      },
    },
    dbOrders: [
      {
        id: 'SHD-1001',
        rider_id: 601,
        rider_name: 'RIDER AMINU',
        rider_type: 'internal',
        customer_name: 'Tola Ade',
        customer_phone: '08011112222',
        delivery_address: '10 Montgomery Road, Sabo Yaba',
        delivery_zone: 'Yaba',
        total: 24000,
        delivery_fee: 0,
        base_delivery_fee: 2500,
        status: 'delivered',
        delivery_status: 'Delivered',
        created_at: '2026-12-01T09:30:00Z',
        pickup_at: '2026-12-01T10:00:00Z',
        delivered_at: '2026-12-01T10:25:00Z',
        order_items: [{ name: 'King Size Guinea Fowl', qty: 1, price: 24000 }],
      },
      {
        id: 'SHD-1002',
        rider_id: 601,
        rider_name: 'RIDER AMINU',
        rider_type: 'internal',
        customer_name: 'Chidi',
        customer_phone: '08033334444',
        delivery_address: '5 Admiralty Way, Lekki Phase 1',
        delivery_zone: 'Lekki Phase 1',
        total: 35000,
        delivery_fee: 4500,
        status: 'cancelled',
        delivery_status: 'Cancelled',
        created_at: '2026-12-02T14:00:00Z',
        notes: 'Customer cancelled before dropoff',
      },
      {
        id: 'SHD-1003',
        rider_id: 602,
        rider_name: 'RIDER TUNDE',
        rider_type: 'internal',
        customer_name: 'Bola',
        delivery_address: '15 Admiralty Way, Lekki Phase 1',
        delivery_zone: 'Lekki Phase 1',
        total: 18000,
        delivery_fee: 4500,
        status: 'delivered',
        created_at: '2026-12-02T12:00:00Z',
        pickup_at: '2026-12-02T12:15:00Z',
        delivered_at: '2026-12-02T13:15:00Z', // 60 mins -> late
      },
    ],
    liveDeliveries: [
      {
        id: 2001,
        order_ref: 'SHD-1004',
        assigned_rider_id: 601,
        assigned_rider: 'RIDER AMINU',
        rider_type: 'internal',
        customer_name: 'Kemi',
        address: '4 Bode Thomas, Surulere',
        delivery_zone: 'Surulere',
        total_amount: 19500,
        delivery_fee: 3000,
        status: 'failed',
        dispatch_date: '2026-12-03T11:00:00Z',
        decline_reason: 'Customer did not answer phone',
      },
      {
        id: 2002,
        order_ref: 'SHD-1005',
        assigned_rider_id: 601,
        assigned_rider: 'RIDER AMINU',
        rider_type: 'internal',
        customer_name: 'Dapo',
        address: '20 Herbert Macaulay Way, Yaba',
        delivery_zone: 'Yaba',
        total_amount: 28000,
        delivery_fee: 2500,
        status: 'delivered',
        dispatch_date: '2026-12-03T13:00:00Z',
        pickup_at: '2026-12-03T13:05:00Z',
        delivered_at: '2026-12-03T13:35:00Z',
      },
    ],
  })

  // 3PL SHD-9999 excluded
  assert.equal(merged.length, 5)
  assert.equal(merged.some(t => t.order_ref === 'SHD-9999'), false)

  // Isolate Rider Aminu (601)
  const aminuAll = filterAndSortRiderTrips(merged, {
    isolatedRiderId: 601,
    isolatedRiderName: 'RIDER AMINU',
    sortKey: 'effective_date',
    sortDirection: 'desc',
  })
  assert.equal(aminuAll.length, 4)

  const aminuMetrics = computeRiderAuditMetrics(aminuAll)
  assert.equal(aminuMetrics.deliveredCount, 2)
  assert.equal(aminuMetrics.failedCount, 1)
  assert.equal(aminuMetrics.cancelledCount, 1)
  assert.equal(aminuMetrics.failedOrCancelledCount, 2)
  assert.equal(aminuMetrics.uniqueLocationsCount, 3) // Yaba, Lekki Phase 1, Surulere
  assert.equal(aminuMetrics.topLocation?.name, 'Yaba')
  assert.equal(aminuMetrics.topLocation?.count, 2)
  // Delivered fees: SHD-1001 base_delivery_fee 2500 + SHD-1005 2500 = 5000
  assert.equal(aminuMetrics.totalTripEarnings, 5000)
  // Order value delivered: 24000 + 28000 = 52000
  assert.equal(aminuMetrics.totalOrderValueDelivered, 52000)
  // Both Aminu deliveries were <= 45 mins (25m, 30m)
  assert.equal(aminuMetrics.onTimeRatePct, 100)
  assert.equal(aminuMetrics.avgTransitMinutes, 27.5)

  // Date filter to Dec 3 only for Aminu
  const aminuDec3 = filterAndSortRiderTrips(merged, {
    isolatedRiderId: 601,
    isolatedRiderName: 'RIDER AMINU',
    dateRange: {
      start: new Date('2026-12-03T00:00:00'),
      end: new Date('2026-12-03T23:59:59'),
      presetKey: 'custom',
    },
  })
  assert.equal(aminuDec3.length, 2)
  const dec3Metrics = computeRiderAuditMetrics(aminuDec3)
  assert.equal(dec3Metrics.deliveredCount, 1)
  assert.equal(dec3Metrics.failedCount, 1)
  assert.equal(dec3Metrics.cancelledCount, 0)
  assert.equal(dec3Metrics.totalTripEarnings, 2500)

  // Sort reactivity: sort by order_total descending changes leadTrip
  const sortedByTotal = filterAndSortRiderTrips(merged, {
    isolatedRiderId: 601,
    isolatedRiderName: 'RIDER AMINU',
    sortKey: 'order_total',
    sortDirection: 'desc',
  })
  const sortedMetrics = computeRiderAuditMetrics(sortedByTotal)
  assert.equal(sortedMetrics.leadTrip?.order_ref, 'SHD-1002')
  assert.equal(sortedMetrics.trendSeries.bucketLabels[0], 'SHD-1002')
})
