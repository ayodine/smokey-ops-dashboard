import test from 'node:test'
import assert from 'node:assert/strict'
import {
  computeStorePickupMetrics,
  filterStorePickupsByDateRange,
  getStorePickupAuditDate,
  mapAuthoritativeOrderToStorePickup,
  mergeStorePickupOrders,
  normalizePickupTimestamp,
} from './storePickupMetrics.ts'
import { createPresetDateRange } from './dateFilterUtils.ts'
import type { StorePickupOrder } from './smokeyData.ts'

const makePickup = (
  id: number,
  status: 'ready_for_pickup' | 'collected',
  packagedAt: string,
  totalAmount = 5000
): StorePickupOrder => ({
  id,
  order_ref: `SHD-${id}`,
  customer_name: `Customer ${id}`,
  phone: '08000000000',
  address: 'Store Pickup Counter',
  total_amount: totalAmount,
  payment_status: 'paid',
  order_status: status,
  packaged_at: packagedAt,
  collected_at: status === 'collected' ? packagedAt : null,
  collected_by: status === 'collected' ? `Customer ${id}` : null,
  handover_staff: status === 'collected' ? 'Front Desk' : null,
  collector_phone: '08000000000',
  items_summary: '1x Smoked Guinea Fowl',
})

test('date-filtered Store Pickup metrics match yesterday counts (33 collected + 2 ready = 35) instead of all-time 231', () => {
  const fixedNow = new Date(2026, 11, 4, 10, 0, 0) // Dec 4, 2026 local

  const allOrders: StorePickupOrder[] = [
    // 198 historical collected orders from earlier days
    ...Array.from({ length: 198 }, (_, i) =>
      makePickup(10000 + i, 'collected', '2026-12-01T14:00:00Z', 4000)
    ),
    // Yesterday (Dec 3, 2026): 33 collected + 2 ready_for_pickup = 35
    ...Array.from({ length: 33 }, (_, i) =>
      makePickup(11000 + i, 'collected', '2026-12-03T12:00:00Z', 6000)
    ),
    makePickup(11901, 'ready_for_pickup', '2026-12-03T16:30:00Z', 7500),
    makePickup(11902, 'ready_for_pickup', '2026-12-03T18:15:00Z', 7500),
  ]

  // All Records view: 231 collected + 2 ready = 233 total
  const allFiltered = filterStorePickupsByDateRange(allOrders, { start: null, end: null, presetKey: 'all' }, fixedNow)
  const allMetrics = computeStorePickupMetrics(allFiltered, { start: null, end: null, presetKey: 'all' })
  assert.equal(allMetrics.totalPickups, 233)
  assert.equal(allMetrics.collectedCount, 231)
  assert.equal(allMetrics.readyCount, 2)
  assert.equal(allMetrics.collectedCardTitle, 'Total Collected')

  // Yesterday filter: 33 collected + 2 ready = 35 total
  const yesterdayRange = createPresetDateRange('yesterday', fixedNow)
  const yesterdayFiltered = filterStorePickupsByDateRange(allOrders, yesterdayRange, fixedNow)
  const yesterdayMetrics = computeStorePickupMetrics(yesterdayFiltered, yesterdayRange)
  assert.equal(yesterdayMetrics.totalPickups, 35)
  assert.equal(yesterdayMetrics.collectedCount, 33)
  assert.equal(yesterdayMetrics.readyCount, 2)
  assert.equal(yesterdayMetrics.collectedCardTitle, 'Collected (Yesterday)')
  assert.equal(yesterdayMetrics.totalValue, 33 * 6000 + 2 * 7500)
  assert.equal(yesterdayMetrics.collectedValue, 33 * 6000)
  assert.equal(yesterdayMetrics.pendingValue, 2 * 7500)
  assert.equal(yesterdayMetrics.collectionRate, 94)
})

