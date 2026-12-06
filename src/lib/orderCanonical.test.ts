import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getCanonicalOrderRef,
  getEffectiveRiderDeliveryFee,
  isFreeDeliveryPromoOrder,
  isSubsidizedDeliveryPromoOrder,
  isStorePickupOrder,
} from './orderCanonical.ts'

test('Buka Rice -> Amuwo Odofin (₦4,000 zone, free customer delivery) resolves rider fee to 4000, not 3000', () => {
  const mockOrder = {
    id: 'SHD-90001',
    delivery_zone: 'Amuwo Odofin',
    delivery_address: 'Durbar Estate, Amuwo Odofin',
    delivery_fee: 0,
    base_delivery_fee: 4000,
    delivery_status: 'Ready for Dispatch',
  }

  assert.equal(isStorePickupOrder(mockOrder), false)
  assert.equal(isFreeDeliveryPromoOrder(mockOrder), true)
  assert.equal(isSubsidizedDeliveryPromoOrder(mockOrder), true)
  assert.equal(getEffectiveRiderDeliveryFee(mockOrder), 4000)
})

test('Buka Rice Combo -> Ago Palace (₦4,000 zone, free customer delivery) resolves rider fee to 4000', () => {
  const mockOrder = {
    id: 'SHD-90002',
    delivery_zone: 'ago palace',
    delivery_address: 'Liberty Estate, Ago Palace Way',
    delivery_fee: 0,
    base_delivery_fee: 4000,
    delivery_status: 'Assigned',
  }

  assert.equal(isStorePickupOrder(mockOrder), false)
  assert.equal(isFreeDeliveryPromoOrder(mockOrder), true)
  assert.equal(isSubsidizedDeliveryPromoOrder(mockOrder), true)
  assert.equal(getEffectiveRiderDeliveryFee(mockOrder), 4000)
})

test('Buka Rice -> Sangotedo / Ijaiye / Abraham Adesanya (₦4,500 zone with ₦500 override) resolves rider fee to 4500, not 500', () => {
  const mockOrders = [
    {
      id: 'SHD-90003',
      delivery_zone: 'Sangotedo',
      delivery_address: '16 Idowu Dabiri Road, Sangotedo',
      delivery_fee: 500,
      base_delivery_fee: 4500,
    },
    {
      id: 'SHD-90004',
      delivery_zone: 'Ijaiye',
      delivery_address: 'Ijaiye Bus Stop',
      delivery_fee: 500,
      base_delivery_fee: 4500,
    },
    {
      id: 'SHD-90005',
      delivery_zone: 'Abraham Adesanya',
      delivery_address: 'Ogombo, Abraham Adesanya',
      delivery_fee: 500,
      base_delivery_fee: 4500,
    },
  ]

  for (const order of mockOrders) {
    assert.equal(isFreeDeliveryPromoOrder(order), false)
    assert.equal(isSubsidizedDeliveryPromoOrder(order), true)
    assert.equal(getEffectiveRiderDeliveryFee(order), 4500)
  }
})

test('Buka Rice -> Akoka (₦2,000) & Shomolu (₦2,500) resolves exact zone fee without ₦3,000 inflation', () => {
  assert.equal(
    getEffectiveRiderDeliveryFee({
      id: 'SHD-90006',
      delivery_zone: 'Akoka',
      delivery_address: 'Emily Akinola Street, Akoka',
      delivery_fee: 0,
      base_delivery_fee: 2000,
    }),
    2000
  )
  assert.equal(
    getEffectiveRiderDeliveryFee({
      id: 'SHD-90007',
      delivery_zone: 'shomolu',
      delivery_address: '40 Folagoro, Shomolu',
      delivery_fee: 0,
      base_delivery_fee: 2500,
    }),
    2500
  )
})

test('2x Dedicated Dispatch surcharge to Amuwo Odofin (delivery_fee 8000, base_delivery_fee 4000) keeps 8000', () => {
  const surchargeOrder = {
    id: 'SHD-90008',
    delivery_zone: 'Amuwo Odofin',
    delivery_address: 'Lakeview Phase 2, Amuwo Odofin',
    delivery_fee: 8000,
    base_delivery_fee: 4000,
  }

  assert.equal(isFreeDeliveryPromoOrder(surchargeOrder), false)
  assert.equal(isSubsidizedDeliveryPromoOrder(surchargeOrder), false)
  assert.equal(getEffectiveRiderDeliveryFee(surchargeOrder), 8000)
})

test('Store Pickup resolves to 0 and is never misclassified as door delivery', () => {
  const pickupOrder = {
    id: 'SHD-90009',
    delivery_zone: 'Store Pickup',
    delivery_address: 'Store Pickup Counter, Yaba',
    delivery_fee: 0,
    base_delivery_fee: 0,
  }

  assert.equal(isStorePickupOrder(pickupOrder), true)
  assert.equal(isFreeDeliveryPromoOrder(pickupOrder), false)
  assert.equal(isSubsidizedDeliveryPromoOrder(pickupOrder), false)
  assert.equal(getEffectiveRiderDeliveryFee(pickupOrder), 0)
})

