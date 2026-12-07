import test from 'node:test'
import assert from 'node:assert/strict'
import {
  RESEND_AUDIENCE_CAP,
  splitRegularBatch,
  isSent,
  isFailed,
  isPending,
  AUDIENCE_OPTIONS,
  formatAudienceLabel,
  getMtdDatePeriods,
  computePercentChange,
  buildCustomersCsv,
  formatWhatsAppPhone,
} from './customerCampaigns.ts'

test('splitRegularBatch caps Resend recipients at 1000 and overflows to Gmail', () => {
  const small = ['a@test.com', 'b@test.com']
  const smallSplit = splitRegularBatch(small)
  assert.deepEqual(smallSplit.resendRecipients, small)
  assert.deepEqual(smallSplit.gmailRecipients, [])

  const large = Array.from({ length: 1250 }, (_, idx) => `u${idx}@test.com`)
  const largeSplit = splitRegularBatch(large)
  assert.equal(largeSplit.resendRecipients.length, RESEND_AUDIENCE_CAP)
  assert.equal(largeSplit.gmailRecipients.length, 250)
  assert.equal(largeSplit.resendRecipients[0], 'u0@test.com')
  assert.equal(largeSplit.gmailRecipients[0], 'u1000@test.com')
})

test('campaign status classifiers distinguish sent, pending, and failed accurately', () => {
  assert.equal(isSent('sent'), true)
  assert.equal(isSent('delivered'), true)
  assert.equal(isSent('failed'), false)

  assert.equal(isPending('failed', 'Pending execution'), true)
  assert.equal(isPending('pending', null), true)
  assert.equal(isPending('queued', ''), true)
  assert.equal(isPending('sent', 'Pending execution'), false)

  assert.equal(isFailed('failed', 'SMTP error'), true)
  assert.equal(isFailed('bounced', ''), true)
  assert.equal(isFailed('failed', 'Pending execution'), false)
  assert.equal(isFailed('sent', null), false)
})

test('AUDIENCE_OPTIONS contains all 15 expected segments and formats labels', () => {
  assert.equal(AUDIENCE_OPTIONS.length, 15)
  assert.equal(formatAudienceLabel('vip'), 'VIP Customers (Tier)')
  assert.equal(formatAudienceLabel('top_20_monthly'), 'Top 20 in Selected Range')
  assert.equal(formatAudienceLabel('custom_unknown'), 'custom_unknown')
})

test('getMtdDatePeriods aligns same day-of-month safely across shorter previous months', () => {
  const march31 = new Date(2026, 2, 31, 14, 30, 0, 0)
  const periods = getMtdDatePeriods(march31)
  assert.equal(periods.dayOfMonth, 31)
  const prevEnd = new Date(periods.previousEndIso)
  // Feb 2026 has 28 days — clamped to Feb 28 rather than overflowing into March
  assert.equal(prevEnd.getMonth(), 1)
  assert.equal(prevEnd.getDate(), 28)
})

test('computePercentChange handles zero baselines and positive/negative deltas', () => {
  assert.deepEqual(computePercentChange(0, 0), { value: '0%', isNeutral: true })
  assert.deepEqual(computePercentChange(12, 0), { value: '+100% MTD', isPositive: true })
  assert.deepEqual(computePercentChange(150, 100), { value: '+50% MTD', isPositive: true })
  assert.deepEqual(computePercentChange(75, 100), { value: '-25% MTD', isPositive: false })
})

test('buildCustomersCsv escapes commas/quotes and formatWhatsAppPhone normalizes NG numbers', () => {
  const csv = buildCustomersCsv([
    {
      name: 'Doe, "Jane"',
      email: 'jane@example.com',
      phone: '08012345678',
      customerGroup: 'vip',
      orders: 5,
      totalSpent: 185000.4,
      lastOrder: '2026-12-01T10:00:00.000Z',
    },
  ])
  const lines = csv.split('\n')
  assert.equal(lines.length, 2)
  assert.match(lines[1], /^"Doe, ""Jane""",jane@example\.com,08012345678,VIP,5,185000,/)

  assert.equal(formatWhatsAppPhone('0803 123 4567'), '2348031234567')
  assert.equal(formatWhatsAppPhone('+234 803 123 4567'), '2348031234567')
  assert.equal(formatWhatsAppPhone(''), null)
})
