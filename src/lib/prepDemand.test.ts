import test from 'node:test'
import assert from 'node:assert/strict'
import { aggregatePendingMealDemand, formatPrepDemandForClipboard } from './prepDemand.ts'

test('aggregatePendingMealDemand sums structured items case-insensitively and tracks order counts', () => {
  const summary = aggregatePendingMealDemand([
    {
      items: [
        { product_name: 'Smoked Guinea Fowl', quantity: 2 },
        { product_name: 'Palmwine (50cl)', quantity: 1 },
      ],
    },
    {
      items: [
        { name: '  smoked   guinea fowl ', qty: 3 },
        { name: 'Smoked Chicken', qty: 4 },
      ],
    },
  ])

  assert.equal(summary.totalOrders, 2)
  assert.equal(summary.totalUnits, 10)
  assert.deepEqual(summary.items, [
    { name: 'Smoked Guinea Fowl', totalQty: 5, orderCount: 2 },
    { name: 'Smoked Chicken', totalQty: 4, orderCount: 1 },
    { name: 'Palmwine (50cl)', totalQty: 1, orderCount: 1 },
  ])
})

test('aggregatePendingMealDemand parses items_summary fallback formats', () => {
  const summary = aggregatePendingMealDemand([
    { items_summary: '2x Smoked Guinea Fowl, Peppered Gizzard x3, Coleslaw' },
    { items_summary: '1× Smoked Guinea Fowl + 2× Coleslaw' },
  ])

  assert.equal(summary.totalOrders, 2)
  assert.equal(summary.totalUnits, 9)
  assert.deepEqual(summary.items, [
    { name: 'Coleslaw', totalQty: 3, orderCount: 2 },
    { name: 'Peppered Gizzard', totalQty: 3, orderCount: 1 },
    { name: 'Smoked Guinea Fowl', totalQty: 3, orderCount: 2 },
  ])
})

test('aggregatePendingMealDemand handles empty input and formats clipboard checklist', () => {
  const empty = aggregatePendingMealDemand([])
  assert.deepEqual(empty, { items: [], totalUnits: 0, totalOrders: 0 })

  const summary = aggregatePendingMealDemand([
    { items: [{ product_name: 'Smoked Guinea Fowl', quantity: 2 }] },
  ])
  const text = formatPrepDemandForClipboard(summary, { deliveryCount: 1, pickupCount: 0 })
  assert.match(text, /Smokey Hut Kitchen Pack-Out Tally \(1 orders • 2 units\)/)
  assert.match(text, /Split: 1 Door Delivery/)
  assert.match(text, /• 2x Smoked Guinea Fowl \(1 orders\)/)
})
