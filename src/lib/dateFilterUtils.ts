/**
 * Canonical Date Filtering, Business-Day Conversion, and Sorting Utilities
 *
 * Ensures single-date filters, multi-day ranges, and rolling presets convert
 * safely between local business time (e.g. Africa/Lagos GMT+1) and UTC ISO
 * database queries without 1-hour timezone drift or UTC-midnight parsing bugs.
 */

export interface DateRange {
  start: Date | null
  end: Date | null
  presetKey?: string
}

export interface DateRangeBounds {
  fromIso: string
  toIso: string
  fromYMD: string
  toYMD: string
  isTimestampRange: boolean
}

export interface QueryDateRangeInput {
  from?: string
  to?: string
  fromIso?: string
  toIso?: string
}

export const ROLLING_PRESET_MS: Record<string, number> = {
  '30m': 30 * 60 * 1000,
  '1h': 60 * 60 * 1000,
  '6h': 6 * 60 * 60 * 1000,
  '12h': 12 * 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * Formats a Date into local YYYY-MM-DD.
 */
export const formatLocalDateToYMD = (d: Date): string => {
  if (!d || isNaN(d.getTime())) return ''
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Parses a YYYY-MM-DD string as local midnight (avoiding UTC-midnight drift).
 */
export const parseLocalYMD = (ymd?: string | null): Date | null => {
  if (!ymd) return null
  const match = String(ymd).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  const year = parseInt(match[1], 10)
  const month = parseInt(match[2], 10) - 1
  const day = parseInt(match[3], 10)
  const d = new Date(year, month, day, 0, 0, 0, 0)
  if (isNaN(d.getTime())) return null
  // Guard against overflowing invalid calendar dates (e.g. Feb 31)
  if (d.getFullYear() !== year || d.getMonth() !== month || d.getDate() !== day) {
    return null
  }
  return d
}

export const ymdToLocalStart = (ymd?: string | null): Date | null => {
  return parseLocalYMD(ymd)
}

export const ymdToLocalEnd = (ymd?: string | null): Date | null => {
  const start = parseLocalYMD(ymd)
  if (!start) return null
  return new Date(start.getFullYear(), start.getMonth(), start.getDate(), 23, 59, 59, 999)
}

/**
 * Resolves a raw timestamp or YYYY-MM-DD string into the local YYYY-MM-DD business date.
 */
export const toBusinessDateYMD = (rawDate: string | Date | null | undefined): string => {
  if (!rawDate) return ''
  if (rawDate instanceof Date) {
    return formatLocalDateToYMD(rawDate)
  }
  const trimmed = String(rawDate).trim()
  if (!trimmed) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return parseLocalYMD(trimmed) ? trimmed : ''
  }
  const parsed = new Date(trimmed)
  if (!isNaN(parsed.getTime())) {
    return formatLocalDateToYMD(parsed)
  }
  const prefixMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/)
  return prefixMatch ? prefixMatch[1] : ''
}

/**
 * Resolves a raw date or timestamp into a numeric epoch millisecond timestamp for accurate sorting.
 */
export const toSortableTimestamp = (rawDate: string | Date | null | undefined): number => {
  if (!rawDate) return 0
  if (rawDate instanceof Date) {
    const ms = rawDate.getTime()
    return isNaN(ms) ? 0 : ms
  }
  const trimmed = String(rawDate).trim()
  if (!trimmed) return 0
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const localDt = parseLocalYMD(trimmed)
    return localDt ? localDt.getTime() : 0
  }
  const ms = new Date(trimmed).getTime()
  return isNaN(ms) ? 0 : ms
}

/**
 * Builds a canonical DateRange object for a named preset key.
 */
export const createPresetDateRange = (presetKey: string, now: Date = new Date()): DateRange => {
  const key = (presetKey || 'all').trim()

  if (key === 'all') {
    return { start: null, end: null, presetKey: 'all' }
  }

  if (key in ROLLING_PRESET_MS) {
    const start = new Date(now.getTime() - ROLLING_PRESET_MS[key])
    return { start, end: new Date(now.getTime()), presetKey: key }
  }

  if (key === 'today') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0)
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)
    return { start, end, presetKey: 'today' }
  }

  if (key === 'yesterday') {
    const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
    const start = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 0, 0, 0, 0)
    const end = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 23, 59, 59, 999)
    return { start, end, presetKey: 'yesterday' }
  }

  if (key === '7d' || key === '7days') {
    const s = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)
    const start = new Date(s.getFullYear(), s.getMonth(), s.getDate(), 0, 0, 0, 0)
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)
    return { start, end, presetKey: key }
  }

  if (key === '30d' || key === '30days') {
    const s = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29)
    const start = new Date(s.getFullYear(), s.getMonth(), s.getDate(), 0, 0, 0, 0)
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)
    return { start, end, presetKey: key }
  }

  if (key === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0)
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
    const end = new Date(now.getFullYear(), now.getMonth(), lastDay, 23, 59, 59, 999)
    return { start, end, presetKey: 'month' }
  }

  return { start: null, end: null, presetKey: 'all' }
}

/**
 * Resolves a DateRange into exact UTC ISO bounds and local YYYY-MM-DD bounds.
 * Returns null when no date restriction is active ('all').
 */
