import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildExternal3pReadyMessage,
  buildOutForDeliveryMessage,
  buildPickupReadyMessage,
  buildScheduledReminderMessage,
  buildWhatsAppUrl,
  normalizeNigerianPhone,
} from './whatsappTemplates.ts'

test('normalizeNigerianPhone handles 080, +234, 2340, and 10-digit formats', () => {
  assert.equal(normalizeNigerianPhone('0803 123 4567'), '2348031234567')
  assert.equal(normalizeNigerianPhone('+234 803-123-4567'), '2348031234567')
  assert.equal(normalizeNigerianPhone('23408031234567'), '2348031234567')
  assert.equal(normalizeNigerianPhone('8031234567'), '2348031234567')
  assert.equal(normalizeNigerianPhone(''), '')
})

test('buildWhatsAppUrl returns encoded link or null for invalid phone numbers', () => {
  assert.equal(buildWhatsAppUrl('12345', 'hello'), null)
  const url = buildWhatsAppUrl('08031234567', 'Order SHD-14653 is ready!')
  assert.ok(url)
  assert.ok(url.startsWith('https://api.whatsapp.com/send?phone=2348031234567&text='))
  assert.ok(url.includes('SHD-14653'))
})

test('contextual WhatsApp message builders include customer first name and order ref', () => {
  assert.match(buildPickupReadyMessage({ customerName: 'Tunde Bakare', orderRef: 'SHD-14653' }), /Hi Tunde.*SHD-14653.*Store Pickup Counter/)
  assert.match(buildExternal3pReadyMessage({ customerName: 'Ada', orderRef: 'SHD-14654' }), /Hi Ada.*SHD-14654.*dispatch rider/)
  assert.match(buildOutForDeliveryMessage({ customerName: 'Chidi', orderRef: 'SHD-14655', riderName: 'Emeka' }), /Hi Chidi.*SHD-14655.*with Emeka/)
  assert.match(buildScheduledReminderMessage({ customerName: 'Kemi', orderRef: 'SHD-14656', scheduledLabel: 'Today 2:00 PM' }), /Hi Kemi.*SHD-14656.*Today 2:00 PM/)
})
