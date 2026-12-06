/**
 * Shared WhatsApp normalization and contextual operational message templates
 * for Pickup Counter, External 3P, Dispatch Board, Delivery Schedule, and Abandoned Carts.
 */

export function normalizeNigerianPhone(phone?: string | null): string {
  if (!phone) return ''
  const cleaned = String(phone).replace(/\D/g, '')
  if (cleaned.startsWith('2340') && cleaned.length === 14) {
    return '234' + cleaned.slice(4)
  }
  if (cleaned.startsWith('0') && cleaned.length === 11) {
    return '234' + cleaned.slice(1)
  }
  if (cleaned.startsWith('234') && cleaned.length === 13) {
    return cleaned
  }
  if (cleaned.length === 10) {
    return '234' + cleaned
  }
  return cleaned
}

export function buildWhatsAppUrl(phone: string | null | undefined, message: string): string | null {
  const normalized = normalizeNigerianPhone(phone)
  if (!normalized || normalized.length < 10) return null
  return `https://api.whatsapp.com/send?phone=${normalized}&text=${encodeURIComponent(message)}`
}

export function buildPickupReadyMessage(params: { customerName?: string; orderRef: string }): string {
  const firstName = (params.customerName || 'there').trim().split(/\s+/)[0] || 'there'
  return `Hi ${firstName}, your Smokey Hut order ${params.orderRef} is packed and ready at our Store Pickup Counter. Kindly ask for ${params.orderRef} when you arrive.`
}

export function buildExternal3pReadyMessage(params: { customerName?: string; orderRef: string }): string {
  const firstName = (params.customerName || 'there').trim().split(/\s+/)[0] || 'there'
  return `Hi ${firstName}, your Smokey Hut order ${params.orderRef} is ready for your dispatch rider to collect. Please ask your rider to quote ${params.orderRef} at our pickup counter.`
}

export function buildOutForDeliveryMessage(params: {
  customerName?: string
  orderRef: string
  riderName?: string | null
}): string {
  const firstName = (params.customerName || 'there').trim().split(/\s+/)[0] || 'there'
  const riderPart = params.riderName?.trim() ? ` with ${params.riderName.trim()}` : ''
  return `Hi ${firstName}, your Smokey Hut order ${params.orderRef} is out for delivery${riderPart}. Please keep your phone reachable for handover.`
}

export function buildScheduledReminderMessage(params: {
  customerName?: string
  orderRef: string
  scheduledLabel?: string
}): string {
  const firstName = (params.customerName || 'there').trim().split(/\s+/)[0] || 'there'
  const slotPart = params.scheduledLabel?.trim() ? ` (${params.scheduledLabel.trim()})` : ''
  return `Hi ${firstName}, quick confirmation for your scheduled Smokey Hut pre-order ${params.orderRef}${slotPart}. Our kitchen is preparing it for dispatch.`
}
