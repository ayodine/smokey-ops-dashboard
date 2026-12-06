import test from 'node:test'
import assert from 'node:assert/strict'
import { looksLikeOrderRefQuery, resolveOrderDestination } from './orderLocationResolver.ts'
import type { AuthoritativeOrder } from '../services/orders/OrderTypes.ts'

const makeOrder = (overrides: Partial<AuthoritativeOrder> = {}): AuthoritativeOrder => ({
  id: 'SHD-14653',
  customer_name: 'Amaka Obi',
  customer_phone: '08012345678',
  delivery_address: '14 Admiralty Way, Lekki',
  delivery_zone: 'Lekki Phase 1',
  total: 18500,
  delivery_fee: 3500,
  base_delivery_fee: 3500,
  status: 'processing',
  packaging_status: 'packaged',
  packaged_at: '2026-12-03T12:00:00Z',
  created_at: '2026-12-03T11:30:00Z',
  ...overrides,
})

test('looksLikeOrderRefQuery recognizes full and numeric SHD references', () => {
  assert.equal(looksLikeOrderRefQuery('SHD-14653'), true)
  assert.equal(looksLikeOrderRefQuery('14653'), true)
  assert.equal(looksLikeOrderRefQuery('shd 14653'), true)
  assert.equal(looksLikeOrderRefQuery('Amaka'), false)
  assert.equal(looksLikeOrderRefQuery('123'), false)
})

test('resolveOrderDestination routes Store Pickup orders to /logistics/pickup?q=... with auto-search', () => {
  const res = resolveOrderDestination(
    makeOrder({
      delivery_zone: 'Store Pickup',
      delivery_address: 'Store Pickup Counter',
      delivery_fee: 0,
      base_delivery_fee: 0,
    }),
    'dispatch_board'
  )

  assert.equal(res.targetPage, 'store_pickup')
  assert.equal(res.targetRoute, '/logistics/pickup?q=SHD-14653')
  assert.equal(res.stageBadge, 'Store Pickup')
  assert.equal(res.ctaLabel, 'Open Store Pickup Counter')
  assert.equal(res.isSamePage, false)
})

test('resolveOrderDestination routes External 3P orders to the valid /logistics/external-third-party?q=... route', () => {
  const res = resolveOrderDestination(
    makeOrder({ rider_type: 'external_third_party' }),
    'dispatch_board'
  )

  assert.equal(res.targetPage, 'external_third_party')
  assert.equal(res.targetRoute, '/logistics/external-third-party?q=SHD-14653')
  assert.equal(res.ctaLabel, 'Open External 3P')
  assert.equal(res.isSamePage, false)
})

test('resolveOrderDestination routes unpackaged orders to Packaging Queue and marks isUnpackaged', () => {
  const res = resolveOrderDestination(
    makeOrder({ packaged_at: null, packaging_status: 'ready_for_fulfillment' }),
    'store_pickup'
  )

  assert.equal(res.targetPage, 'packaging')
  assert.equal(res.targetRoute, '/production/packaging?q=SHD-14653')
  assert.equal(res.ctaLabel, 'Open Packaging Queue')
  assert.equal(res.isUnpackaged, true)
})

test('resolveOrderDestination routes scheduled pre-orders, third-party couriers, and cancelled orders accurately', () => {
  const scheduled = resolveOrderDestination(
    makeOrder({
      packaged_at: null,
      packaging_status: 'ready_for_fulfillment',
      scheduled_delivery_date: '2026-12-06',
    }),
    'dispatch_board'
  )
  assert.equal(scheduled.targetPage, 'delivery_schedule')
  assert.equal(scheduled.targetRoute, '/logistics/schedule?q=SHD-14653')

  const thirdParty = resolveOrderDestination(
    makeOrder({ rider_type: 'third_party', third_party_provider: 'Uber Connect', booked_fee: 4000 }),
    'store_pickup'
  )
  assert.equal(thirdParty.targetPage, 'third_party')
  assert.equal(thirdParty.targetRoute, '/logistics/third-party?q=SHD-14653')

  const cancelled = resolveOrderDestination(
    makeOrder({ status: 'cancelled' }),
    'dispatch_board'
  )
  assert.equal(cancelled.targetPage, 'orders')
  assert.equal(cancelled.targetRoute, '/sales/orders?q=SHD-14653')
  assert.equal(cancelled.stageTone, 'danger')
})

test('resolveOrderDestination provides same-page tab/date hints instead of redirecting away unnecessarily', () => {
  const onWrongTab = resolveOrderDestination(
    makeOrder({ rider_name: 'RIDER AMINU', rider_id: 601, delivery_status: 'assigned' }),
    'dispatch_board',
    { currentTab: 'unassigned', isDateFiltered: false }
  )
  assert.equal(onWrongTab.isSamePage, true)
  assert.equal(onWrongTab.samePageHint, 'switch_tab_assigned')
  assert.equal(onWrongTab.ctaLabel, 'Switch to Assigned Trips')

  const hiddenByDate = resolveOrderDestination(
    makeOrder({
      delivery_zone: 'Store Pickup',
      delivery_address: 'Store Pickup Counter',
      base_delivery_fee: 0,
    }),
    'store_pickup',
    { isDateFiltered: true }
  )
  assert.equal(hiddenByDate.isSamePage, true)
  assert.equal(hiddenByDate.samePageHint, 'clear_date_filter')
  assert.equal(hiddenByDate.ctaLabel, 'Show All Dates')
})
