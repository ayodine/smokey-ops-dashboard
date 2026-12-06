import React, { useState, useMemo, useEffect, useCallback } from 'react'
import { useSmokeyOps, isRenderableEvidenceUrl } from '@/context/SmokeyOpsContext'
import { ThirdPartyWeeklySummary, LogisticsDelivery } from '@/lib/smokeyData'
import { getCanonicalOrderRef } from '@/lib/orderCanonical'
import { toSortableTimestamp } from '@/lib/dateFilterUtils'
import {
  getThirdPartyAuditDate,
  filterThirdPartyDeliveriesByDateRange,
  computeThirdPartyMetrics,
  buildThirdPartyWeeklySummaries,
} from '@/lib/thirdPartyMetrics'
import { MetricCard } from '@/components/ui/MetricCard'
import { DataTable, ColumnDef } from '@/components/ui/DataTable'
import { OrderLocationBanner } from '@/components/ui/OrderLocationBanner'
import { StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { TableActionButton } from '@/components/ui/TableActionButton'
import { PageHeader } from '@/components/ui/PageHeader'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { KumoTabs } from '@/components/ui/Tabs'
import { type DateRange } from '@/components/ui/DateRangePicker'
import { formatNaira, formatDate, cleanOrderNotes, cn } from '@/lib/utils'
import { openImageSafe, downloadImage } from '@/lib/imageUtils'
import {
  countMatchingOrderSearchRows,
  useOrderSearchRedirect,
  useSyncedOrderSearchParam,
} from '@/hooks/useOrderSearchRedirect'
import { 
  Building, 
  TrendingDown, 
  TrendingUp, 
  DollarSign, 
  Receipt, 
  FileText, 
  Eye, 
  ExternalLink,
  Phone,
  AlertTriangle,
  Scale,
  Download,
  ZoomIn,
  ZoomOut,
  X,
  RefreshCw
} from 'lucide-react'

export const ThirdPartyLogisticsPage: React.FC = () => {
  const {
    thirdPartyDeliveries,
    refreshThirdPartyDeliveries,
    logisticsDeliveries,
    verifyThirdPartyFee,
    hasPermission,
  } = useSmokeyOps()
  const [activeTab, setActiveTab] = useState<'verification' | 'variance'>('verification')
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'flagged'>('all')
  const [dateRange, setDateRange] = useState<DateRange>({ start: null, end: null, presetKey: 'all' })
  const [searchQuery, setSearchQuery] = useSyncedOrderSearchParam()
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [isEvidenceModalOpen, setIsEvidenceModalOpen] = useState(false)
  const [selectedDelivery, setSelectedDelivery] = useState<LogisticsDelivery | null>(null)
  const [verificationNote, setVerificationNote] = useState('')
  const [isLightboxOpen, setIsLightboxOpen] = useState(false)
  const [isImageZoomed, setIsImageZoomed] = useState(false)

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true)
    try {
      await refreshThirdPartyDeliveries()
    } finally {
      setIsRefreshing(false)
    }
  }, [refreshThirdPartyDeliveries])

  useEffect(() => {
    if (!isEvidenceModalOpen) {
      setIsLightboxOpen(false)
      setIsImageZoomed(false)
    }
  }, [isEvidenceModalOpen])

  useEffect(() => {
    refreshThirdPartyDeliveries()
  }, [refreshThirdPartyDeliveries])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isLightboxOpen) {
        setIsLightboxOpen(false)
        setIsImageZoomed(false)
      }
    }
    if (isLightboxOpen) {
      window.addEventListener('keydown', handleKeyDown)
    }
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isLightboxOpen])

  // Merge dedicated full-history 3PL list with any newly dispatched live 3PL orders
  const tpDeliveries = useMemo(() => {
    const map = new Map<string, LogisticsDelivery>()
    for (const d of logisticsDeliveries) {
      if (d.rider_type === 'third_party') {
        const ref = getCanonicalOrderRef(d) || d.order_ref
        map.set(ref, d)
      }
    }
    for (const d of thirdPartyDeliveries) {
      const ref = getCanonicalOrderRef(d) || d.order_ref
      const existing = map.get(ref)
      if (!existing) {
        map.set(ref, d)
      } else {
        map.set(ref, {
          ...existing,
          ...d,
          fee_evidence_path:
            (isRenderableEvidenceUrl(d.fee_evidence_path) ? d.fee_evidence_path : null) ||
            (isRenderableEvidenceUrl(existing.fee_evidence_path) ? existing.fee_evidence_path : null) ||
            null,
          fee_verify_status:
            d.fee_verify_status === 'approved' || d.fee_verify_status === 'flagged'
              ? d.fee_verify_status
              : existing.fee_verify_status === 'approved' || existing.fee_verify_status === 'flagged'
                ? existing.fee_verify_status
                : d.fee_verify_status || existing.fee_verify_status,
        })
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const tsDiff =
        toSortableTimestamp(getThirdPartyAuditDate(b)) -
        toSortableTimestamp(getThirdPartyAuditDate(a))
      if (tsDiff !== 0) return tsDiff
      return Number(b.order_id || b.id || 0) - Number(a.order_id || a.id || 0)
    })
  }, [thirdPartyDeliveries, logisticsDeliveries])

  const dateFilteredDeliveries = useMemo(
    () => filterThirdPartyDeliveriesByDateRange(tpDeliveries, dateRange),
    [tpDeliveries, dateRange]
  )

  const metrics = useMemo(
    () => computeThirdPartyMetrics(dateFilteredDeliveries, dateRange),
    [dateFilteredDeliveries, dateRange]
  )

  // Filtered deliveries based on audit status sub-tabs within the active date range
  const filteredDeliveries = useMemo(() => {
    if (statusFilter === 'all') return dateFilteredDeliveries
    if (statusFilter === 'pending') {
      return dateFilteredDeliveries.filter(
        d => d.fee_verify_status === 'pending' || d.fee_verify_status === 'none'
      )
    }
    return dateFilteredDeliveries.filter(d => d.fee_verify_status === statusFilter)
  }, [dateFilteredDeliveries, statusFilter])

  // Dynamic grouping by local Monday–Sunday calendar week for the selected date range
  const effectiveWeeklySummaries = useMemo(
    () => buildThirdPartyWeeklySummaries(dateFilteredDeliveries),
    [dateFilteredDeliveries]
  )

  const visibleMatchCount = useMemo(
    () => countMatchingOrderSearchRows(filteredDeliveries, searchQuery),
    [filteredDeliveries, searchQuery]
  )

  const {
    resolution: orderRedirectResolution,
    dismiss: dismissOrderRedirect,
  } = useOrderSearchRedirect({
    currentPage: 'third_party',
    searchQuery,
    visibleMatchCount,
    isDateFiltered: metrics.isFiltered,
    currentTab: statusFilter,
    enabled: activeTab === 'verification' && !isRefreshing,
  })

  const handleOpenEvidence = (d: LogisticsDelivery) => {
    setSelectedDelivery(d)
    setVerificationNote('')
    setIsEvidenceModalOpen(true)
  }

  const handleActionVerify = async (status: 'approved' | 'flagged') => {
    if (!selectedDelivery) return
    const ok = await verifyThirdPartyFee(selectedDelivery.order_ref || selectedDelivery.id, status, verificationNote)
    if (ok) {
      setIsEvidenceModalOpen(false)
    }
  }

  // Columns for Weekly Fee Variance
  const weeklyColumns: ColumnDef<ThirdPartyWeeklySummary>[] = [
    {
      key: 'label',
      header: 'Weekly Period',
      accessor: (w) => (
        <div>
          <span className="font-semibold text-kumo-strong font-sans">{w.label}</span>
          <span className="text-[11px] text-kumo-subtle block font-sans">{w.week_start} → {w.week_end}</span>
        </div>
      ),
      sortValue: (w) => w.week_start,
    },
    {
      key: 'delivery_count',
      header: 'Courier Trips',
      accessor: (w) => <span className="font-medium text-kumo-strong font-sans text-xs">{w.delivery_count} trips</span>,
      sortValue: (w) => w.delivery_count,
    },
    {
      key: 'order_fees',
      header: 'Customer Fees',
      accessor: (w) => <span className="text-kumo-strong font-medium font-mono text-xs">{formatNaira(w.order_fees)}</span>,
      sortValue: (w) => w.order_fees,
    },
    {
      key: 'booked_fees',
      header: 'Courier Cost',
      accessor: (w) => <span className="text-kumo-strong font-medium font-mono text-xs">{formatNaira(w.booked_fees)}</span>,
      sortValue: (w) => w.booked_fees,
    },
    {
      key: 'net',
      header: 'Fee Variance',
      accessor: (w) => {
        return (
          <span className="font-semibold text-xs font-mono text-kumo-strong">
            {w.net > 0 ? `+${formatNaira(w.net)}` : formatNaira(w.net)}
          </span>
        )
      },
      sortValue: (w) => w.net,
    },
    {
      key: 'breakdown',
      header: 'Variance Breakdown',
      defaultWidth: 200,
      accessor: (w) => (
        <div className="flex items-center gap-1.5 text-xs font-sans shrink-0">
          <span className="px-1.5 py-0.5 rounded-lg bg-zinc-100 text-zinc-700 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 font-medium whitespace-nowrap shrink-0">
            {w.loss_count} loss
          </span>
          <span className="px-1.5 py-0.5 rounded-lg bg-zinc-100 text-zinc-700 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 font-medium whitespace-nowrap shrink-0">
            {w.gain_count} gain
          </span>
          <span className="px-1.5 py-0.5 rounded-lg bg-zinc-100 text-zinc-600 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700 font-medium whitespace-nowrap shrink-0">
            {w.even_count} even
          </span>
        </div>
      ),
    },
  ]

  // Columns for Courier Deliveries & Fee Verification Engine
  const verificationColumns: ColumnDef<LogisticsDelivery>[] = [
    {
      key: 'order_ref',
      header: 'Order Ref',
      accessor: (d) => (
        <div>
          <span className="font-semibold text-xs text-kumo-strong font-sans">{d.order_ref}</span>
          <span className="text-[11px] text-kumo-subtle block font-sans truncate max-w-[150px]">{d.items_summary}</span>
        </div>
      ),
      sortValue: (d) => d.order_ref,
    },
    {
      key: 'audit_date',
      header: 'Date',
      accessor: (d) => (
        <span className="text-xs text-kumo-subtle font-sans whitespace-nowrap">
          {formatDate(getThirdPartyAuditDate(d))}
        </span>
      ),
      sortValue: (d) => toSortableTimestamp(getThirdPartyAuditDate(d)),
    },
    {
      key: 'customer',
      header: 'Customer & Destination',
      accessor: (d) => (
        <div className="max-w-[220px]">
          <div className="font-medium text-xs text-kumo-strong font-sans truncate">{d.customer_name}</div>
          <div className="text-[11px] text-kumo-subtle font-sans flex items-center gap-1 mt-0.5">
            <Phone className="w-3 h-3 text-kumo-subtle shrink-0" />
            <span>{d.phone}</span>
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-sans truncate mt-0.5" title={d.address}>
            {d.address}
          </div>
        </div>
      ),
      sortValue: (d) => d.customer_name,
    },
    {
      key: 'assigned_rider',
      header: 'Courier Partner',
      accessor: (d) => (
        <div className="space-y-1">
          <div className="font-semibold text-xs text-kumo-strong font-sans">
            {d.assigned_rider || d.third_party_provider || '3PL Courier'}
          </div>
          <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 capitalize">
            {d.status === 'delivered' ? 'Delivered' : d.status.replace('_', ' ')}
          </span>
        </div>
      ),
      sortValue: (d) => d.assigned_rider,
    },
    {
      key: 'fees',
      header: 'Fee Comparison',
      accessor: (d) => {
        const diff = d.delivery_fee - (d.booked_fee || 0)
        const hasSubsidy = diff < 0
        return (
          <div className="space-y-0.5 font-sans text-xs min-w-[140px]">
            <div className="flex items-center justify-between gap-3">
              <span className="text-kumo-subtle text-[11px]">Customer:</span>
              <span className="text-kumo-strong font-mono font-medium">{formatNaira(d.delivery_fee)}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-kumo-subtle text-[11px]">Courier:</span>
              <span className="text-kumo-strong font-mono font-medium">{formatNaira(d.booked_fee || 0)}</span>
            </div>
            <div className="flex items-center justify-between gap-3 pt-0.5 border-t border-kumo-line font-mono font-semibold">
              <span className="font-sans font-normal text-kumo-subtle text-[11px]">Variance:</span>
              <span className={hasSubsidy ? 'text-zinc-900 dark:text-zinc-100 font-bold' : 'text-zinc-900 dark:text-zinc-100'}>
                {hasSubsidy ? `-${formatNaira(Math.abs(diff))}` : `+${formatNaira(diff)}`}
              </span>
            </div>
          </div>
        )
      },
      sortValue: (d) => (d.delivery_fee - (d.booked_fee || 0)),
    },
    {
      key: 'evidence',
      header: 'Waybill Slip',
      accessor: (d) => {
        if (isRenderableEvidenceUrl(d.fee_evidence_path)) {
          return (
            <div className="flex items-center gap-1.5">
              <div className="w-8 h-8 rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 overflow-hidden shrink-0 flex items-center justify-center">
                <img src={d.fee_evidence_path!} alt="Waybill" className="w-full h-full object-cover" />
              </div>
              <span className="text-[11px] font-medium text-kumo-subtle">Attached</span>
            </div>
          )
        }
        return <span className="text-[11px] text-zinc-400 font-sans italic">No receipt</span>
      }
    },
    {
      key: 'fee_verify_status',
      header: 'Status',
      accessor: (d) => {
        const badgeMap = {
          approved: { status: 'active' as const, label: 'approved' },
          flagged: { status: 'flagged' as const, label: 'flagged' },
          pending: { status: 'pending' as const, label: 'pending audit' },
          none: { status: 'pending' as const, label: 'pending receipt' }
        }
        const b = badgeMap[d.fee_verify_status] || { status: 'pending' as const, label: d.fee_verify_status }
        return <StatusBadge status={b.status} label={b.label} />
      },
      sortValue: (d) => d.fee_verify_status,
    },
    {
      key: 'actions',
      header: 'Action',
      defaultWidth: 150,
      accessor: (d) => (
        <div onClick={e => e.stopPropagation()} className="flex items-center gap-1.5 shrink-0">
          {d.fee_verify_status === 'approved' ? (
            <TableActionButton
              variant="secondary"
              icon={<Eye />}
              iconStrokeWidth={2}
              onClick={() => handleOpenEvidence(d)}
            >
              View Invoice
            </TableActionButton>
          ) : d.fee_verify_status === 'flagged' ? (
            <TableActionButton
              variant="warning"
              icon={<AlertTriangle />}
              iconStrokeWidth={2}
              onClick={() => handleOpenEvidence(d)}
            >
              Review Flagged
            </TableActionButton>
          ) : (
            <TableActionButton
              variant="primary"
              icon={<Receipt />}
              iconStrokeWidth={2}
              onClick={() => handleOpenEvidence(d)}
            >
              Audit Invoice
            </TableActionButton>
          )}
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6 font-sans">
      <PageHeader
        title="Third Party Delivery & Invoice Audit"
        subtitle="Monitor delivery charges billed to customers versus actual courier fees invoiced by delivery partners."
        actions={
          <Button
            variant="secondary"
            size="md"
            onClick={() => void handleRefresh()}
            disabled={isRefreshing}
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />}
          >
            {isRefreshing ? 'Refreshing...' : 'Refresh'}
          </Button>
        }
      />

      {/* Reactive KPI Stat Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <MetricCard
          title="Courier Deliveries"
          value={`${metrics.totalDeliveriesCount} trips`}
          description={
            metrics.pendingAuditCount > 0
              ? `${metrics.pendingAuditCount} pending audit${metrics.isFiltered ? ` • ${metrics.periodLabel}` : ''}`
              : metrics.isFiltered
                ? `All invoices settled • ${metrics.periodLabel}`
                : 'All invoices settled'
          }
          icon={<Building className="w-4 h-4 text-zinc-500" />}
        />
        <MetricCard
          title="Customer Delivery Fees"
          value={formatNaira(metrics.totalOrderFees)}
          description={metrics.isFiltered ? `Website / POS • ${metrics.periodLabel}` : 'Collected on website / POS'}
          icon={<DollarSign className="w-4 h-4 text-zinc-500" />}
        />
        <MetricCard
          title="Courier Booked Payouts"
          value={formatNaira(metrics.totalBookedFees)}
          description={metrics.isFiltered ? `Courier invoices • ${metrics.periodLabel}` : 'Invoices billed by couriers'}
          icon={<Receipt className="w-4 h-4 text-zinc-500" />}
        />
        <MetricCard
          title="Fee Variance"
          value={formatNaira(metrics.netVariance)}
          description={
            `${
              metrics.netVariance === 0
                ? 'No fee variance / balanced'
                : metrics.netVariance < 0
                  ? 'Delivery subsidy absorbed'
                  : 'Positive margin realized'
            }${metrics.isFiltered ? ` • ${metrics.periodLabel}` : ''}`
          }
          icon={
            metrics.netVariance === 0 ? (
              <Scale className="w-4 h-4 text-zinc-500" />
            ) : metrics.netVariance < 0 ? (
              <TrendingDown className="w-4 h-4 text-zinc-500" />
            ) : (
              <TrendingUp className="w-4 h-4 text-zinc-500" />
            )
          }
        />
      </div>

      {/* Primary Navigation Tabs */}
      <div className="py-1 max-w-full overflow-x-auto [scrollbar-width:none]">
        <KumoTabs
          activeTab={activeTab}
          onChange={(val: string) => setActiveTab(val as any)}
          tabs={[
            { id: 'verification', label: 'Deliveries', badge: metrics.totalDeliveriesCount },
            { id: 'variance', label: 'Weekly Summary', badge: effectiveWeeklySummaries.length },
          ]}
        />
      </div>

      {/* Active Table */}
      <div>
        {activeTab === 'variance' ? (
          <DataTable
            tableId="third_party_weekly_summary"
            data={effectiveWeeklySummaries}
            columns={weeklyColumns}
            searchable={false}
            enableDateFilter={true}
            dateRange={dateRange}
            onDateRangeChange={setDateRange}
            externalDateFilter={true}
            title="Weekly Fee Summary"
            exportFilename="smokey-3pl-weekly-variance"
            emptyMessage={
              metrics.isFiltered
                ? `No third-party weekly summaries found for ${metrics.periodLabel}.`
                : 'Third-party weekly fee summaries will appear here.'
            }
          />
        ) : (
          <div className="space-y-3">
            {/* Sub-filter KumoTabs matching Kumo design system */}
            <div className="py-1 max-w-full overflow-x-auto [scrollbar-width:none]">
              <KumoTabs
                size="sm"
                activeTab={statusFilter}
                onChange={(val: string) => setStatusFilter(val as any)}
                tabs={[
                  { id: 'all', label: 'All Deliveries', badge: metrics.totalDeliveriesCount },
                  { id: 'pending', label: 'Pending Audit', badge: metrics.pendingAuditCount },
                  { id: 'approved', label: 'Approved', badge: metrics.approvedCount },
                  { id: 'flagged', label: 'Flagged', badge: metrics.flaggedCount },
                ]}
              />
            </div>

            {/* Smart Cross-Page & Same-Page Order Location Hint */}
            <OrderLocationBanner
              resolution={orderRedirectResolution}
              onDismiss={dismissOrderRedirect}
              onSamePageAction={(res) => {
                if (res.samePageHint === 'clear_date_filter') {
                  setDateRange({ start: null, end: null, presetKey: 'all' })
                } else {
                  setStatusFilter('all')
                }
              }}
            />

            <DataTable
              tableId="third_party_deliveries_verification"
              data={filteredDeliveries}
              columns={verificationColumns}
              searchable={true}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder="Search order ref, customer, address, or courier..."
              title="Outsourced Delivery"
              exportFilename="smokey-3pl-deliveries-verification"
              dateRange={dateRange}
              onDateRangeChange={setDateRange}
              externalDateFilter={true}
              dateField={getThirdPartyAuditDate}
              isLoading={isRefreshing && tpDeliveries.length === 0}
              onRowClick={(d) => handleOpenEvidence(d)}
              emptyMessage={
                metrics.isFiltered
                  ? `No third-party deliveries found for ${metrics.periodLabel}.`
                  : 'Third-party courier deliveries and invoices will appear here.'
              }
            />
          </div>
        )}
      </div>

      {/* MODAL: Fee Verification & Evidence */}
      <Dialog
        isOpen={isEvidenceModalOpen}
        onClose={() => setIsEvidenceModalOpen(false)}
        title={`Audit Courier Invoice: ${selectedDelivery?.order_ref}`}
        description="Verify courier waybill receipt and approve or flag billing discrepancies."
        maxWidth="2xl"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button
              variant="secondary"
              size="md"
              type="button"
              onClick={() => setIsEvidenceModalOpen(false)}
            >
              Close
            </Button>
            {hasPermission('perm_3pl') && (
              <div className="flex items-center gap-2">
                {selectedDelivery?.fee_verify_status !== 'flagged' && (
                  <Button
                    variant="secondary"
                    size="md"
                    type="button"
                    onClick={() => handleActionVerify('flagged')}
                  >
                    Flag Overcharge
                  </Button>
                )}
                {selectedDelivery?.fee_verify_status !== 'approved' && (
                  <Button
                    variant="primary"
                    size="md"
                    type="button"
                    onClick={() => handleActionVerify('approved')}
                  >
                    Approve Invoice
                  </Button>
                )}
              </div>
            )}
          </div>
        }
      >
        <div className="space-y-4 font-sans text-xs">
          {/* Master Divided Card Container */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 shadow-2xs">
            
            {/* Section 1: Dispatch & Route Overview */}
            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                  Dispatch & Routing Manifest
                </span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                  {selectedDelivery?.delivery_ref}
                </span>
              </div>

              <div className="space-y-2.5 pt-1">
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Courier Partner</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-semibold">{selectedDelivery?.assigned_rider}</span>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Recipient Customer</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-medium">
                    {selectedDelivery?.customer_name} {selectedDelivery?.phone && `(${selectedDelivery.phone})`}
                  </span>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Delivery Destination</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-medium flex-1 leading-snug">{selectedDelivery?.address}</span>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Ordered Meals</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-medium flex-1 leading-snug">{selectedDelivery?.items_summary}</span>
                </div>
                {selectedDelivery && getThirdPartyAuditDate(selectedDelivery) && (
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Delivery / Dispatch Date</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-medium">
                      {formatDate(getThirdPartyAuditDate(selectedDelivery))}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Section 2: Financial Fee Breakdown */}
            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                  Fare Audit &amp; Discrepancy
                </span>
                {selectedDelivery && (
                  <StatusBadge
                    status={
                      selectedDelivery.fee_verify_status === 'approved'
                        ? 'active'
                        : selectedDelivery.fee_verify_status === 'flagged'
                        ? 'flagged'
                        : 'pending'
                    }
                    label={
                      selectedDelivery.fee_verify_status === 'pending'
                        ? 'pending audit'
                        : selectedDelivery.fee_verify_status === 'none'
                        ? 'pending receipt'
                        : selectedDelivery.fee_verify_status
                    }
                  />
                )}
              </div>

              <div className="space-y-2.5 pt-1">
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Customer Paid Fare</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-mono font-medium">
                    {formatNaira(selectedDelivery?.delivery_fee || 0)}
                  </span>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Billed Courier Invoice</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-mono font-semibold">
                    {formatNaira(selectedDelivery?.booked_fee || 0)}
                  </span>
                </div>
                {(() => {
                  const variance = (selectedDelivery?.delivery_fee || 0) - (selectedDelivery?.booked_fee || 0)
                  const hasOvercharge = variance < 0
                  return (
                    <div className="flex items-start text-[13px] pt-1 border-t border-zinc-100 dark:border-zinc-800">
                      <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Variance / Balance</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-sm text-zinc-900 dark:text-zinc-100">
                          {hasOvercharge ? `-${formatNaira(Math.abs(variance))}` : `+${formatNaira(variance)}`}
                        </span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-zinc-100 text-zinc-800 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700">
                          {hasOvercharge ? 'Subsidy Overcharge' : 'Within Budget'}
                        </span>
                      </div>
                    </div>
                  )
                })()}
                {cleanOrderNotes(selectedDelivery?.notes) && (
                  <div className="flex items-start text-[13px] pt-1 border-t border-zinc-100 dark:border-zinc-800">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Audit &amp; Dispatch Notes</span>
                    <span className="text-zinc-800 dark:text-zinc-200 font-normal flex-1 leading-snug">{cleanOrderNotes(selectedDelivery?.notes)}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Section 3: Waybill Attachment */}
            <div className="p-4 space-y-3 bg-zinc-50/60 dark:bg-zinc-900/60">
              <div className="flex items-center justify-between gap-3 min-w-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      Waybill Proof of Delivery Slip
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      {isRenderableEvidenceUrl(selectedDelivery?.fee_evidence_path)
                        ? `Receipt attached for Order ${selectedDelivery!.order_ref}`
                        : 'No waybill receipt image attached'}
                    </div>
                  </div>
                </div>

                {isRenderableEvidenceUrl(selectedDelivery?.fee_evidence_path) && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsLightboxOpen(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-zinc-700 bg-white border border-zinc-200 rounded-lg dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition cursor-pointer shadow-xs"
                      title="Inspect waybill in full size"
                    >
                      <Eye className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                      <span>View Full Size</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openImageSafe(selectedDelivery!.fee_evidence_path!, `Waybill-${selectedDelivery!.order_ref}`)}
                      className="inline-flex items-center justify-center p-1.5 text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-700 transition cursor-pointer"
                      title="Open in new browser tab"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {isRenderableEvidenceUrl(selectedDelivery?.fee_evidence_path) ? (
                <div 
                  onClick={() => setIsLightboxOpen(true)}
                  className="group relative rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-zinc-950 flex items-center justify-center max-h-64 p-2 cursor-zoom-in hover:border-zinc-400 dark:hover:border-zinc-600 transition"
                  title="Click to view full size"
                >
                  <img
                    src={selectedDelivery!.fee_evidence_path!}
                    alt="Waybill Proof of Delivery Slip"
                    className="max-h-60 w-auto object-contain rounded transition group-hover:scale-[1.01]"
                  />
                  <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/80 text-white text-xs font-medium backdrop-blur-xs shadow-lg">
                      <Eye className="w-3.5 h-3.5" />
                      Click to inspect full size
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  No fare screenshot or waybill image was uploaded when this courier trip was assigned.
                </div>
              )}
            </div>
          </div>

          <Input
            label="Audit Notes (Optional for Flagging or Approval)"
            placeholder="e.g. Fare subsidy approved due to rush hour surge"
            value={verificationNote}
            onChange={(e) => setVerificationNote(e.target.value)}
          />
        </div>
      </Dialog>

      {/* Waybill Full-Size Lightbox Modal */}
      {isLightboxOpen && selectedDelivery && isRenderableEvidenceUrl(selectedDelivery.fee_evidence_path) && (
        <div 
          className="fixed inset-0 z-[70] flex flex-col bg-black/90 backdrop-blur-md animate-in fade-in duration-200"
          role="dialog"
          aria-modal="true"
        >
          {/* Header Bar */}
          <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-b border-white/10 bg-black/40 text-white shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4 text-zinc-300" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate text-zinc-100">
                  Waybill Proof · Order {selectedDelivery.order_ref}
                </div>
                <div className="text-xs text-zinc-400 truncate">
                  {selectedDelivery.assigned_rider || selectedDelivery.third_party_provider || 'Third-Party Courier'} · {formatNaira(selectedDelivery.booked_fee || 0)} Billed
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsImageZoomed(!isImageZoomed)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-200 bg-white/10 hover:bg-white/20 rounded-lg transition cursor-pointer"
                title={isImageZoomed ? 'Fit to Screen' : '100% Zoom'}
              >
                {isImageZoomed ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{isImageZoomed ? 'Fit Screen' : 'Zoom 100%'}</span>
              </button>
              <button
                type="button"
                onClick={() => openImageSafe(selectedDelivery.fee_evidence_path!, `Waybill-${selectedDelivery.order_ref}`)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-200 bg-white/10 hover:bg-white/20 rounded-lg transition cursor-pointer"
                title="Open in new browser tab"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">New Tab</span>
              </button>
              <button
                type="button"
                onClick={() => downloadImage(selectedDelivery.fee_evidence_path!, `waybill-${selectedDelivery.order_ref}.jpg`)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-200 bg-white/10 hover:bg-white/20 rounded-lg transition cursor-pointer"
                title="Download waybill slip image"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Download</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsLightboxOpen(false)
                  setIsImageZoomed(false)
                }}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-zinc-300 hover:text-white transition ml-1 cursor-pointer"
                title="Close (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Lightbox Image Stage */}
          <div 
            className="flex-1 overflow-auto p-4 sm:p-6 flex items-center justify-center cursor-default"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setIsLightboxOpen(false)
                setIsImageZoomed(false)
              }
            }}
          >
            <div className="relative max-w-full max-h-full flex items-center justify-center">
              <img
                src={selectedDelivery.fee_evidence_path || undefined}
                alt={`Waybill Proof for Order ${selectedDelivery.order_ref}`}
                className={cn(
                  'rounded-lg shadow-2xl transition-all duration-200 object-contain',
                  isImageZoomed
                    ? 'max-w-none w-auto cursor-zoom-out'
                    : 'max-h-[82vh] max-w-[92vw] cursor-zoom-in'
                )}
                onClick={() => setIsImageZoomed(!isImageZoomed)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default ThirdPartyLogisticsPage