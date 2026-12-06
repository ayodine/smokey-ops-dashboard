import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createPresetDateRange,
  formatDateRangeLabel,
  matchesDateRange,
  resolveDateRangeBounds,
} from './dateFilterUtils.ts'

test('resolveDateRangeBounds returns null for All Records and exact bounds for day presets and rolling ranges', () => {
  const fixedNow = new Date(2026, 11, 4, 15, 30, 0, 0)

  assert.equal(resolveDateRangeBounds({ start: null, end: null, presetKey: 'all' }, fixedNow), null)

  const todayBounds = resolveDateRangeBounds(createPresetDateRange('today', fixedNow), fixedNow)
  assert.ok(todayBounds)
  assert.equal(todayBounds.fromYMD, '2026-12-04')
  assert.equal(todayBounds.toYMD, '2026-12-04')
  assert.equal(todayBounds.isTimestampRange, false)

  const yesterdayBounds = resolveDateRangeBounds(createPresetDateRange('yesterday', fixedNow), fixedNow)
  assert.ok(yesterdayBounds)
  assert.equal(yesterdayBounds.fromYMD, '2026-12-03')
  assert.equal(yesterdayBounds.toYMD, '2026-12-03')
  assert.equal(yesterdayBounds.isTimestampRange, false)

  const rolling24h = resolveDateRangeBounds(createPresetDateRange('24h', fixedNow), fixedNow)
  assert.ok(rolling24h)
  assert.equal(rolling24h.isTimestampRange, true)
  assert.equal(
    new Date(rolling24h.toIso).getTime() - new Date(rolling24h.fromIso).getTime(),
    24 * 60 * 60 * 1000
  )
})

test('formatDateRangeLabel produces accurate human labels for presets, single days, and custom ranges', () => {
  const fixedNow = new Date(2026, 11, 4, 10, 0, 0, 0)

  assert.equal(formatDateRangeLabel(null), 'All Records')
  assert.equal(formatDateRangeLabel({ start: null, end: null, presetKey: 'all' }), 'All Records')
  assert.equal(formatDateRangeLabel(createPresetDateRange('today', fixedNow)), 'Today')
  assert.equal(formatDateRangeLabel(createPresetDateRange('yesterday', fixedNow)), 'Yesterday')
  assert.equal(formatDateRangeLabel(createPresetDateRange('7d', fixedNow)), 'Last 7 days')

  const singleDay = {
    start: new Date(2026, 11, 3, 0, 0, 0, 0),
    end: new Date(2026, 11, 3, 23, 59, 59, 999),
    presetKey: 'custom',
  }
  assert.equal(formatDateRangeLabel(singleDay), '3 Dec 2026')

  const multiDay = {
    start: new Date(2026, 11, 1, 0, 0, 0, 0),
    end: new Date(2026, 11, 3, 23, 59, 59, 999),
    presetKey: 'custom',
  }
  assert.equal(formatDateRangeLabel(multiDay), '1 Dec – 3 Dec 2026')
})

test('matchesDateRange evaluates calendar bounds, date-only strings, and rolling 24h windows', () => {
  const fixedNow = new Date(2026, 11, 4, 15, 30, 0, 0)
  const yesterday = createPresetDateRange('yesterday', fixedNow)
  const rolling24h = createPresetDateRange('24h', fixedNow)

  assert.equal(matchesDateRange('2026-12-03', yesterday, fixedNow), true)
  assert.equal(matchesDateRange('2026-12-04', yesterday, fixedNow), false)
  assert.equal(matchesDateRange('2026-12-03T18:00:00Z', rolling24h, fixedNow), true)
  assert.equal(matchesDateRange('2026-12-01T12:00:00Z', rolling24h, fixedNow), false)
})