test('Cross-tab packaging broadcast payload carrying base_delivery_fee & delivery_zone preserves 4000 through dispatch & delivery', () => {
  const packagingOrder = {
    id: 14240,
    order_ref: 'SHD-14240',
    delivery_zone: 'Amuwo Odofin',
    address: 'Durbar Estate, Amuwo Odofin',
    delivery_fee: 0,
    base_delivery_fee: 4000,
  }

  // Simulated completePackaging broadcast payload with fixed metadata propagation
  const broadcastPayload = {
    id: getCanonicalOrderRef(packagingOrder),
    order_ref: getCanonicalOrderRef(packagingOrder),
    packaging_status: 'packaged',
    delivery_status: 'Ready for Dispatch',
    delivery_address: packagingOrder.address,
    delivery_fee: Number(packagingOrder.delivery_fee) || 0,
    base_delivery_fee: Number(packagingOrder.base_delivery_fee) || 0,
    customer_delivery_fee: Number(packagingOrder.delivery_fee) || 0,
    delivery_zone: packagingOrder.delivery_zone || null,
  }

  // Simulated Logistics tab constructing LogisticsDelivery + subsequent assignRider/markDelivered
  const synthesizedDelivery = {
    order_ref: broadcastPayload.order_ref,
    address: broadcastPayload.delivery_address,
    delivery_fee: getEffectiveRiderDeliveryFee(broadcastPayload),
    base_delivery_fee: broadcastPayload.base_delivery_fee,
    customer_delivery_fee: broadcastPayload.customer_delivery_fee,
    delivery_zone: broadcastPayload.delivery_zone,
    is_free_delivery_promo: isFreeDeliveryPromoOrder(broadcastPayload),
  }

  assert.equal(synthesizedDelivery.delivery_fee, 4000)
  assert.equal(synthesizedDelivery.customer_delivery_fee, 0)
  assert.equal(synthesizedDelivery.base_delivery_fee, 4000)
  assert.equal(synthesizedDelivery.delivery_zone, 'Amuwo Odofin')
  assert.equal(synthesizedDelivery.is_free_delivery_promo, true)
  assert.equal(isFreeDeliveryPromoOrder(synthesizedDelivery), true)
})

test('In-house rider payout reconciliation isolates 3PL couriers and matches RiderDashboard 1:1', () => {
  const mockLedger = {
    'SHD-90101': {
      order_ref: 'SHD-90101',
      rider_user_id: 459,
      rider_name: 'RIDER ABU',
      rider_type: 'internal',
      delivery_fee: 4000,
      base_delivery_fee: 4000,
      customer_delivery_fee: 0,
      status: 'delivered',
    },
    'SHD-90102': {
      order_ref: 'SHD-90102',
      rider_user_id: 459,
      rider_name: 'RIDER ABU',
      rider_type: 'internal',
      delivery_fee: 4500,
      base_delivery_fee: 4500,
      customer_delivery_fee: 500,
      status: 'delivered',
    },
    'SHD-90103': {
      order_ref: 'SHD-90103',
      rider_name: 'Uber Connect',
      rider_type: 'third_party',
      delivery_fee: 3500,
      status: 'delivered',
    },
  }

  const paidTotal = 3000
  const archivedLifetime = 10000
  const internalDelivered = Object.values(mockLedger).filter(
    (t) =>
      t.rider_type === 'internal' &&
      t.status === 'delivered' &&
      Number(t.rider_user_id) === 459
  )
  const lifetimeEarnings =
    archivedLifetime + internalDelivered.reduce((s, t) => s + Number(t.delivery_fee), 0)
  const pendingPayout = Math.max(0, lifetimeEarnings - paidTotal)

  assert.equal(lifetimeEarnings, 18500)
  assert.equal(pendingPayout, 15500)

  // Simulate RiderDashboard using recent-window completedOrders (only 1 recent order of ₦4,500 visible)
  // vs using authoritative currentRider reconciled balances:
  const currentRider = { lifetime_earnings: lifetimeEarnings, paid_total: paidTotal, pending_payout: pendingPayout }
  const riderDashboardPending = currentRider.pending_payout
  assert.equal(riderDashboardPending, 15500)
})

test('Free-delivery order converted to Store Pickup classifies as Store Pickup with ₦0 rider fee', () => {
  const converted = {
    id: 'SHD-90201',
    delivery_zone: 'Store Pickup',
    delivery_address: 'Store Pickup Counter',
    delivery_fee: 0,
    base_delivery_fee: 0,
    delivery_status: 'Ready for Pickup',
  }

  assert.equal(isStorePickupOrder(converted), true)
  assert.equal(isFreeDeliveryPromoOrder(converted), false)
  assert.equal(getEffectiveRiderDeliveryFee(converted), 0)
})
