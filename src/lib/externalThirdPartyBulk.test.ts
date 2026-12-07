import test from 'node:test'
import assert from 'node:assert/strict'
import {
  filterEligibleBulkExternal3PHandoverOrders,
  filterEligibleBulkExternal3PTransferOrders,
  resolveBulkExternal3PHandoverPayout,
  summarizeBulkTransferOrders,
} from './externalThirdPartyBulk.ts'

test('filterEligibleBulkExternal3PTransferOrders keeps pending/assigned/in_transit and skips delivered/cancelled/existing external 3P', () => {
  const rows = [
    { order_ref: 'SHD-1', status: 'pending', rider_type: 'internal', customer_delivery_fee: 4000 },
    { order_ref: 'SHD-2', status: 'assigned', rider_type: 'internal', customer_delivery_fee: 0 },
    { order_ref: 'SHD-3', status: 'in_transit', rider_type: 'third_party', customer_delivery_fee: 3500 },
    { order_ref: 'SHD-4', status: 'delivered', rider_type: 'internal', customer_delivery_fee: 4000 },
    { order_ref: 'SHD-5', status: 'cancelled', rider_type: 'internal', customer_delivery_fee: 4000 },
    { order_ref: 'SHD-6', status: 'failed', rider_type: 'internal', customer_delivery_fee: 4000 },
    { order_ref: 'SHD-7', status: 'assigned', rider_type: 'external_third_party', customer_delivery_fee: 4000 },
  ]

  const eligible = filterEligibleBulkExternal3PTransferOrders(rows)
  assert.deepEqual(
    eligible.map((r) => r.order_ref),
    ['SHD-1', 'SHD-2', 'SHD-3']
  )
})

test('filterEligibleBulkExternal3PHandoverOrders skips already collected orders', () => {
  const rows = [
    { order_ref: 'SHD-10', external_rider_status: 'awaiting_collection', customer_delivery_fee: 4000 },
    { order_ref: 'SHD-11', external_rider_status: 'collected', customer_delivery_fee: 4000 },
    { order_ref: 'SHD-12', external_rider_status: null, customer_delivery_fee: 0 },
  ]

  const eligible = filterEligibleBulkExternal3PHandoverOrders(rows)
  assert.deepEqual(
    eligible.map((r) => r.order_ref),
    ['SHD-10', 'SHD-12']
  )
})

test('resolveBulkExternal3PHandoverPayout handles mixed paid and free delivery orders safely', () => {
  assert.deepEqual(resolveBulkExternal3PHandoverPayout(4000, undefined, 'cash'), {
    valid: true,
    payoutAmount: 4000,
    payoutMethod: 'cash',
  })

  assert.deepEqual(resolveBulkExternal3PHandoverPayout(4000, 2500, 'bank_transfer'), {
    valid: true,
    payoutAmount: 2500,
    payoutMethod: 'bank_transfer',
  })

  // Free delivery order automatically resolves to ₦0 + 'none'
  assert.deepEqual(resolveBulkExternal3PHandoverPayout(0, 0, 'cash'), {
    valid: true,
    payoutAmount: 0,
    payoutMethod: 'none',
  })

  // Overpaying a ₦0 Free Delivery order is rejected
  const overpaidFree = resolveBulkExternal3PHandoverPayout(0, 2000, 'cash')
  assert.equal(overpaidFree.valid, false)

  // Negative payout is rejected
  const negative = resolveBulkExternal3PHandoverPayout(4000, -100, 'cash')
  assert.equal(negative.valid, false)

  // Paid payout with 'none' method is rejected
  const badMethod = resolveBulkExternal3PHandoverPayout(4000, 4000, 'none')
  assert.equal(badMethod.valid, false)
})

test('summarizeBulkTransferOrders computes mixed paid + free counts and total payout queue', () => {
  const summary = summarizeBulkTransferOrders([
    { customer_delivery_fee: 4000 },
    { customer_delivery_fee: 0 },
    { customer_delivery_fee: 3500 },
    { customer_delivery_fee: null },
  ])

  assert.deepEqual(summary, {
    totalCount: 4,
    paidCount: 2,
    freeCount: 2,
    totalPayoutQueue: 7500,
  })
})
