import React, { useState, useMemo, useEffect, useCallback } from 'react'
import { useSmokeyOps } from '@/context/SmokeyOpsContext'
import { StorePickupOrder } from '@/lib/smokeyData'
import { OrderQueries } from '@/services/orders/OrderQueries'
import {
  getStorePickupAuditDate,
  mapAuthoritativeOrderToStorePickup,
  mergeStorePickupOrders,
  filterStorePickupsByDateRange,
  computeStorePickupMetrics,
} from '@/lib/storePickupMetrics'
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
import {
  countMatchingOrderSearchRows,
  useOrderSearchRedirect,
  useSyncedOrderSearchParam,
} from '@/hooks/useOrderSearchRedirect'
import { formatNaira, formatDate } from '@/lib/utils'
import { OrderAgeBadge, useNowTick } from '@/components/ui/OrderAgeBadge'
import { CopyableText } from '@/components/ui/CopyableText'
import { buildPickupReadyMessage, buildWhatsAppUrl } from '@/lib/whatsappTemplates'
import { 
  CheckCircle2, 
  Clock, 
  Store, 
  UserCheck, 
  Phone,
  Eye,
  Wallet,
  RefreshCw,
  MessageCircle
} from 'lucide-react'

export const StorePickupPage: React.FC = () => {
  const { storePickups, markPickupCollected, hasPermission } = useSmokeyOps()
  const [activeTab, setActiveTab] = useState<'all' | 'ready' | 'collected'>('all')
  const [dateRange, setDateRange] = useState<DateRange>({ start: null, end: null, presetKey: 'all' })
  const [searchQuery, setSearchQuery] = useSyncedOrderSearchParam()
  const [dbStorePickups, setDbStorePickups] = useState<StorePickupOrder[]>([])
  const [isLoadingHistory, setIsLoadingHistory] = useState(false)
  const [isCollectModalOpen, setIsCollectModalOpen] = useState(false)
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false)
  const [selectedPickup, setSelectedPickup] = useState<StorePickupOrder | null>(null)
  const [selectedDetailsPickup, setSelectedDetailsPickup] = useState<StorePickupOrder | null>(null)
  const [collectedByName, setCollectedByName] = useState('')
  const [collectorPhone, setCollectorPhone] = useState('')
  const [handoverStaff, setHandoverStaff] = useState('')
  const [handoverError, setHandoverError] = useState('')
  const nowMs = useNowTick(30_000)

  const fetchHistoricalPickups = useCallback(async () => {
    setIsLoadingHistory(true)
    try {
      const rawRows = await OrderQueries.getAllStorePickups()
      const mapped = rawRows
        .map(mapAuthoritativeOrderToStorePickup)
        .filter((o): o is StorePickupOrder => o !== null)
      setDbStorePickups(mapped)
    } catch (err) {
      console.warn('[StorePickupPage] Failed to fetch store pickup history:', err)
    } finally {
      setIsLoadingHistory(false)
    }
  }, [])

  useEffect(() => {
    void fetchHistoricalPickups()
  }, [fetchHistoricalPickups])

  const handleOpenDetails = (p: StorePickupOrder) => {
    setSelectedDetailsPickup(p)
    setIsDetailsModalOpen(true)
  }

  const mergedPickups = useMemo(
    () => mergeStorePickupOrders(dbStorePickups, storePickups),
    [dbStorePickups, storePickups]
  )

  const dateFilteredPickups = useMemo(
    () => filterStorePickupsByDateRange(mergedPickups, dateRange),
    [mergedPickups, dateRange]
  )

  const metrics = useMemo(
    () => computeStorePickupMetrics(dateFilteredPickups, dateRange),
    [dateFilteredPickups, dateRange]
  )

  const filteredPickups = useMemo(() => {
    if (activeTab === 'ready') return dateFilteredPickups.filter(p => p.order_status === 'ready_for_pickup')
    if (activeTab === 'collected') return dateFilteredPickups.filter(p => p.order_status === 'collected')
    return dateFilteredPickups
  }, [dateFilteredPickups, activeTab])

  const visibleMatchCount = useMemo(
    () => countMatchingOrderSearchRows(filteredPickups, searchQuery),
    [filteredPickups, searchQuery]
  )

  const {
    resolution: orderRedirectResolution,
    dismiss: dismissOrderRedirect,
  } = useOrderSearchRedirect({
    currentPage: 'store_pickup',
    searchQuery,
    visibleMatchCount,
    isDateFiltered: metrics.isFiltered,
    currentTab: activeTab,
    enabled: !isLoadingHistory,
  })

  const handleOpenCollect = (p: StorePickupOrder) => {
    setSelectedPickup(p)
    setCollectedByName('')
    setCollectorPhone('')
    setHandoverStaff('')
    setHandoverError('')
    setIsCollectModalOpen(true)
  }

  const handleConfirmCollect = (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedPickup) return
    const cleanCollectorName = collectedByName.trim()
    const cleanCollectorPhone = collectorPhone.trim()
    const cleanStaff = handoverStaff.trim()

    if (!cleanCollectorName) {
      setHandoverError('Please enter the full name of the person collecting the order.')
      return
    }
    if (!cleanCollectorPhone) {
      setHandoverError('Please enter the phone number of the person collecting the order.')
      return
    }
    if (!cleanStaff) {
      setHandoverError('Please enter the handover staff member name.')
      return
    }

    setHandoverError('')
    markPickupCollected(selectedPickup.id, cleanCollectorName, cleanStaff, cleanCollectorPhone)
    setIsCollectModalOpen(false)
  }

  const columns: ColumnDef<StorePickupOrder>[] = [
    {
      key: 'order_ref',
      header: 'Order Ref',
      accessor: (p) => (
        <div className="space-y-1">
          <CopyableText value={p.order_ref} label="Order Ref" className="font-medium text-xs text-kumo-strong font-sans" />
          {p.order_status === 'ready_for_pickup' && (
            <div>
              <OrderAgeBadge timestamp={p.packaged_at} queue="store_pickup" nowMs={nowMs} />
            </div>
          )}
        </div>
      ),
      sortValue: (p) => p.order_ref,
    },
    {
      key: 'customer_name',
      header: 'Customer',
      accessor: (p) => (
        <div>
          <div className="font-semibold text-kumo-strong font-sans">{p.customer_name}</div>
          <div className="text-xs text-kumo-subtle flex items-center gap-1 font-sans">
            <Phone className="w-3 h-3 shrink-0" />
            <CopyableText value={p.phone} label="Phone" className="text-xs text-kumo-subtle" />
          </div>
          {p.order_status === 'collected' && (
            <div className="text-[11px] text-kumo-subtle font-sans mt-0.5 space-y-0.5">
              {p.collected_by && (
                <div className="flex items-center gap-1">
                  <UserCheck className="w-3 h-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>Collected by: <strong className="font-semibold text-kumo-strong">{p.collected_by}</strong> ({p.collector_phone || p.phone})</span>
                </div>
              )}
              {p.handover_staff && (
                <div className="text-zinc-500 dark:text-zinc-400 pl-4 text-[10.5px]">
                  Handed over by: <span className="font-medium text-kumo-strong">{p.handover_staff}</span>
                </div>
              )}
            </div>
          )}
        </div>
      ),
      sortValue: (p) => p.customer_name,
    },
    {
      key: 'items_summary',
      header: 'Meals',
      accessor: (p) => <span className="text-xs text-kumo-default font-normal font-sans">{p.items_summary}</span>,
    },
    {
      key: 'packaged_at',
      header: 'Ready Since',
      accessor: (p) => (
        <div className="font-sans">
          <div className="text-xs text-kumo-subtle">{formatDate(p.packaged_at)}</div>
          {p.order_status === 'collected' && p.collected_at && (
            <div className="text-[10.5px] text-kumo-subtle/80 mt-0.5">
              Collected: {formatDate(p.collected_at)}
            </div>
          )}
        </div>
      ),
      sortValue: (p) => p.packaged_at,
    },
    {
      key: 'total_amount',
      header: 'Order Amount',
      accessor: (p) => <span className="font-medium text-kumo-strong font-sans">{formatNaira(p.total_amount)}</span>,
      sortValue: (p) => p.total_amount,
    },
    {
      key: 'status',
      header: 'Status',
      accessor: (p) => {
        return (
          <StatusBadge
            status={p.order_status === 'collected' ? 'active' : 'pending'}
            label={p.order_status === 'collected' ? 'collected' : 'waiting pickup'}
          />
        )
      },
      sortValue: (p) => p.order_status,
    },
    {
      key: 'actions',
      header: 'Action',
      defaultWidth: 200,
      accessor: (p) => {
        const waUrl =
          p.order_status === 'ready_for_pickup'
            ? buildWhatsAppUrl(p.phone, buildPickupReadyMessage({ customerName: p.customer_name, orderRef: p.order_ref }))
            : null
        return (
          <div onClick={e => e.stopPropagation()} className="shrink-0 flex items-center gap-1.5">
            {p.order_status === 'ready_for_pickup' && hasPermission('perm_pickup_edit') ? (
              <>
                <TableActionButton
                  variant="primary"
                  icon={<UserCheck />}
                  iconStrokeWidth={2}
                  onClick={() => handleOpenCollect(p)}
                >
                  Hand Over
                </TableActionButton>
                {waUrl && (
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Send WhatsApp pickup-ready notice"
                    className="inline-flex items-center justify-center h-[30px] w-[30px] rounded-lg border border-kumo-line bg-kumo-surface hover:bg-kumo-control text-kumo-subtle hover:text-emerald-600 dark:hover:text-emerald-400 shadow-2xs transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                  </a>
                )}
              </>
            ) : (
              <TableActionButton
                variant="secondary"
                icon={<Eye />}
                iconStrokeWidth={2}
                onClick={() => handleOpenDetails(p)}
              >
                View Details
              </TableActionButton>
            )}
          </div>
        )
      },
    },
  ]

  return (
    <div className="space-y-6 font-sans">
      <PageHeader
        title="Store Pickup Orders"
        subtitle="Manage customers collecting meals directly at the pickup counter and audit daily counter handovers."
        actions={
          <Button
            variant="secondary"
            size="md"
            onClick={() => void fetchHistoricalPickups()}
            disabled={isLoadingHistory}
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${isLoadingHistory ? 'animate-spin' : ''}`} />}
          >
            {isLoadingHistory ? 'Refreshing...' : 'Refresh'}
          </Button>
        }
      />

      {/* Reactive KPI Stat Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <MetricCard
          title="Total Pickups"
          value={metrics.totalPickups}
          description={metrics.isFiltered ? `Counter orders • ${metrics.periodLabel}` : 'All counter pickup orders'}
          icon={<Store className="w-4 h-4 text-zinc-500" />}
          isActive={activeTab === 'all'}
          onClick={() => setActiveTab('all')}
        />
        <MetricCard
          title="Ready for Pickup"
          value={metrics.readyCount}
          description={metrics.isFiltered ? `Waiting pickup • ${metrics.periodLabel}` : 'Currently waiting at counter'}
          icon={<Clock className="w-4 h-4 text-zinc-500" />}
          isActive={activeTab === 'ready'}
          onClick={() => setActiveTab('ready')}
        />
        <MetricCard
          title={metrics.collectedCardTitle}
          value={metrics.collectedCount}
          description={`${metrics.collectionRate}% collection rate • ${metrics.periodLabel}`}
          icon={<CheckCircle2 className="w-4 h-4 text-zinc-500" />}
          isActive={activeTab === 'collected'}
          onClick={() => setActiveTab('collected')}
        />
        <MetricCard
          title="Pickup Order Value"
          value={formatNaira(metrics.totalValue)}
          description={`${formatNaira(metrics.collectedValue)} collected • ${formatNaira(metrics.pendingValue)} pending`}
          icon={<Wallet className="w-4 h-4 text-zinc-500" />}
        />
      </div>

      {/* Filter Tabs */}
      <div className="py-1 max-w-full overflow-x-auto [scrollbar-width:none]">
        <KumoTabs
          activeTab={activeTab}
          onChange={(val: string) => setActiveTab(val as any)}
          tabs={[
            { id: 'all', label: 'All Pickups', badge: metrics.totalPickups },
            { id: 'ready', label: 'Ready for Pickup', badge: metrics.readyCount },
            { id: 'collected', label: 'Collected', badge: metrics.collectedCount },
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
            setActiveTab('all')
          }
        }}
      />

      {/* Table */}
      <DataTable
        tableId="store_pickups_table"
        data={filteredPickups}
        columns={columns}
        searchable={true}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search pickup customer or order ref..."
        title="Pickup Order"
        exportFilename="smokey-storefront-pickups"
        dateRange={dateRange}
        onDateRangeChange={setDateRange}
        externalDateFilter={true}
        dateField={getStorePickupAuditDate}
        isLoading={isLoadingHistory && mergedPickups.length === 0}
        onRowClick={(p) => handleOpenDetails(p)}
        emptyMessage={
          metrics.isFiltered
            ? `No store pickup orders found for ${metrics.periodLabel}.`
            : 'Store pickup orders ready for customer collection will appear here.'
        }
      />

      {/* Collect Modal */}
      <Dialog
        isOpen={isCollectModalOpen}
        onClose={() => setIsCollectModalOpen(false)}
        title={`Confirm Handover: ${selectedPickup?.order_ref}`}
        description="Verify identity of customer collecting meal package at the central store."
        maxWidth="lg"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="secondary" size="md" type="button" onClick={() => setIsCollectModalOpen(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              size="md"
              type="submit"
              form="confirm-handover-form"
              disabled={!collectedByName.trim() || !collectorPhone.trim() || !handoverStaff.trim()}
            >
              Confirm Handover
            </Button>
          </div>
        }
      >
        <form id="confirm-handover-form" onSubmit={handleConfirmCollect} className="space-y-4" autoComplete="off">
          {/* Master Divided Card Container (stacked label and value) */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 shadow-2xs font-sans">
            <div className="p-3.5 space-y-1">
              <span className="block text-xs text-zinc-500 dark:text-zinc-400 font-normal">Order Meals</span>
              <span className="block text-zinc-900 dark:text-zinc-100 font-medium text-[13px] leading-snug">{selectedPickup?.items_summary}</span>
            </div>
            <div className="p-3.5 space-y-1">
              <span className="block text-xs text-zinc-500 dark:text-zinc-400 font-normal">Amount Paid</span>
              <span className="block text-zinc-900 dark:text-zinc-100 font-mono font-semibold text-sm">{formatNaira(selectedPickup?.total_amount || 0)}</span>
            </div>
            <div className="p-3.5 space-y-1">
              <span className="block text-xs text-zinc-500 dark:text-zinc-400 font-normal">Registered Checkout Customer</span>
              <span className="block text-zinc-900 dark:text-zinc-100 font-medium text-[13px]">{selectedPickup?.customer_name} ({selectedPickup?.phone})</span>
            </div>
          </div>

          <Input
            id="pickup-collector-name"
            name="collector_name"
            label="Name of Person Collecting"
            placeholder="Enter full name of person picking up..."
            value={collectedByName}
            onChange={(e) => {
              setCollectedByName(e.target.value)
              if (handoverError) setHandoverError('')
            }}
            required
            autoComplete="off"
            autoFocus
          />

          <Input
            id="pickup-collector-phone"
            name="collector_phone"
            label="Phone Number of Person Collecting"
            type="tel"
            placeholder="Enter active phone number..."
            value={collectorPhone}
            onChange={(e) => {
              setCollectorPhone(e.target.value)
              if (handoverError) setHandoverError('')
            }}
            required
            autoComplete="off"
          />

          <Input
            id="pickup-handover-staff"
            name="handover_counter_staff"
            label="Handover Counter Staff"
            placeholder="Enter staff name"
            value={handoverStaff}
            onChange={(e) => {
              setHandoverStaff(e.target.value)
              if (handoverError) setHandoverError('')
            }}
            required
            autoComplete="off"
          />

          {handoverError && (
            <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-xs font-medium text-red-600 dark:text-red-400">
              {handoverError}
            </div>
          )}
        </form>
      </Dialog>

      {/* Store Pickup Details Modal */}
      {selectedDetailsPickup && (
        <Dialog
          isOpen={isDetailsModalOpen}
          onClose={() => setIsDetailsModalOpen(false)}
          title={`Pickup Order: ${selectedDetailsPickup.order_ref}`}
          description="Counter takeaway pickup manifest, order meal contents, and customer verification."
          maxWidth="2xl"
          footer={
            <div className="flex items-center justify-between w-full">
              <Button
                variant="secondary"
                size="md"
                onClick={() => setIsDetailsModalOpen(false)}
              >
                Close
              </Button>
              {selectedDetailsPickup.order_status === 'ready_for_pickup' && hasPermission('perm_pickup_edit') && (
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => {
                    setIsDetailsModalOpen(false)
                    handleOpenCollect(selectedDetailsPickup)
                  }}
                >
                  Confirm Handover
                </Button>
              )}
            </div>
          }
        >
          <div className="space-y-4 font-sans">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 shadow-2xs">
              <div className="p-4 space-y-3">
                <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider block">
                  Customer & Order Manifest
                </span>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Customer Name</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-semibold">{selectedDetailsPickup.customer_name}</span>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Phone Number</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-mono">{selectedDetailsPickup.phone}</span>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Meal Items</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-medium">{selectedDetailsPickup.items_summary}</span>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Order Total</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-semibold font-mono">{formatNaira(selectedDetailsPickup.total_amount)}</span>
                </div>
              </div>

              <div className="p-4 space-y-3">
                <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider block">
                  Pickup Status & Handover Details
                </span>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Pickup State</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-semibold uppercase">{selectedDetailsPickup.order_status.replace('_', ' ')}</span>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Kitchen Ready Since</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-medium">{formatDate(selectedDetailsPickup.packaged_at)}</span>
                </div>
                {selectedDetailsPickup.collected_at && (
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Collected At</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-medium">{formatDate(selectedDetailsPickup.collected_at)}</span>
                  </div>
                )}
                {selectedDetailsPickup.collected_by && (
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Collected By</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-medium">{selectedDetailsPickup.collected_by} ({selectedDetailsPickup.collector_phone})</span>
                  </div>
                )}
                {selectedDetailsPickup.handover_staff && (
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Handover Counter Staff</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-medium">{selectedDetailsPickup.handover_staff}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}
export default StorePickupPage
