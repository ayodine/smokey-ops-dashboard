import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parseOpsTimestamp,
  deriveWebsiteOrderFulfillmentStatus,
  isStorePickupOrder,
} from './orderCanonical.ts'

test('parseOpsTimestamp parses bare, space-separated, 12-hour AM/PM, and ISO timestamps safely across Safari/Node', () => {
  const bare = parseOpsTimestamp('2026-12-02')
  const spaced = parseOpsTimestamp('2026-12-02 08:00:00')
  const am = parseOpsTimestamp('2026-12-02 8:00 AM')
  const noon = parseOpsTimestamp('2026-12-02 12:00 PM')
  const iso = parseOpsTimestamp('2026-12-02T07:00:00.000Z')

  assert.equal(Number.isFinite(bare), true)
  assert.equal(bare, spaced)
  assert.equal(am, spaced)
  assert.equal(iso, spaced)
  assert.equal(noon, Date.parse('2026-12-02T12:00:00+01:00'))
  assert.equal(Number.isNaN(parseOpsTimestamp('')), true)
  assert.equal(Number.isNaN(parseOpsTimestamp(null)), true)
})

test('deriveWebsiteOrderFulfillmentStatus classifies packaging, packaged Store Pickup, assigned dispatch, and delivered POS orders consistently', () => {
  // Unpackaged pre-order in packaging queue (e.g. SHD-11537, SHD-14319)
  assert.equal(
    deriveWebsiteOrderFulfillmentStatus({
      id: 'SHD-11537',
      status: 'processing',
      delivery_status: 'In Packaging Queue',
      packaging_status: 'ready_for_fulfillment',
      packaged_at: null,
      rider_name: null,
    }),
    'packaging'
  )

  // Packaged Store Pickup order rescheduled by sales (e.g. SHD-13876)
  const pickupOrder = {
    id: 'SHD-13876',
    status: 'processing',
    delivery_status: 'Rescheduled',
    packaging_status: 'packaged',
    packaged_at: '2026-12-01 10:24:31+00',
    delivery_zone: 'Store Pickup',
    delivery_address: 'Store Pickup — Lagos Mainland HQ',
    delivery_fee: 0,
    base_delivery_fee: 0,
    rider_name: null,
  }
  assert.equal(deriveWebsiteOrderFulfillmentStatus(pickupOrder), 'ready_for_dispatch')
  assert.equal(isStorePickupOrder(pickupOrder), true)

  // Assigned dispatch order (e.g. SHD-14272)
  assert.equal(
    deriveWebsiteOrderFulfillmentStatus({
      id: 'SHD-14272',
      status: 'processing',
      delivery_status: 'Assigned',
      packaging_status: 'packaged',
      packaged_at: '2026-12-02 08:07:54+00',
      rider_name: 'RIDER ABU',
    }),
    'ready_for_dispatch'
  )

  // Delivered Walk-in POS order
  assert.equal(
    deriveWebsiteOrderFulfillmentStatus({
      id: 'SHD-14453',
      status: 'delivered',
      delivery_status: 'Delivered',
      packaging_status: 'packaged',
      packaged_at: '2026-12-01 19:06:29+00',
      delivered_at: '2026-12-01 19:06:29+00',
    }),
    'delivered'
  )
})