export const resolveDateRangeBounds = (
  range: DateRange | null | undefined,
  now: Date = new Date()
): DateRangeBounds | null => {
  if (!range) return null
  const preset = range.presetKey || (range.start || range.end ? 'custom' : 'all')

  if (preset === 'all' && !range.start && !range.end) {
    return null
  }

  if (preset in ROLLING_PRESET_MS) {
    const end = range.end && !isNaN(range.end.getTime()) ? new Date(range.end.getTime()) : new Date(now.getTime())
    const start =
      range.start && !isNaN(range.start.getTime())
        ? new Date(range.start.getTime())
        : new Date(end.getTime() - ROLLING_PRESET_MS[preset])
    const [orderedStart, orderedEnd] = start.getTime() <= end.getTime() ? [start, end] : [end, start]
    return {
      fromIso: orderedStart.toISOString(),
      toIso: orderedEnd.toISOString(),
      fromYMD: formatLocalDateToYMD(orderedStart),
      toYMD: formatLocalDateToYMD(orderedEnd),
      isTimestampRange: true,
    }
  }

  const effectiveRange =
    preset !== 'custom' && (!range.start || !range.end)
      ? createPresetDateRange(preset, now)
      : range

  const rawStart = effectiveRange.start
  const rawEnd = effectiveRange.end
  if (!rawStart && !rawEnd) return null

  const startCandidate = rawStart && !isNaN(rawStart.getTime()) ? rawStart : rawEnd!
  const endCandidate = rawEnd && !isNaN(rawEnd.getTime()) ? rawEnd : rawStart!

  let normStart = new Date(
    startCandidate.getFullYear(),
    startCandidate.getMonth(),
    startCandidate.getDate(),
    0,
    0,
    0,
    0
  )
  let normEnd = new Date(
    endCandidate.getFullYear(),
    endCandidate.getMonth(),
    endCandidate.getDate(),
    23,
    59,
    59,
    999
  )

  if (normStart.getTime() > normEnd.getTime()) {
    normStart = new Date(
      endCandidate.getFullYear(),
      endCandidate.getMonth(),
      endCandidate.getDate(),
      0,
      0,
      0,
      0
    )
    normEnd = new Date(
      startCandidate.getFullYear(),
      startCandidate.getMonth(),
      startCandidate.getDate(),
      23,
      59,
      59,
      999
    )
  }

  return {
    fromIso: normStart.toISOString(),
    toIso: normEnd.toISOString(),
    fromYMD: formatLocalDateToYMD(normStart),
    toYMD: formatLocalDateToYMD(normEnd),
    isTimestampRange: false,
  }
}

/**
 * Resolves server query date bounds into UTC ISO strings, honoring local timezone boundaries
 * instead of assuming UTC midnight.
 */
export const resolveQueryIsoBounds = (
  input?: QueryDateRangeInput | null
): { fromIso?: string; toIso?: string } => {
  if (!input) return {}
  let fromIso = input.fromIso
  let toIso = input.toIso

  if (!fromIso && input.from) {
    const parsedFrom = ymdToLocalStart(input.from)
    fromIso = parsedFrom ? parsedFrom.toISOString() : new Date(input.from).toISOString()
  }
  if (!toIso && input.to) {
    const parsedTo = ymdToLocalEnd(input.to)
    toIso = parsedTo ? parsedTo.toISOString() : new Date(input.to).toISOString()
  }

  return { fromIso, toIso }
}

/**
 * Checks whether a raw date/timestamp falls inside the provided DateRange.
 */
export const matchesDateRange = (
  rawDate: string | Date | null | undefined,
  range: DateRange | null | undefined,
  now: Date = new Date()
): boolean => {
  const bounds = resolveDateRangeBounds(range, now)
  if (!bounds) return true
  if (!rawDate) return false

  const isDateOnlyString = typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate.trim())
  const itemYMD = toBusinessDateYMD(rawDate)

  if (bounds.isTimestampRange && !isDateOnlyString) {
    const itemMs = toSortableTimestamp(rawDate)
    if (!itemMs) return false
    const fromMs = new Date(bounds.fromIso).getTime()
    const toMs = new Date(bounds.toIso).getTime()
    return itemMs >= fromMs && itemMs <= toMs
  }

  if (!itemYMD) return false
  if (bounds.fromYMD && itemYMD < bounds.fromYMD) return false
  if (bounds.toYMD && itemYMD > bounds.toYMD) return false
  return true
}

const formatShortDay = (d: Date): string => `${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`

/**
 * Formats a DateRange into a concise human-readable label for toolbars, KPIs, and filter pills.
 */
export const formatDateRangeLabel = (range: DateRange | null | undefined): string => {
  if (!range || !range.presetKey || range.presetKey === 'all') {
    if (!range?.start && !range?.end) return 'All Records'
  }

  const presetLabels: Record<string, string> = {
    all: 'All Records',
    today: 'Today',
    yesterday: 'Yesterday',
    '30m': 'Last 30 minutes',
    '1h': 'Last 1 hour',
    '6h': 'Last 6 hours',
    '12h': 'Last 12 hours',
    '24h': 'Last 24 hours',
    '7d': 'Last 7 days',
    '7days': 'Last 7 days',
    '30d': 'Last 30 days',
    '30days': 'Last 30 days',
    month: 'This Month',
  }

  if (range?.presetKey && range.presetKey !== 'custom' && presetLabels[range.presetKey]) {
    return presetLabels[range.presetKey]
  }

  if (range?.start && range?.end) {
    const sameDay = formatLocalDateToYMD(range.start) === formatLocalDateToYMD(range.end)
    if (sameDay) {
      return `${formatShortDay(range.start)} ${range.start.getFullYear()}`
    }
    return `${formatShortDay(range.start)} – ${formatShortDay(range.end)} ${range.end.getFullYear()}`
  }

  if (range?.start) {
    return `From ${formatShortDay(range.start)} ${range.start.getFullYear()}`
  }
  if (range?.end) {
    return `Until ${formatShortDay(range.end)} ${range.end.getFullYear()}`
  }

  return 'All Records'
}
