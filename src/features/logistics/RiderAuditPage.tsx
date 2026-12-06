import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useSmokeyOps, readLocalCache } from '@/context/SmokeyOpsContext'
import { supabase } from '@/lib/supabase'
import { CompactRiderTrip, RiderPayout } from '@/lib/smokeyData'
import { formatNaira, cn } from '@/lib/utils'
import {
  mergeRiderAuditTrips,
  filterAndSortRiderTrips,
  computeRiderAuditMetrics,
  matchesTripSearch,
  type KnownDeliveryArea,
  type RiderAuditTrip,
  type TripStatusFilter,
} from '@/lib/riderAuditMetrics'
import { type DateRange } from '@/lib/dateFilterUtils'
import { PageHeader } from '@/components/ui/PageHeader'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { DataTable, type ColumnDef } from '@/components/ui/DataTable'
import { StatusBadge } from '@/components/ui/Badge'
import { KumoTabs } from '@/components/ui/Tabs'
import { ResizableKpiCard, useResizableCards } from '@/components/ui/ResizableKpiCard'
import { InteractiveTrendlineChart } from '@/features/overview/CloudflareAnalyticsSection'
import {
  ArrowLeft,
  Award,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  DollarSign,
  MapPin,
  Package,
  RefreshCw,
  Timer,
  X,
} from 'lucide-react'

const AUDIT_ORDER_COLUMNS = [
  'id',
  'customer_name',
  'customer_phone',
  'delivery_address',
  'delivery_zone',
  'total',
  'delivery_fee',
  'base_delivery_fee',
  'status',
  'delivery_status',
  'payment_method',
  'payment_channel',
  'rider_name',
  'rider_id',
  'rider_type',
  'notes',
  'created_at',
  'packaged_at',
  'pickup_at',
  'delivered_at',
  'order_items(id, name, qty, price)',
].join(',')

function formatDateTimeDisplay(raw?: string | null): { date: string; time: string } {
  if (!raw) return { date: '—', time: '' }
  const d = new Date(raw)
  if (isNaN(d.getTime())) {
    return { date: String(raw).split('T')[0] || '—', time: '' }
  }
  return {
    date: d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }),
    time: String(raw).includes('T')
      ? d.toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit', hour12: true })
      : '',
  }
}

