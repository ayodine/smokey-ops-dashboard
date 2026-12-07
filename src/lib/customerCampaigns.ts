export const RESEND_AUDIENCE_CAP = 1000

export type CustomerGroupTier = 'vip' | 'standard' | 'regular'
export type CustomerGroupTimeframe = 'all_time' | 'month' | 'week'

export interface AudienceOption {
  id: string
  label: string
  desc: string
}

export interface CampaignRecipient {
  email: string
  name?: string | null
  orders?: number
  totalSpent?: number
}

export interface SingleEmailTemplate {
  id: string
  label: string
  subject: string
  body: string
}

export interface CustomerCsvRow {
  name?: string | null
  email?: string | null
  phone?: string | null
  orders?: number | null
  totalSpent?: number | null
  lastOrder?: string | null
  customerGroup?: string | null
}

/**
 * Splits a recipient list so that up to `cap` (default 1000) go via Resend Broadcast
 * and any overflow falls back to chunked Gmail `send-campaign` batches.
 */
export function splitRegularBatch<T>(
  recipients: readonly T[],
  cap: number = RESEND_AUDIENCE_CAP,
): { resendRecipients: T[]; gmailRecipients: T[] } {
  const safeCap = Math.max(0, Math.floor(cap))
  return {
    resendRecipients: recipients.slice(0, safeCap),
    gmailRecipients: recipients.slice(safeCap),
  }
}

export function isSent(status?: string | null): boolean {
  const normalized = (status || '').trim().toLowerCase()
  return normalized === 'sent' || normalized === 'delivered'
}

export function isPending(status?: string | null, error?: string | null): boolean {
  if (isSent(status)) return false
  const normalizedStatus = (status || '').trim().toLowerCase()
  const normalizedError = (error || '').trim().toLowerCase()
  return (
    normalizedStatus === 'pending' ||
    normalizedStatus === 'queued' ||
    normalizedError === 'pending execution' ||
    normalizedError.startsWith('not attempted')
  )
}

export function isFailed(status?: string | null, error?: string | null): boolean {
  if (isSent(status) || isPending(status, error)) return false
  const normalizedStatus = (status || '').trim().toLowerCase()
  return normalizedStatus === 'failed' || normalizedStatus === 'bounced' || Boolean((error || '').trim())
}

export const AUDIENCE_OPTIONS: AudienceOption[] = [
  { id: 'all', label: 'All Customers', desc: 'Every customer with a valid email' },
  { id: 'vip', label: 'VIP Customers (Tier)', desc: '₦150k+ spend or 10+ orders all-time' },
  { id: 'standard', label: 'Standard Customers (Tier)', desc: '₦50k–₦149k spend or 4–9 orders' },
  { id: 'regular', label: 'Regular Customers (Tier)', desc: 'Under ₦50k spend & under 4 orders' },
  { id: 'top_10_percent', label: 'Top 10% Spenders', desc: 'Top decile by cumulative spend' },
  { id: 'top_20_monthly', label: 'Top 20 in Selected Range', desc: 'Top 20 customers by spend in date range' },
  { id: 'vip_customers', label: 'Big Spenders (₦200k+)', desc: 'Cumulative lifetime spend ≥ ₦200,000' },
  { id: 'high_aov', label: 'High Average Order (₦15k+)', desc: 'Average order value ≥ ₦15,000' },
  { id: 'loyal_buyers', label: 'Repeat Buyers (3+ orders)', desc: 'Placed 3 or more total orders' },
  { id: 'weekend_lovers', label: 'Weekend Diners (50%+)', desc: 'At least half of orders on Fri–Sun' },
  { id: 'inactive_30', label: 'Inactive 30+ Days', desc: 'No order in the past 30 days' },
  { id: 'inactive_60', label: 'Inactive 60+ Days', desc: 'No order in the past 60 days' },
  { id: 'slipped_90', label: 'Slipped Away (90+ Days)', desc: 'No order in the past 90 days' },
  { id: 'one_order', label: 'First-Time Buyers (1 Order)', desc: 'Ordered once — ideal for second-order nudge' },
  { id: 'abandoned_orders', label: 'Had Cancelled Orders', desc: 'Customers with at least one cancelled order' },
]

export function formatAudienceLabel(audienceId?: string | null): string {
  if (!audienceId) return 'All Customers'
  const match = AUDIENCE_OPTIONS.find(a => a.id === audienceId)
  return match ? match.label : audienceId
}

export const CUSTOMER_TIER_TIMEFRAMES: Array<{
  id: CustomerGroupTimeframe
  label: string
  vipRule: string
  standardRule: string
  regularRule: string
}> = [
  {
    id: 'all_time',
    label: 'All-Time Loyalty',
    vipRule: '₦150,000+ spent or 10+ orders',
    standardRule: '₦50,000–₦149,999 spent or 4–9 orders',
    regularRule: 'Below ₦50,000 spent and under 4 orders',
  },
  {
    id: 'month',
    label: 'Last 30 Days',
    vipRule: '₦40,000+ spent or 4+ orders in 30d',
    standardRule: '₦15,000–₦39,999 spent or 2–3 orders in 30d',
    regularRule: 'Below ₦15,000 spent and under 2 orders in 30d',
  },
  {
    id: 'week',
    label: 'Last 7 Days',
    vipRule: '₦15,000+ spent or 2+ orders in 7d',
    standardRule: '₦5,000–₦14,999 spent or 1 order in 7d',
    regularRule: 'Under ₦5,000 spent with 0 qualifying orders in 7d',
  },
]