test('dynamic card titles and custom calendar day / multi-day ranges work accurately', () => {
  const fixedNow = new Date(2026, 11, 4, 10, 0, 0)
  const orders = [
    makePickup(2001, 'collected', '2026-12-02T11:00:00Z', 5000),
    makePickup(2002, 'collected', '2026-12-03T11:00:00Z', 6000),
    makePickup(2003, 'ready_for_pickup', '2026-12-04T09:00:00Z', 7000),
  ]

  const todayRange = createPresetDateRange('today', fixedNow)
  const todayMetrics = computeStorePickupMetrics(
    filterStorePickupsByDateRange(orders, todayRange, fixedNow),
    todayRange
  )
  assert.equal(todayMetrics.collectedCardTitle, 'Collected Today')
  assert.equal(todayMetrics.totalPickups, 1)
  assert.equal(todayMetrics.readyCount, 1)
  assert.equal(todayMetrics.collectedCount, 0)

  const singleDayRange = {
    start: new Date(2026, 11, 3, 0, 0, 0, 0),
    end: new Date(2026, 11, 3, 23, 59, 59, 999),
    presetKey: 'custom',
  }
  const singleDayMetrics = computeStorePickupMetrics(
    filterStorePickupsByDateRange(orders, singleDayRange, fixedNow),
    singleDayRange
  )
  assert.equal(singleDayMetrics.collectedCardTitle, 'Collected (3 Dec 2026)')
  assert.equal(singleDayMetrics.collectedCount, 1)

  const multiDayRange = {
    start: new Date(2026, 11, 2, 0, 0, 0, 0),
    end: new Date(2026, 11, 3, 23, 59, 59, 999),
    presetKey: 'custom',
  }
  const multiDayMetrics = computeStorePickupMetrics(
    filterStorePickupsByDateRange(orders, multiDayRange, fixedNow),
    multiDayRange
  )
  assert.equal(multiDayMetrics.collectedCardTitle, 'Collected (2 Dec – 3 Dec 2026)')
  assert.equal(multiDayMetrics.totalPickups, 2)
  assert.equal(multiDayMetrics.totalValue, 11000)
})

test('normalizePickupTimestamp preserves UTC Z on bare database/cache strings', () => {
  assert.equal(normalizePickupTimestamp('2026-12-03 23:30:00'), '2026-12-03T23:30:00Z')
  assert.equal(normalizePickupTimestamp('2026-12-03T23:30:00.000Z'), '2026-12-03T23:30:00.000Z')

  const pickup = makePickup(3001, 'collected', '2026-12-03 14:15:00')
  assert.equal(getStorePickupAuditDate(pickup), '2026-12-03T14:15:00Z')
})

test('mergeStorePickupOrders deduplicates and preserves live handover metadata over DB snapshot', () => {
  const dbRow = makePickup(4001, 'ready_for_pickup', '2026-12-03T10:00:00Z', 12000)
  const liveRow: StorePickupOrder = {
    ...dbRow,
    order_status: 'collected',
    collected_at: '2026-12-03T11:30:00.000Z',
    collected_by: 'Tunde Rider',
    handover_staff: 'Ada',
    collector_phone: '08099999999',
  }

  const merged = mergeStorePickupOrders([dbRow], [liveRow])
  assert.equal(merged.length, 1)
  assert.equal(merged[0].order_status, 'collected')
  assert.equal(merged[0].collected_by, 'Tunde Rider')
  assert.equal(merged[0].handover_staff, 'Ada')
  assert.equal(merged[0].collector_phone, '08099999999')
})

test('mapAuthoritativeOrderToStorePickup parses handover audit notes and ignores non-pickup orders', () => {
  const pickupRow = mapAuthoritativeOrderToStorePickup({
    id: 'SHD-5001',
    customer_name: 'Amaka Obi',
    customer_phone: '08011112222',
    delivery_zone: 'Store Pickup',
    delivery_address: 'Store Pickup Counter',
    total: 9500,
    base_delivery_fee: 0,
    status: 'delivered',
    packaging_status: 'packaged',
    delivery_status: 'Delivered',
    packaged_at: '2026-12-03T12:00:00Z',
    delivered_at: '2026-12-03T12:45:00Z',
    notes: '[Store Pickup Collected by: Chidi, Handover: Blessing, Phone: 08033334444]',
    order_items: [{ name: 'Smoked Guinea Fowl', qty: 1 }],
  })

  assert.ok(pickupRow)
  assert.equal(pickupRow.order_ref, 'SHD-5001')
  assert.equal(pickupRow.order_status, 'collected')
  assert.equal(pickupRow.collected_by, 'Chidi')
  assert.equal(pickupRow.handover_staff, 'Blessing')
  assert.equal(pickupRow.collector_phone, '08033334444')
  assert.equal(pickupRow.items_summary, '1x Smoked Guinea Fowl')

  const doorDeliveryRow = mapAuthoritativeOrderToStorePickup({
    id: 'SHD-5002',
    customer_name: 'Kemi',
    customer_phone: '08022223333',
    delivery_zone: 'Lekki Phase 1',
    delivery_address: 'Admiralty Way',
    base_delivery_fee: 4500,
    status: 'processing',
    packaging_status: 'packaged',
    packaged_at: '2026-12-03T12:00:00Z',
  })
  assert.equal(doorDeliveryRow, null)
})
