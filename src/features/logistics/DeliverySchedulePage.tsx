import React, { useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useSmokeyOps } from '@/context/SmokeyOpsContext'
import { ScheduledOrder } from '@/lib/smokeyData'
import { MetricCard } from '@/components/ui/MetricCard'
import { DataTable, ColumnDef } from '@/components/ui/DataTable'
import { OrderLocationBanner } from '@/components/ui/OrderLocationBanner'
import { StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { TableActionButton } from '@/components/ui/TableActionButton'
import { PageHeader } from '@/components/ui/PageHeader'
import { KumoTabs } from '@/components/ui/Tabs'
import { Tooltip } from '@/components/ui/Tooltip'
import { type DateRange, isWithinDateRange } from '@/components/ui/DateRangePicker'
import { formatDateRangeLabel } from '@/lib/dateFilterUtils'
import { formatNaira, formatDate, cleanOrderNotes } from '@/lib/utils'
import { parseOpsTimestamp } from '@/lib/orderCanonical'
import { Dialog } from '@/components/ui/Dialog'
import { ScheduleCountdownBadge, useNowTick } from '@/components/ui/OrderAgeBadge'
import { CopyableText } from '@/components/ui/CopyableText'
import { buildScheduledReminderMessage, buildWhatsAppUrl } from '@/lib/whatsappTemplates'
import {
  countMatchingOrderSearchRows,
  useOrderSearchRedirect,
  useSyncedOrderSearchParam,
} from '@/hooks/useOrderSearchRedirect'
import { 
  CalendarDays, 
  Clock, 
  Send, 
  CheckCircle2, 
  Phone, 
  MapPin, 
  Play,
  ArrowUpRight,
  Truck,
  Eye,
  MessageCircle
} from 'lucide-react'

export const DeliverySchedulePage: React.FC = () => {
  const { scheduledOrders, startScheduledOrder, autoReleaseDuePreOrders, hasPermission } = useSmokeyOps()
  const canEditSchedule = hasPermission('perm_schedule_edit')
  const [activeTab, setActiveTab] = useState<'all' | 'ready' | 'queued'>('all')
  const [releaseFeedback, setReleaseFeedback] = useState<string | null>(null)
  const [dateRange, setDateRange] = useState<DateRange>({ start: null, end: null, presetKey: 'all' })
  const [searchQuery, setSearchQuery] = useSyncedOrderSearchParam()
  const [selectedScheduledOrder, setSelectedScheduledOrder] = useState<ScheduledOrder | null>(null)
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false)
  const nowMs = useNowTick(30_000)

  const periodLabel = useMemo(() => formatDateRangeLabel(dateRange), [dateRange])
  const isDateFiltered = periodLabel !== 'All Records'

  const handleOpenDetails = (o: ScheduledOrder) => {
    setSelectedScheduledOrder(o)
    setIsDetailsModalOpen(true)
  }

  const activeOrdersForKPI = useMemo(() => {
    if (!isDateFiltered) return scheduledOrders
    return scheduledOrders.filter(o => isWithinDateRange(o.scheduled_delivery_at, dateRange))
  }, [scheduledOrders, dateRange, isDateFiltered])

  const totalScheduled = activeOrdersForKPI.length
  const readyToStartCount = activeOrdersForKPI.filter(o => o.can_start_schedule && o.order_status === 'payment_confirmed').length
  const queuedCount = activeOrdersForKPI.filter(o => o.order_status === 'in_queue' || o.order_status === 'dispatched').length

  const averageHorizonLabel = useMemo(() => {
    if (activeOrdersForKPI.length === 0) return '0 Days'
    const now = Date.now()
    const validDiffs = activeOrdersForKPI
      .map(o => {
        const ts = parseOpsTimestamp(o.scheduled_delivery_at)
        return !isNaN(ts) ? Math.max(0, (ts - now) / (1000 * 60 * 60 * 24)) : 0
      })
    const avg = validDiffs.reduce((a, b) => a + b, 0) / validDiffs.length
    return `${avg.toFixed(1)} Days`
  }, [activeOrdersForKPI])

  const filteredOrders = useMemo(() => {
    if (activeTab === 'ready') return activeOrdersForKPI.filter(o => o.can_start_schedule && o.order_status === 'payment_confirmed')
    if (activeTab === 'queued') return activeOrdersForKPI.filter(o => o.order_status === 'in_queue' || o.order_status === 'dispatched')
    return activeOrdersForKPI
  }, [activeOrdersForKPI, activeTab])

  const visibleMatchCount = useMemo(
    () => countMatchingOrderSearchRows(filteredOrders, searchQuery),
    [filteredOrders, searchQuery]
  )

  const {
    resolution: orderRedirectResolution,
    dismiss: dismissOrderRedirect,
  } = useOrderSearchRedirect({
    currentPage: 'delivery_schedule',
    searchQuery,
    visibleMatchCount,
    isDateFiltered,
    currentTab: activeTab,
  })

  const handleAutoReleaseAll = () => {
    const count = autoReleaseDuePreOrders()
    if (count > 0) {
      setReleaseFeedback(`Released ${count} due order(s) directly to the Packaging Queue.`)
    } else {
      setReleaseFeedback("All orders are currently outside their preparation lead-time window.")
    }
    setTimeout(() => setReleaseFeedback(null), 4000)
  }

  const columns: ColumnDef<ScheduledOrder>[] = [
    {
      key: 'order_ref',
      header: 'Order Ref',
      accessor: (o) => (
        <CopyableText value={o.order_ref} label="Order Ref" className="font-medium text-xs text-kumo-strong font-sans" />
      ),
      sortValue: (o) => o.order_ref,
    },
    {
      key: 'customer_name',
      header: 'Customer',
      accessor: (o) => (
        <div>
          <div className="font-semibold text-kumo-strong font-sans">{o.customer_name}</div>
          <div className="text-xs text-kumo-subtle flex items-center gap-1 font-sans">
            <Phone className="w-3 h-3" /> {o.phone}
          </div>
        </div>
      ),
      sortValue: (o) => o.customer_name,
    },
    {
      key: 'address',
      header: 'Delivery Zone',
      accessor: (o) => (
        <span className="text-xs text-kumo-default max-w-xs truncate font-sans">
          {o.address}
        </span>
      ),
    },
    {
      key: 'scheduled_delivery_at',
      header: 'Scheduled Slot',
      accessor: (o) => (
        <div className="space-y-1">
          <span className="text-xs font-medium text-kumo-strong font-sans block">{formatDate(o.scheduled_delivery_at)}</span>
          {o.order_status === 'payment_confirmed' && (
            <ScheduleCountdownBadge scheduledAt={o.scheduled_delivery_at} nowMs={nowMs} />
          )}
        </div>
      ),
      sortValue: (o) => o.scheduled_delivery_at,
    },
    {
      key: 'total_amount',
      header: 'Order Amount',
      accessor: (o) => <span className="font-medium text-kumo-strong font-sans">{formatNaira(o.total_amount)}</span>,
      sortValue: (o) => o.total_amount,
    },
    {
      key: 'delivery_fee',
      header: 'Delivery Fee',
      accessor: (o) => <span className="text-xs font-medium text-kumo-strong font-mono">{formatNaira(o.delivery_fee)}</span>,
      sortValue: (o) => o.delivery_fee,
    },
    {
      key: 'status',
      header: 'Schedule State',
      accessor: (o) => {
        const statusMap = {
          payment_confirmed: { status: 'pending' as const, label: 'scheduled pre-order' },
          in_queue: { status: 'active' as const, label: 'released to packaging' },
          dispatched: { status: 'active' as const, label: 'dispatched' },
        }
        const s = statusMap[o.order_status] || { status: 'pending' as const, label: o.order_status.toLowerCase() }
        return <StatusBadge status={s.status} label={s.label} />
      },
      sortValue: (o) => o.order_status,
    },
    {
      key: 'actions',
      header: 'Action',
      defaultWidth: 220,
      accessor: (o) => {
        const waUrl =
          o.order_status === 'payment_confirmed'
            ? buildWhatsAppUrl(
                o.phone,
                buildScheduledReminderMessage({
                  customerName: o.customer_name,
                  orderRef: o.order_ref,
                  scheduledLabel: formatDate(o.scheduled_delivery_at),
                })
              )
            : null
        return (
          <div onClick={e => e.stopPropagation()} className="shrink-0 flex items-center gap-1.5">
            {o.order_status === 'in_queue' ? (
              <Tooltip content="Open Packaging Execution & Pack Queue table">
                <Link
                  to={`/production/packaging?q=${encodeURIComponent(o.order_ref)}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-zinc-800 bg-zinc-100 hover:bg-zinc-200/70 border border-zinc-200 dark:bg-zinc-800 dark:border-zinc-700 dark:text-zinc-200 rounded-lg transition-colors group font-sans whitespace-nowrap shrink-0 shadow-2xs"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-400" />
                  <span>In Packaging Queue</span>
                  <ArrowUpRight className="w-3 h-3 text-zinc-500 opacity-60 group-hover:opacity-100 transition-opacity" />
                </Link>
              </Tooltip>
            ) : o.order_status === 'dispatched' ? (
              <Tooltip content="View live dispatch status on logistics board">
                <Link
                  to={`/logistics/board?q=${encodeURIComponent(o.order_ref)}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-zinc-800 bg-zinc-100 hover:bg-zinc-200/70 border border-zinc-200 dark:bg-zinc-800 dark:border-zinc-700 dark:text-zinc-200 rounded-lg transition-colors group font-sans whitespace-nowrap shrink-0 shadow-2xs"
                >
                  <Truck className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-400" />
                  <span>Track Dispatch</span>
                  <ArrowUpRight className="w-3 h-3 text-zinc-500 opacity-60 group-hover:opacity-100 transition-opacity" />
                </Link>
              </Tooltip>
            ) : canEditSchedule ? (
              <>
                <Tooltip content="Send scheduled order to packaging queue">
                  <TableActionButton
                    variant="primary"
                    icon={<Play className="fill-current" />}
                    iconStrokeWidth={2}
                    onClick={() => startScheduledOrder(o.id)}
                  >
                    Send to Packaging
                  </TableActionButton>
                </Tooltip>
                {waUrl && (
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Send WhatsApp schedule confirmation"
                    className="inline-flex items-center justify-center h-[30px] w-[30px] rounded-lg border border-kumo-line bg-kumo-surface hover:bg-kumo-control text-kumo-subtle hover:text-emerald-600 dark:hover:text-emerald-400 shadow-2xs transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                  </a>
                )}
              </>
            ) : null}
          </div>
        )
      },
    },
  ]

  return (
    <div className="space-y-6 font-sans">
      <PageHeader
        title="Delivery Schedule & Pre-Orders"
        subtitle="Multi-day delivery scheduling for advance corporate lunches, weekend feast pre-orders, and event bulk deliveries."
        actions={
          canEditSchedule ? (
            <Button
              variant="primary"
              size="sm"
              onClick={handleAutoReleaseAll}
              leftIcon={<Play className="w-4 h-4 fill-current" />}
              className="h-9 px-3 text-xs font-medium shadow-xs"
            >
              Send Due Orders to Packaging
            </Button>
          ) : undefined
        }
      />

      {releaseFeedback && (
        <div className="p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg text-xs text-zinc-800 dark:text-zinc-200 flex items-center gap-2 font-sans">
          <CheckCircle2 className="w-4 h-4 text-zinc-500 shrink-0" />
          <span>{releaseFeedback}</span>
        </div>
      )}

      {/* KPI Stat Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <MetricCard
          title="Scheduled Orders"
          value={totalScheduled}
          description={`Advance delivery slots${isDateFiltered ? ` • ${periodLabel}` : ''}`}
          icon={<CalendarDays className="w-4 h-4 text-zinc-500" />}
          isActive={activeTab === 'all'}
          onClick={() => setActiveTab('all')}
        />
        <MetricCard
          title="Ready to Start Pack"
          value={readyToStartCount}
          description={`Due for release${isDateFiltered ? ` • ${periodLabel}` : ' today'}`}
          icon={<Play className="w-4 h-4 text-zinc-500" />}
          isActive={activeTab === 'ready'}
          onClick={() => setActiveTab('ready')}
        />
        <MetricCard
          title="Released to Packaging"
          value={queuedCount}
          description={`Sent to packaging table${isDateFiltered ? ` • ${periodLabel}` : ''}`}
          icon={<CheckCircle2 className="w-4 h-4 text-zinc-500" />}
          isActive={activeTab === 'queued'}
          onClick={() => setActiveTab('queued')}
        />
        <MetricCard
          title="Average Schedule Horizon"
          value={averageHorizonLabel}
          description={`Advance notice window${isDateFiltered ? ` • ${periodLabel}` : ''}`}
          icon={<Clock className="w-4 h-4 text-zinc-500" />}
        />
      </div>

      {/* Filter Tabs */}
      <div className="py-1 max-w-full overflow-x-auto [scrollbar-width:none]">
        <KumoTabs
          activeTab={activeTab}
          onChange={(val) => setActiveTab(val as any)}
          tabs={[
            { id: 'all', label: 'All Scheduled', badge: totalScheduled },
            { id: 'ready', label: 'Due for Release', badge: readyToStartCount },
            { id: 'queued', label: 'Sent to Packaging', badge: queuedCount },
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
        tableId="delivery_schedule_table"
        data={filteredOrders}
        columns={columns}
        searchable={true}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search scheduled customer or reference..."
        title="Scheduled Delivery Order"
        exportFilename="smokey-delivery-schedules"
        dateRange={dateRange}
        externalDateFilter={true}
        dateField={(o) => o.scheduled_delivery_at}
        onDateRangeChange={setDateRange}
        onRowClick={(o) => handleOpenDetails(o)}
        emptyMessage={
          isDateFiltered
            ? `No scheduled delivery orders found for ${periodLabel}.`
            : 'Advance pre-orders scheduled by customers for future dates will appear here.'
        }
      />

      {/* Scheduled Order Details Modal */}
      {selectedScheduledOrder && (
        <Dialog
          isOpen={isDetailsModalOpen}
          onClose={() => setIsDetailsModalOpen(false)}
          title={`Scheduled Order: ${selectedScheduledOrder.order_ref}`}
          description="Customer pre-order details, delivery schedule, and packaging dispatch timing."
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
              {selectedScheduledOrder.order_status === 'payment_confirmed' && canEditSchedule && (
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => {
                    startScheduledOrder(selectedScheduledOrder.id)
                    setIsDetailsModalOpen(false)
                  }}
                >
                  Send to Packaging
                </Button>
              )}
            </div>
          }
        >
          <div className="space-y-4 font-sans">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 shadow-2xs">
              <div className="p-4 space-y-3">
                <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider block">
                  Customer & Delivery Schedule
                </span>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Customer Name</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-semibold">{selectedScheduledOrder.customer_name}</span>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Phone Number</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-mono">{selectedScheduledOrder.phone}</span>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Delivery Address</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-medium">{selectedScheduledOrder.address}</span>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Scheduled Delivery Slot</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-semibold">{formatDate(selectedScheduledOrder.scheduled_delivery_at)}</span>
                </div>
              </div>

              <div className="p-4 space-y-3">
                <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider block">
                  Order Contents, Value &amp; Status
                </span>
                {selectedScheduledOrder.items_summary && (
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Ordered Meals</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-medium">{selectedScheduledOrder.items_summary}</span>
                  </div>
                )}
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Order Total</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-semibold font-mono">{formatNaira(selectedScheduledOrder.total_amount)}</span>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Delivery Fee Paid</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-semibold font-mono">{formatNaira(selectedScheduledOrder.delivery_fee)}</span>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Schedule State</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-medium capitalize">{selectedScheduledOrder.order_status.replace(/_/g, ' ')}</span>
                </div>
                {cleanOrderNotes(selectedScheduledOrder.notes) && (
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Schedule Notes</span>
                    <span className="text-zinc-700 dark:text-zinc-300 font-normal">{cleanOrderNotes(selectedScheduledOrder.notes)}</span>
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
export default DeliverySchedulePage