export const DEFAULT_CAMPAIGN_BODY = [
  'Hi {{name}},',
  '',
  'The grill is hot at SmokeyHut Delight and we cooked up something special for you.',
  '',
  'Drop by or order online at https://smokeyhutdelight.com for fresh smoky suya, burgers, and platters delivered warm to your door.',
  '',
  'See you soon,',
  'SmokeyHut Delight Team',
].join('\n')

export const SINGLE_EMAIL_TEMPLATES: SingleEmailTemplate[] = [
  {
    id: 'thank_you',
    label: 'Thank You / VIP Appreciation',
    subject: 'Thank you for riding with SmokeyHut Delight!',
    body: [
      'Hi {{name}},',
      '',
      'Thank you for being a valued SmokeyHut Delight customer! We truly appreciate every order you place with us.',
      '',
      'Keep an eye on your inbox for exclusive perks and fresh drops from the grill.',
      '',
      'Warm regards,',
      'SmokeyHut Delight',
    ].join('\n'),
  },
  {
    id: 'promo',
    label: 'Special Offer / Win-Back',
    subject: 'We saved a smoky treat for you at SmokeyHut',
    body: [
      'Hi {{name}},',
      '',
      'It has been a minute since your last order — come grab your favorites fresh off the grill at https://smokeyhutdelight.com.',
      '',
      'Warm regards,',
      'SmokeyHut Delight',
    ].join('\n'),
  },
  {
    id: 'order_followup',
    label: 'Order Experience Follow-Up',
    subject: 'How was your recent SmokeyHut order?',
    body: [
      'Hi {{name}},',
      '',
      'We hope you enjoyed your recent order with SmokeyHut Delight! Reply to this email if there is anything our kitchen or dispatch team can do better next time.',
      '',
      'Thank you,',
      'SmokeyHut Delight Support',
    ].join('\n'),
  },
]

export function getMtdDatePeriods(now: Date = new Date()): {
  currentStartIso: string
  currentEndIso: string
  previousStartIso: string
  previousEndIso: string
  dayOfMonth: number
} {
  const year = now.getFullYear()
  const month = now.getMonth()
  const dayOfMonth = now.getDate()

  const currentStart = new Date(year, month, 1, 0, 0, 0, 0)
  const previousStart = new Date(year, month - 1, 1, 0, 0, 0, 0)
  const lastDayOfPrevMonth = new Date(year, month, 0).getDate()
  const clampedPrevDay = Math.min(dayOfMonth, lastDayOfPrevMonth)
  const previousEnd = new Date(
    year,
    month - 1,
    clampedPrevDay,
    now.getHours(),
    now.getMinutes(),
    now.getSeconds(),
    now.getMilliseconds(),
  )

  return {
    currentStartIso: currentStart.toISOString(),
    currentEndIso: now.toISOString(),
    previousStartIso: previousStart.toISOString(),
    previousEndIso: previousEnd.toISOString(),
    dayOfMonth,
  }
}

export function computePercentChange(
  current: number,
  previous: number,
): { value: string; isPositive?: boolean; isNeutral?: boolean } {
  const safeCurrent = Number.isFinite(current) ? current : 0
  const safePrevious = Number.isFinite(previous) ? previous : 0

  if (safePrevious === 0 && safeCurrent === 0) {
    return { value: '0%', isNeutral: true }
  }
  if (safePrevious === 0) {
    return { value: '+100% MTD', isPositive: true }
  }

  const pct = Math.round(((safeCurrent - safePrevious) / safePrevious) * 100)
  if (pct === 0) {
    return { value: '0% MTD', isNeutral: true }
  }
  return {
    value: `${pct > 0 ? '+' : ''}${pct}% MTD`,
    isPositive: pct > 0,
  }
}

function escapeCsvCell(raw: string): string {
  if (/[",\n\r]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`
  }
  return raw
}

export function buildCustomersCsv(rows: CustomerCsvRow[]): string {
  const headers = ['Name', 'Email', 'Phone', 'Tier', 'Orders', 'Total Spent (NGN)', 'Last Order']
  const lines = [headers.join(',')]

  for (const row of rows) {
    const line = [
      escapeCsvCell(row.name || 'Guest Customer'),
      escapeCsvCell(row.email || ''),
      escapeCsvCell(row.phone || ''),
      escapeCsvCell((row.customerGroup || 'regular').toUpperCase()),
      String(row.orders ?? 0),
      String(Math.round(Number(row.totalSpent ?? 0))),
      escapeCsvCell(row.lastOrder ? new Date(row.lastOrder).toISOString() : ''),
    ]
    lines.push(line.join(','))
  }

  return lines.join('\n')
}

export function formatWhatsAppPhone(phone?: string | null): string | null {
  if (!phone) return null
  const digits = phone.replace(/\D/g, '')
  if (!digits) return null
  if (digits.startsWith('0') && digits.length === 11) {
    return `234${digits.slice(1)}`
  }
  if (digits.startsWith('234') && digits.length >= 13) {
    return digits
  }
  if (digits.length >= 10) {
    return digits
  }
  return null
}

export function getTierBadgeStyle(tier?: string | null): { label: string; className: string } {
  const normalized = (tier || 'regular').toLowerCase()
  if (normalized === 'vip') {
    return {
      label: 'VIP',
      className: 'bg-[#c0201f]/10 text-[#c0201f] border border-[#c0201f]/25 dark:bg-[#c0201f]/20 dark:text-red-300',
    }
  }
  if (normalized === 'standard') {
    return {
      label: 'Standard',
      className: 'bg-blue-500/10 text-blue-700 border border-blue-500/25 dark:bg-blue-500/20 dark:text-blue-300',
    }
  }
  return {
    label: 'Regular',
    className: 'bg-kumo-fill text-kumo-subtle border border-kumo-line',
  }
}