export const RiderAuditPage: React.FC = () => {
  const navigate = useNavigate()
  const { riderId: paramRiderId } = useParams<{ riderId?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const queryRiderId = searchParams.get('rider')

  const { riders, logisticsDeliveries } = useSmokeyOps()

  const activeRiderParam = paramRiderId || queryRiderId || 'all'
  const isolatedRider: RiderPayout | null = useMemo(() => {
    if (!activeRiderParam || activeRiderParam === 'all') return null
    const numId = Number(activeRiderParam)
    if (Number.isFinite(numId) && numId > 0) {
      return riders.find(r => Number(r.rider_user_id) === numId) || null
    }
    const lower = activeRiderParam.toLowerCase().trim()
    return riders.find(r => r.rider_name.toLowerCase().trim() === lower) || null
  }, [activeRiderParam, riders])

  const isolatedRiderId = isolatedRider
    ? isolatedRider.rider_user_id
    : activeRiderParam !== 'all'
      ? activeRiderParam
      : 'all'

  // Resizable KPI cards (matches Home Overview Analytics)
  const {
    cardSizes,
    resizingId,
    registerCardRef,
    handleResizeStart,
    handleResetSize,
    handleResetAll,
    hasCustomSizes,
  } = useResizableCards('ops_rider_audit_kpi_sizes')

  // Unified filter & sort state (synchronized with DataTable)
  const [dateRange, setDateRange] = useState<DateRange>({ start: null, end: null, presetKey: 'all' })
  const [statusFilter, setStatusFilter] = useState<TripStatusFilter>('all')
  const [locationFilter, setLocationFilter] = useState<string>('all')
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [sortKey, setSortKey] = useState<string>('effective_date')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc')
  const [currentPage, setCurrentPage] = useState<number>(1)
  const [itemsPerPage, setItemsPerPage] = useState<number>(10)
  const [showMoreMetrics, setShowMoreMetrics] = useState<boolean>(false)
  const [selectedTrip, setSelectedTrip] = useState<RiderAuditTrip | null>(null)

  // Remote DB state
  const [knownAreas, setKnownAreas] = useState<KnownDeliveryArea[]>([])
  const [dbOrders, setDbOrders] = useState<any[]>([])
  const [isLoadingRemote, setIsLoadingRemote] = useState<boolean>(false)

  const handleSelectRiderIsolation = useCallback(
    (nextVal: string | number) => {
      const nextStr = String(nextVal || 'all')
      setLocationFilter('all')
      setSearchQuery('')
      setCurrentPage(1)
      setSelectedTrip(null)
      if (paramRiderId) {
        if (nextStr === 'all') {
          navigate('/logistics/riders/audit', { replace: true })
        } else {
          navigate(`/logistics/riders/audit?rider=${encodeURIComponent(nextStr)}`, { replace: true })
        }
        return
      }
      if (nextStr === 'all') {
        setSearchParams({}, { replace: true })
      } else {
        setSearchParams({ rider: nextStr }, { replace: true })
      }
    },
    [navigate, paramRiderId, setSearchParams]
  )

  const fetchAuditDatabaseRecords = useCallback(async () => {
    setIsLoadingRemote(true)
    try {
      if (knownAreas.length === 0) {
        const { data: areasData } = await supabase
          .from('delivery_areas')
          .select('id, name, aliases, delivery_zones(name)')
        if (Array.isArray(areasData) && areasData.length > 0) {
          setKnownAreas(
            areasData.map((row: any) => {
              const zoneObj = Array.isArray(row.delivery_zones) ? row.delivery_zones[0] : row.delivery_zones
              return {
                name: String(row.name || '').trim(),
                aliases: Array.isArray(row.aliases) ? row.aliases : [],
                zone_name: zoneObj?.name || null,
              }
            })
          )
        }
      }

      let allRows: any[] = []
      const PAGE_SIZE = 1000
      const maxPages = isolatedRider ? 5 : 2

      for (let page = 0; page < maxPages; page++) {
        let query = supabase
          .from('orders')
          .select(AUDIT_ORDER_COLUMNS)
          .is('deleted_at', null)
          .neq('status', 'pending_payment')
          .order('created_at', { ascending: false })
          .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)

        if (isolatedRider) {
          const safeName = isolatedRider.rider_name.replace(/[,()]/g, ' ').trim()
          const orParts = [`rider_id.eq.${isolatedRider.rider_user_id}`]
          if (safeName) {
            orParts.push(`rider_name.ilike.%${safeName}%`)
          }
          query = query.or(orParts.join(','))
        } else {
          query = query.or('rider_type.eq.internal,rider_id.not.is.null')
        }

        const { data, error } = await query
        if (error) {
          console.warn('[RiderAuditPage] Order query warning:', error.message)
          break
        }
        if (!Array.isArray(data) || data.length === 0) break
        allRows = allRows.concat(data)
        if (data.length < PAGE_SIZE) break
      }

      setDbOrders(allRows)
    } catch (err) {
      console.warn('[RiderAuditPage] Failed to fetch remote rider audit data:', err)
    } finally {
      setIsLoadingRemote(false)
    }
  }, [isolatedRider, knownAreas.length])

  useEffect(() => {
    let active = true
    const run = async () => {
      if (active) await fetchAuditDatabaseRecords()
    }
    void run()
    return () => {
      active = false
    }
  }, [fetchAuditDatabaseRecords])

  useEffect(() => {
    if (!selectedTrip) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedTrip(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedTrip])

  const allMergedTrips = useMemo(() => {
    const ledgerTrips =
      readLocalCache<Record<string, CompactRiderTrip>>('smokey_app_setting_v4_rider_trip_ledger') ||
      readLocalCache<Record<string, CompactRiderTrip>>('smokey_live_cache_v4_rider_trip_ledger') ||
      {}
    return mergeRiderAuditTrips({
      dbOrders,
      ledgerTrips,
      liveDeliveries: logisticsDeliveries,
      riders,
      knownAreas,
    })
  }, [dbOrders, logisticsDeliveries, riders, knownAreas])

  const statusBaseTrips = useMemo(() => {
    return filterAndSortRiderTrips(allMergedTrips, {
      isolatedRiderId,
      isolatedRiderName: isolatedRider?.rider_name || null,
      dateRange,
      statusFilter: 'all',
      locationFilter,
      searchQuery,
      sortKey,
      sortDirection,
    })
  }, [allMergedTrips, isolatedRiderId, isolatedRider?.rider_name, dateRange, locationFilter, searchQuery, sortKey, sortDirection])

  const statusTabCounts = useMemo(() => {
    return {
      all: statusBaseTrips.length,
      delivered: statusBaseTrips.filter(t => t.normalized_status === 'delivered').length,
      in_transit: statusBaseTrips.filter(t => t.normalized_status === 'in_transit').length,
      failed_cancelled: statusBaseTrips.filter(t => t.normalized_status === 'failed' || t.normalized_status === 'cancelled').length,
    }
  }, [statusBaseTrips])

  const locationOptions = useMemo(() => {
    const baseForLocations = filterAndSortRiderTrips(allMergedTrips, {
      isolatedRiderId,
      isolatedRiderName: isolatedRider?.rider_name || null,
      dateRange,
      statusFilter: 'all',
      locationFilter: 'all',
      searchQuery: '',
      sortKey,
      sortDirection,
    })
    const counts = new Map<string, number>()
    baseForLocations.forEach(t => {
      const loc = t.location || 'Unspecified'
      counts.set(loc, (counts.get(loc) || 0) + 1)
    })
    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    return [
      { value: 'all', label: 'All Locations' },
      ...sorted.map(([loc, count]) => ({
        value: loc,
        label: `${loc} (${count})`,
      })),
    ]
  }, [allMergedTrips, isolatedRiderId, isolatedRider?.rider_name, dateRange, sortKey, sortDirection])

  const filteredSortedTrips = useMemo(() => {
    return filterAndSortRiderTrips(allMergedTrips, {
      isolatedRiderId,
      isolatedRiderName: isolatedRider?.rider_name || null,
      dateRange,
      statusFilter,
      locationFilter,
      searchQuery,
      sortKey,
      sortDirection,
    })
  }, [
    allMergedTrips,
    isolatedRiderId,
    isolatedRider?.rider_name,
    dateRange,
    statusFilter,
    locationFilter,
    searchQuery,
    sortKey,
    sortDirection,
  ])

  const totalPages = Math.max(1, Math.ceil(filteredSortedTrips.length / itemsPerPage))
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages)

  const metrics = useMemo(() => computeRiderAuditMetrics(filteredSortedTrips), [filteredSortedTrips])

  const riderSelectOptions = useMemo(() => {
    return [
      {
        value: 'all',
        label: `All In-House Riders (${riders.length})`,
      },
      ...riders.map(r => ({
        value: String(r.rider_user_id),
        label: `${r.rider_name}${r.staff_id ? ` (${r.staff_id})` : ''}`,
      })),
    ]
  }, [riders])

  const tripColumns: ColumnDef<RiderAuditTrip>[] = useMemo(() => {
    const cols: ColumnDef<RiderAuditTrip>[] = [
      {
        key: 'order_ref',
        header: 'Order Ref',
        defaultWidth: 125,
        sortValue: (t) => t.order_ref,
        accessor: (t) => (
          <span className="px-2 py-0.5 bg-kumo-tint text-kumo-strong font-sans font-semibold rounded text-xs border border-kumo-line whitespace-nowrap">
            {t.order_ref}
          </span>
        ),
      },
      {
        key: 'effective_date',
        header: 'Date',
        defaultWidth: 145,
        sortValue: (t) => (t.effective_date ? new Date(t.effective_date).getTime() || 0 : 0),
        accessor: (t) => {
          const { date, time } = formatDateTimeDisplay(t.effective_date)
          return (
            <div className="text-xs whitespace-nowrap">
              <div className="font-medium text-kumo-strong">{date}</div>
              {time && <div className="text-[11px] text-kumo-subtle mt-0.5">{time}</div>}
            </div>
          )
        },
      },
    ]

    if (!isolatedRider) {
      cols.push({
        key: 'rider_name',
        header: 'Rider',
        defaultWidth: 155,
        sortValue: (t) => t.rider_name.toLowerCase(),
        accessor: (t) => (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              handleSelectRiderIsolation(t.rider_user_id ? String(t.rider_user_id) : t.rider_name)
            }}
            title={`Isolate ${t.rider_name}`}
            className="text-xs font-medium text-kumo-strong hover:text-[#c0201f] transition-colors cursor-pointer text-left truncate max-w-full"
          >
            {t.rider_name}
          </button>
        ),
      })
    }

    cols.push(
      {
        key: 'location',
        header: 'Customer & Location',
        defaultWidth: 270,
        sortValue: (t) => t.location.toLowerCase(),
        accessor: (t) => (
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="font-semibold text-kumo-strong truncate">{t.customer_name}</span>
              <span className="text-kumo-subtle">•</span>
              <span className="font-medium text-[#c0201f] dark:text-rose-400 shrink-0">{t.location}</span>
            </div>
            <div className="text-[11px] text-kumo-subtle truncate mt-0.5" title={t.address}>
              {t.address}
            </div>
          </div>
        ),
      },
      {
        key: 'delivery_fee',
        header: 'Trip Fee',
        defaultWidth: 120,
        align: 'right',
        sortValue: (t) => t.delivery_fee,
        accessor: (t) => (
          <div className="text-right">
            <div className="font-mono text-xs font-semibold text-kumo-strong">
              {t.normalized_status === 'cancelled' || t.normalized_status === 'failed'
                ? formatNaira(t.delivery_fee)
                : `+${formatNaira(t.delivery_fee)}`}
            </div>
            {t.order_total > 0 && (
              <div className="text-[11px] text-kumo-subtle font-mono">
                {formatNaira(t.order_total)}
              </div>
            )}
          </div>
        ),
      },
      {
        key: 'normalized_status',
        header: 'Status',
        defaultWidth: 140,
        sortValue: (t) => t.normalized_status,
        accessor: (t) => (
          <div className="flex items-center gap-2">
            <StatusBadge
              status={
                t.normalized_status === 'delivered'
                  ? 'DELIVERED'
                  : t.normalized_status === 'cancelled'
                    ? 'CANCELLED'
                    : t.normalized_status === 'failed'
                      ? 'DELIVERY_FAILED'
                      : 'IN_TRANSIT'
              }
              label={t.normalized_status.replace('_', ' ')}
              size="sm"
            />
            {t.normalized_status === 'delivered' && t.transit_minutes !== null && (
              <span className="text-[11px] font-mono text-kumo-subtle">{t.transit_minutes}m</span>
            )}
          </div>
        ),
      }
    )

    return cols
  }, [isolatedRider, handleSelectRiderIsolation])

  const exportFilename = isolatedRider
    ? `smokey-rider-audit-${isolatedRider.rider_name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
    : 'smokey-inhouse-fleet-audit'

  return (
    <div className="space-y-5 font-sans pb-8">
      {/* 1. CLEAN HEADER ROW */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => navigate('/logistics/riders')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-kumo-subtle hover:text-kumo-strong transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>In-House Riders</span>
        </button>

        <PageHeader
          title={
            <div className="flex items-center gap-2.5 flex-wrap">
              <span>{isolatedRider ? isolatedRider.rider_name : 'Rider Audit'}</span>
              {isolatedRider && (
                <button
                  type="button"
                  onClick={() => handleSelectRiderIsolation('all')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-kumo-tint hover:bg-kumo-control text-kumo-subtle hover:text-kumo-strong border border-kumo-line transition-colors cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  Clear isolation
                </button>
              )}
            </div>
          }
          subtitle={
            isolatedRider
              ? [
                  isolatedRider.staff_id,
                  isolatedRider.phone,
                  isolatedRider.vehicle_type || 'Motorcycle',
                  `${(isolatedRider.rating ?? 5.0).toFixed(1)} ★`,
                  `Pending ${formatNaira(isolatedRider.pending_payout || 0)}`,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : 'Trips, delivery locations, and performance across all in-house riders'
          }
          actions={
            <div className="flex items-center gap-2 flex-wrap">
              <div className="w-60 sm:w-64">
                <Select
                  searchable
                  size="md"
                  value={isolatedRider ? String(isolatedRider.rider_user_id) : 'all'}
                  options={riderSelectOptions}
                  onValueChange={handleSelectRiderIsolation}
                  placeholder="Isolate rider..."
                  buttonClassName="h-10"
                />
              </div>

              {hasCustomSizes && (
                <Button variant="tertiary" size="sm" onClick={handleResetAll}>
                  Reset sizes
                </Button>
              )}

              <button
                type="button"
                onClick={fetchAuditDatabaseRecords}
                disabled={isLoadingRemote}
                title="Refresh trips"
                className="w-10 h-10 rounded-lg border border-kumo-line bg-kumo-base flex items-center justify-center text-kumo-subtle hover:text-kumo-strong hover:bg-kumo-tint transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={cn('w-4 h-4', isLoadingRemote && 'animate-spin')} />
              </button>
            </div>
          }
        />
      </div>

      {/* 2. CLEAN 4-CARD RESIZABLE KPI ROW */}
      <div className="space-y-3">
        <div className="flex flex-wrap gap-4">
          <ResizableKpiCard
            id="kpi-delivered"
            title="Orders Delivered"
            icon={<CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
            value={metrics.deliveredCount.toLocaleString()}
            subValue={`${metrics.successRatePct}% success · ${metrics.totalTrips} total trips`}
            cardRef={registerCardRef('kpi-delivered')}
            size={cardSizes['kpi-delivered']}
            isResizing={resizingId === 'kpi-delivered'}
            onResizeStart={handleResizeStart}
            onResetSize={handleResetSize}
          >
            <InteractiveTrendlineChart
              id="audit-delivered"
              points={metrics.trendSeries.deliveredSeries}
              maxVal={Math.max(...metrics.trendSeries.deliveredSeries, 1)}
              viewBoxWidth={240}
              viewBoxHeight={54}
              strokeColor="#16a34a"
              metricLabel="Delivered"
              formatValue={(v) => `${v} delivered`}
              getPointLabel={(idx) => metrics.trendSeries.bucketLabels[idx] || `#${idx + 1}`}
            />
          </ResizableKpiCard>

          <ResizableKpiCard
            id="kpi-failed-cancelled"
            title="Failed / Cancelled"
            icon={<Ban className="w-3.5 h-3.5 text-rose-600" />}
            value={metrics.failedOrCancelledCount.toLocaleString()}
            subValue={`${metrics.failedCount} failed · ${metrics.cancelledCount} cancelled`}
            onClick={() => {
              setStatusFilter(prev => (prev === 'failed_cancelled' ? 'all' : 'failed_cancelled'))
              setCurrentPage(1)
            }}
            cardRef={registerCardRef('kpi-failed-cancelled')}
            size={cardSizes['kpi-failed-cancelled']}
            isResizing={resizingId === 'kpi-failed-cancelled'}
            onResizeStart={handleResizeStart}
            onResetSize={handleResetSize}
          >
            <InteractiveTrendlineChart
              id="audit-failed"
              points={metrics.trendSeries.failedCancelledSeries}
              maxVal={Math.max(...metrics.trendSeries.failedCancelledSeries, 1)}
              viewBoxWidth={240}
              viewBoxHeight={54}
              strokeColor="#e11d48"
              metricLabel="Failed / Cancelled"
              formatValue={(v) => `${v} unsuccessful`}
              getPointLabel={(idx) => metrics.trendSeries.bucketLabels[idx] || `#${idx + 1}`}
            />
          </ResizableKpiCard>

          <ResizableKpiCard
            id="kpi-locations"
            title="Locations"
            icon={<MapPin className="w-3.5 h-3.5 text-[#0051c3]" />}
            value={metrics.uniqueLocationsCount.toLocaleString()}
            subValue={`${metrics.avgTripsPerLocation} avg trips / location`}
            cardRef={registerCardRef('kpi-locations')}
            size={cardSizes['kpi-locations']}
            isResizing={resizingId === 'kpi-locations'}
            onResizeStart={handleResizeStart}
            onResetSize={handleResetSize}
          >
            <div className="w-full space-y-1.5">
              {metrics.topLocations.slice(0, 3).map((loc) => (
                <div key={loc.name} className="flex items-center justify-between text-xs">
                  <span className="text-kumo-strong truncate pr-2">{loc.name}</span>
                  <span className="font-mono text-kumo-subtle shrink-0">{loc.count}</span>
                </div>
              ))}
              {metrics.topLocations.length === 0 && (
                <div className="text-xs text-kumo-subtle">No locations</div>
              )}
            </div>
          </ResizableKpiCard>

          <ResizableKpiCard
            id="kpi-top-location"
            title="Top Location"
            icon={<Award className="w-3.5 h-3.5 text-amber-500" />}
            value={metrics.topLocation ? metrics.topLocation.name : '—'}
            subValue={
              metrics.topLocation
                ? `${metrics.topLocation.count} trips · ${metrics.topLocation.sharePct}% share`
                : 'No trips in filter'
            }
            cardRef={registerCardRef('kpi-top-location')}
            size={cardSizes['kpi-top-location']}
            isResizing={resizingId === 'kpi-top-location'}
            onResizeStart={handleResizeStart}
            onResetSize={handleResetSize}
          >
            <div className="w-full space-y-2">
              {metrics.topLocations.slice(0, 3).map(loc => (
                <button
                  key={loc.name}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setLocationFilter(prev => (prev === loc.name ? 'all' : loc.name))
                    setCurrentPage(1)
                  }}
                  className="w-full text-left group/bar cursor-pointer"
                >
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="text-kumo-strong group-hover/bar:text-[#c0201f] truncate pr-2">
                      {loc.name}
                    </span>
                    <span className="font-mono text-kumo-subtle shrink-0">{loc.sharePct}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#f4f4f5] dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#c0201f] transition-all duration-300"
                      style={{ width: `${Math.max(8, loc.sharePct)}%` }}
                    />
                  </div>
                </button>
              ))}
              {metrics.topLocations.length === 0 && (
                <div className="text-xs text-kumo-subtle">No ranking yet</div>
              )}
            </div>
          </ResizableKpiCard>
        </div>

        {/* Optional Extra Resizable Metrics (Collapsed by default to keep UI clean) */}
        {showMoreMetrics && (
          <div className="flex flex-wrap gap-4">
            <ResizableKpiCard
              id="kpi-earnings"
              title="Trip Earnings"
              icon={<DollarSign className="w-3.5 h-3.5 text-emerald-600" />}
              value={formatNaira(metrics.totalTripEarnings)}
              subValue={`Avg ${formatNaira(metrics.avgTripFee)}/trip · ${formatNaira(metrics.totalOrderValueDelivered)} order value`}
              defaultFlexBasis="1 1 calc(50% - 8px)"
              cardRef={registerCardRef('kpi-earnings')}
              size={cardSizes['kpi-earnings']}
              isResizing={resizingId === 'kpi-earnings'}
              onResizeStart={handleResizeStart}
              onResetSize={handleResetSize}
            >
              <InteractiveTrendlineChart
                id="audit-earnings"
                points={metrics.trendSeries.earningsSeries}
                maxVal={Math.max(...metrics.trendSeries.earningsSeries, 1)}
                viewBoxWidth={360}
                viewBoxHeight={54}
                strokeColor="#16a34a"
                metricLabel="Trip Fees"
                formatValue={(v) => formatNaira(v)}
                getPointLabel={(idx) => metrics.trendSeries.bucketLabels[idx] || `#${idx + 1}`}
              />
            </ResizableKpiCard>

            <ResizableKpiCard
              id="kpi-sla"
              title="On-Time SLA"
              icon={<Timer className="w-3.5 h-3.5 text-[#0051c3]" />}
              value={`${metrics.onTimeRatePct}%`}
              subValue={`${metrics.avgTransitMinutes}m avg transit · ${metrics.lateDeliveriesCount} late (>45m)`}
              defaultFlexBasis="1 1 calc(50% - 8px)"
              cardRef={registerCardRef('kpi-sla')}
              size={cardSizes['kpi-sla']}
              isResizing={resizingId === 'kpi-sla'}
              onResizeStart={handleResizeStart}
              onResetSize={handleResetSize}
            >
              <InteractiveTrendlineChart
                id="audit-transit"
                points={metrics.trendSeries.transitSeries}
                maxVal={Math.max(...metrics.trendSeries.transitSeries, 45)}
                viewBoxWidth={360}
                viewBoxHeight={54}
                strokeColor="#0051c3"
                metricLabel="Avg Transit"
                formatValue={(v) => `${v} mins`}
                getPointLabel={(idx) => metrics.trendSeries.bucketLabels[idx] || `#${idx + 1}`}
              />
            </ResizableKpiCard>
          </div>
        )}

        <div>
          <button
            type="button"
            onClick={() => setShowMoreMetrics(prev => !prev)}
            className="inline-flex items-center gap-1 text-xs font-medium text-kumo-subtle hover:text-kumo-strong transition-colors cursor-pointer"
          >
            {showMoreMetrics ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Hide earnings & SLA metrics</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Show earnings & SLA metrics</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 3. CLEAN STATUS TABS + SINGLE DATATABLE */}
      <div className="space-y-3">
        <div className="max-w-full overflow-x-auto [scrollbar-width:none]">
          <KumoTabs
            activeTab={statusFilter}
            onChange={(val) => {
              setStatusFilter(val as TripStatusFilter)
              setCurrentPage(1)
            }}
            size="sm"
            tabs={[
              { id: 'all', label: 'All Trips', badge: statusTabCounts.all },
              { id: 'delivered', label: 'Delivered', badge: statusTabCounts.delivered },
              { id: 'in_transit', label: 'In Transit', badge: statusTabCounts.in_transit },
              { id: 'failed_cancelled', label: 'Failed / Cancelled', badge: statusTabCounts.failed_cancelled },
            ]}
          />
        </div>

        <DataTable
          key={isolatedRider ? `audit-${isolatedRider.rider_user_id}` : 'audit-fleet'}
          tableId={isolatedRider ? `rider_audit_trips_${isolatedRider.rider_user_id}` : 'rider_audit_trips_fleet'}
          data={filteredSortedTrips}
          columns={tripColumns}
          keyExtractor={(t) => `${t.order_ref}_${t.rider_user_id || t.rider_name}`}
          searchable={true}
          searchPlaceholder="Search order ref, customer, location..."
          searchFilter={matchesTripSearch}
          onSearchChange={(q) => {
            setSearchQuery(q)
            setCurrentPage(1)
          }}
          filterCategories={[
            {
              name: 'Location',
              key: 'location',
              options: locationOptions,
              activeValue: locationFilter,
              onChange: (val) => {
                setLocationFilter(val)
                setCurrentPage(1)
              },
            },
          ]}
          enableDateFilter={true}
          dateRange={dateRange}
          onDateRangeChange={(nextRange) => {
            setDateRange(nextRange)
            setCurrentPage(1)
          }}
          externalDateFilter={true}
          enableRowSelection={false}
          sortKey={sortKey}
          sortDirection={sortDirection}
          onSortChange={(nextKey, nextDir) => {
            setSortKey(nextKey || 'effective_date')
            setSortDirection(nextDir)
            setCurrentPage(1)
          }}
          currentPage={safeCurrentPage}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          onItemsPerPageChange={(nextSize) => {
            setItemsPerPage(nextSize)
            setCurrentPage(1)
          }}
          exportFilename={exportFilename}
          isLoading={isLoadingRemote && filteredSortedTrips.length === 0}
          emptyMessage={
            isolatedRider
              ? `No trips found for ${isolatedRider.rider_name} in this filter.`
              : 'No trips match the selected filters.'
          }
          onRowClick={(trip) => setSelectedTrip(trip)}
        />
      </div>

      {/* SLIDE-OVER TRIP INFO DRAWER */}
      {selectedTrip && (
        <div className="fixed inset-0 z-[110] flex justify-end">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[1px] transition-opacity"
            onClick={() => setSelectedTrip(null)}
          />
          <aside
            role="dialog"
            aria-label={`Trip details for ${selectedTrip.order_ref}`}
            className="relative z-10 w-full max-w-lg h-full bg-white dark:bg-zinc-900 border-l border-kumo-line shadow-2xl flex flex-col font-sans overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-kumo-line flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <ClipboardList className="w-4 h-4 text-[#c0201f] shrink-0" />
                  <h2 className="text-base font-bold text-kumo-strong font-mono">
                    {selectedTrip.order_ref}
                  </h2>
                  <StatusBadge
                    status={
                      selectedTrip.normalized_status === 'delivered'
                        ? 'DELIVERED'
                        : selectedTrip.normalized_status === 'cancelled'
                          ? 'CANCELLED'
                          : selectedTrip.normalized_status === 'failed'
                            ? 'DELIVERY_FAILED'
                            : 'IN_TRANSIT'
                    }
                    label={selectedTrip.normalized_status.replace('_', ' ')}
                    size="sm"
                  />
                </div>
                <p className="text-xs text-kumo-subtle mt-1 truncate">
                  Rider: <strong className="text-kumo-strong">{selectedTrip.rider_name}</strong>
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {!isolatedRider && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      handleSelectRiderIsolation(
                        selectedTrip.rider_user_id ? String(selectedTrip.rider_user_id) : selectedTrip.rider_name
                      )
                    }}
                  >
                    Isolate Rider
                  </Button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedTrip(null)}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-kumo-subtle hover:text-kumo-strong hover:bg-kumo-tint transition-colors cursor-pointer"
                  aria-label="Close trip details"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {/* Customer & Destination */}
              <div className="rounded-xl border border-kumo-line bg-kumo-base p-4 space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-kumo-subtle">
                  Customer & Destination
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <span className="text-kumo-subtle">Customer</span>
                  <span className="col-span-2 font-semibold text-kumo-strong">{selectedTrip.customer_name}</span>
                  <span className="text-kumo-subtle">Phone</span>
                  <span className="col-span-2 font-mono text-kumo-strong">
                    {selectedTrip.customer_phone || '—'}
                  </span>
                  <span className="text-kumo-subtle">Location</span>
                  <span className="col-span-2 font-semibold text-[#c0201f] dark:text-rose-400">
                    {selectedTrip.location}
                  </span>
                  <span className="text-kumo-subtle">Address</span>
                  <span className="col-span-2 text-kumo-strong leading-relaxed">{selectedTrip.address}</span>
                </div>
              </div>

              {/* Trip Timeline */}
              <div className="rounded-xl border border-kumo-line bg-kumo-base p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-kumo-subtle">
                    Trip Timeline
                  </span>
                  {selectedTrip.transit_minutes !== null && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-kumo-strong">
                      <Clock className="w-3 h-3" />
                      {selectedTrip.transit_minutes} mins ({selectedTrip.is_late ? 'Late' : 'On-Time'})
                    </span>
                  )}
                </div>

                <div className="space-y-1.5">
                  {[
                    { label: 'Order Created', ts: selectedTrip.created_at },
                    { label: 'Packaged', ts: selectedTrip.packaged_at },
                    { label: 'Dispatched / Picked Up', ts: selectedTrip.pickup_at || selectedTrip.dispatch_date },
                    {
                      label:
                        selectedTrip.normalized_status === 'delivered'
                          ? 'Delivered'
                          : selectedTrip.normalized_status === 'cancelled'
                            ? 'Cancelled'
                            : selectedTrip.normalized_status === 'failed'
                              ? 'Failed Delivery'
                              : 'Estimated Arrival',
                      ts: selectedTrip.delivered_at,
                    },
                  ].map(step => {
                    const fmtTs = formatDateTimeDisplay(step.ts)
                    return (
                      <div key={step.label} className="flex items-center justify-between py-1 border-b border-kumo-line/50 last:border-b-0">
                        <span className="text-kumo-subtle">{step.label}</span>
                        <span className="font-mono text-kumo-strong">
                          {fmtTs.date !== '—' ? `${fmtTs.date}${fmtTs.time ? ` · ${fmtTs.time}` : ''}` : '—'}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Financial Breakdown */}
              <div className="rounded-xl border border-kumo-line bg-kumo-base p-4 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-kumo-subtle">
                  Fees & Order Value
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-kumo-subtle">Order Total</span>
                  <span className="font-mono font-semibold text-kumo-strong">
                    {formatNaira(selectedTrip.order_total)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-kumo-subtle">Payment Method</span>
                  <span className="text-kumo-strong capitalize">{selectedTrip.payment_method || 'Paystack'}</span>
                </div>
                <div className="flex items-center justify-between pt-1.5 border-t border-kumo-line">
                  <span className="font-semibold text-kumo-strong">Rider Trip Fee</span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {formatNaira(selectedTrip.delivery_fee)}
                  </span>
                </div>
              </div>

              {/* Items Ordered */}
              <div className="rounded-xl border border-kumo-line bg-kumo-base p-4 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-kumo-subtle">
                  <Package className="w-3.5 h-3.5" />
                  <span>Items</span>
                </div>
                {selectedTrip.items.length > 0 ? (
                  <div className="space-y-1.5">
                    {selectedTrip.items.map((item, i) => (
                      <div key={i} className="flex items-center justify-between py-1 border-b border-kumo-line/40 last:border-b-0">
                        <span className="text-kumo-strong">
                          {item.qty}× {item.name}
                        </span>
                        {item.price > 0 && (
                          <span className="font-mono text-kumo-subtle">
                            {formatNaira(item.price * item.qty)}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-kumo-subtle">{selectedTrip.items_summary || 'Item breakdown unavailable.'}</p>
                )}
              </div>

              {(selectedTrip.decline_reason || selectedTrip.notes) && (
                <div className="rounded-xl border border-kumo-line bg-kumo-base p-4 space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-kumo-subtle">
                    {selectedTrip.decline_reason ? 'Failure / Return Reason' : 'Notes'}
                  </div>
                  {selectedTrip.decline_reason && (
                    <p className="text-rose-700 dark:text-rose-300 font-medium">{selectedTrip.decline_reason}</p>
                  )}
                  {selectedTrip.notes && <p className="text-kumo-subtle leading-relaxed">{selectedTrip.notes}</p>}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}

export default RiderAuditPage
