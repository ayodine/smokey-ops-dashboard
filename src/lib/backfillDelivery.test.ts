import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildLagosIsoTimestamp,
  canBackfillAssignedOrder,
  formatLagosBackfillDisplay,
  isSuperAdminBackfillActor,
  resolveHistoricalOrderDateYMD,
  toLagosDateYMD,
  validateBackfillDeliveryInput,
} from './backfillDelivery.ts'

test('isSuperAdminBackfillActor allows ONLY fivedigita@gmail.com', () => {
  assert.equal(isSuperAdminBackfillActor({ email: 'fivedigita@gmail.com', role: 'admin' }), true)
  assert.equal(isSuperAdminBackfillActor({ email: ' FiveDigita@gmail.com ', role: 'admin' }), true)
  assert.equal(isSuperAdminBackfillActor({ email: 'manager@smokeyhut.com', role: 'admin' }), false)
  assert.equal(isSuperAdminBackfillActor({ email: 'dispatcher@smokeyhut.com', role: 'dispatcher' }), false)
  assert.equal(isSuperAdminBackfillActor({ email: 'rider@smokeyhut.com', role: 'rider' }), false)
  assert.equal(isSuperAdminBackfillActor(null), false)
})

test('canBackfillAssignedOrder hides feature from non-root roles, store pickup, and cancelled/refunded orders', () => {
  const assignedDelivery = {
    status: 'in_transit',
    payment_status: 'paid',
    delivery_zone: 'Lekki Phase 1',
    assigned_rider: 'RIDER ABU',
  }

  assert.equal(canBackfillAssignedOrder({ email: 'fivedigita@gmail.com', role: 'admin' }, assignedDelivery), true)
  assert.equal(canBackfillAssignedOrder({ email: 'ops@smokeyhut.com', role: 'admin' }, assignedDelivery), false)
  assert.equal(canBackfillAssignedOrder({ email: 'staff@smokeyhut.com', role: 'dispatcher' }, assignedDelivery), false)

  assert.equal(
    canBackfillAssignedOrder(
      { email: 'fivedigita@gmail.com', role: 'admin' },
      { ...assignedDelivery, delivery_zone: 'Store Pickup', delivery_address: 'Store Pickup Counter' }
    ),
    false
  )
  assert.equal(
    canBackfillAssignedOrder(
      { email: 'fivedigita@gmail.com', role: 'admin' },
      { ...assignedDelivery, assigned_rider: 'Unassigned', rider_name: '' }
    ),
    true
  )
  assert.equal(
    canBackfillAssignedOrder(
      { email: 'ops@smokeyhut.com', role: 'admin' },
      { ...assignedDelivery, assigned_rider: 'Unassigned', rider_name: '' }
    ),
    false
  )
  assert.equal(
    canBackfillAssignedOrder(
      { email: 'fivedigita@gmail.com', role: 'admin' },
      { ...assignedDelivery, status: 'cancelled' }
    ),
    false
  )
  assert.equal(
    canBackfillAssignedOrder(
      { email: 'fivedigita@gmail.com', role: 'admin' },
      { ...assignedDelivery, payment_status: 'refunded' }
    ),
    false
  )
})

test('validateBackfillDeliveryInput allows historical/today dates across all 3 dispatch modes and rejects future dates', () => {
  const today = '2026-12-05'

  // Dec 4 historical backfill for internal rider (on Dec 5) -> valid
  const internalPast = validateBackfillDeliveryInput({
    deliveryDate: '2026-12-04',
    deliveryTime: '18:30',
    dispatchMode: 'internal',
    riderName: 'RIDER ABU',
    todayDate: today,
  })
  assert.equal(internalPast.valid, true)

  // Today -> valid
  const sameDay = validateBackfillDeliveryInput({
    deliveryDate: '2026-12-05',
    deliveryTime: '14:15',
    dispatchMode: 'internal',
    riderName: 'RIDER PRINCE',
    todayDate: today,
  })
  assert.equal(sameDay.valid, true)

  // Future date -> strictly rejected (never confused with Scheduled Delivery)
  const futureDate = validateBackfillDeliveryInput({
    deliveryDate: '2026-12-06',
    deliveryTime: '14:15',
    dispatchMode: 'internal',
    riderName: 'RIDER PRINCE',
    todayDate: today,
  })
  assert.equal(futureDate.valid, false)

  // Third party mode with valid bookedFee -> valid
  const thirdPartyOk = validateBackfillDeliveryInput({
    deliveryDate: '2026-12-04',
    deliveryTime: '16:00',
    dispatchMode: 'third_party',
    riderName: 'Uber Connect',
    bookedFee: 3500,
    todayDate: today,
  })
  assert.equal(thirdPartyOk.valid, true)

  // Third party mode with negative fee -> rejected
  const thirdPartyNegativeFee = validateBackfillDeliveryInput({
    deliveryDate: '2026-12-04',
    deliveryTime: '16:00',
    dispatchMode: 'third_party',
    riderName: 'Uber Connect',
    bookedFee: -500,
    todayDate: today,
  })
  assert.equal(thirdPartyNegativeFee.valid, false)

  // External third party mode does not require riderName (customer's own rider assigned at handover)
  const external3pOk = validateBackfillDeliveryInput({
    deliveryDate: '2026-12-04',
    deliveryTime: '17:20',
    dispatchMode: 'external_third_party',
    riderName: '',
    todayDate: today,
  })
  assert.equal(external3pOk.valid, true)

  // Bad date / time / unassigned checks
  assert.equal(
    validateBackfillDeliveryInput({
      deliveryDate: '2026-02-31',
      deliveryTime: '12:00',
      riderName: 'RIDER ABU',
      todayDate: today,
    }).valid,
    false
  )
  assert.equal(
    validateBackfillDeliveryInput({
      deliveryDate: '2026-12-04',
      deliveryTime: '25:99',
      riderName: 'RIDER ABU',
      todayDate: today,
    }).valid,
    false
  )
  assert.equal(
    validateBackfillDeliveryInput({
      deliveryDate: '2026-12-04',
      deliveryTime: '12:00',
      dispatchMode: 'internal',
      riderName: 'Unassigned',
      todayDate: today,
    }).valid,
    false
  )

  assert.equal(buildLagosIsoTimestamp('2026-12-04', '16:45'), '2026-12-04T16:45:00+01:00')
  assert.equal(formatLagosBackfillDisplay('2026-12-04', '16:45'), '2026-12-04 at 16:45 WAT')
})

test('resolveHistoricalOrderDateYMD attributes timestamps strictly in Africa/Lagos', () => {
  // Dec 4 23:30 UTC is Dec 5 00:30 WAT, whereas Dec 4 22:30 UTC is Dec 4 23:30 WAT
  assert.equal(toLagosDateYMD('2026-12-04T22:30:00.000Z'), '2026-12-04')
  assert.equal(toLagosDateYMD('2026-12-04T23:30:00.000Z'), '2026-12-05')

  assert.equal(
    resolveHistoricalOrderDateYMD(
      {
        created_at: '2026-12-04T10:00:00.000Z',
        delivered_at: '2026-12-04T18:00:00+01:00',
      },
      '2026-12-05'
    ),
    '2026-12-04'
  )

  assert.equal(
    resolveHistoricalOrderDateYMD(
      {
        created_at: '2026-12-05T10:00:00.000Z',
        scheduled_delivery_date: '2026-12-10',
      },
      '2026-12-05'
    ),
    '2026-12-05'
  )
})
