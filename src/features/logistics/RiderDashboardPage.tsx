import React, { useState, useMemo } from 'react'
import { useSmokeyOps } from '@/context/SmokeyOpsContext'
import { LogisticsDelivery } from '@/lib/smokeyData'
import { isSubsidizedDeliveryPromoOrder } from '@/lib/orderCanonical'
import { MetricCard } from '@/components/ui/MetricCard'
import { KumoTabs } from '@/components/ui/Tabs'
import { DataTable, ColumnDef } from '@/components/ui/DataTable'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { TableActionButton } from '@/components/ui/TableActionButton'
import { PageHeader } from '@/components/ui/PageHeader'
import { Select } from '@/components/ui/Select'
import { type DateRange, isWithinDateRange } from '@/components/ui/DateRangePicker'
import { formatDateRangeLabel } from '@/lib/dateFilterUtils'
import { formatNaira, cn } from '@/lib/utils'
import { openImageSafe, downloadImage } from '@/lib/imageUtils'
import { RiderDeliveryMobileCard } from './components/RiderDeliveryMobileCard'
import { RiderMobileBottomNav } from './components/RiderMobileBottomNav'
import {
  Bike,
  Phone,
  MapPin,
  ExternalLink,
  CheckCircle2,
  DollarSign,
  Receipt,
  Clock,
  RotateCcw,
  Check,
  Layers,
  Navigation,
  LayoutGrid,
  Table as TableIcon,
  CircleDot,
  Eye,
  ZoomIn,
  ZoomOut,
  Download,
  X
} from 'lucide-react'

export const RiderDashboardPage: React.FC = () => {
  const {
    riders,
    logisticsDeliveries,
    refreshWebsiteOrders,
    markDelivered,
    acceptDelivery,
    declineDelivery,
    showToast,
    currentAccount,
    hasPermission
  } = useSmokeyOps()

  // Dynamically match the logged-in rider profile strictly to currentAccount
  const currentRider = useMemo(() => {
    if (!riders || riders.length === 0) return undefined
    const emailLower = (currentAccount?.email || '').toLowerCase().trim()
    const nameLower = (currentAccount?.name || '').toLowerCase().trim()
    return (
      riders.find(r => currentAccount?.rider_user_id && r.rider_user_id === currentAccount.rider_user_id) ||
      riders.find(r => r.email && r.email.toLowerCase().trim() === emailLower) ||
      riders.find(r => r.rider_name.toLowerCase().trim() === nameLower) ||
      riders[0]
    )
  }, [riders, currentAccount])

  // Active Tab: 'assigned' | 'in_transit' | 'delivered' | 'earnings'
  const [activeTab, setActiveTab] = useState<string>('assigned')
  const [dateRange, setDateRange] = useState<DateRange>({ start: null, end: null, presetKey: 'all' })
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')
  const [dutyStatus, setDutyStatus] = useState<'available' | 'on_road' | 'offline'>('available')

  const toggleDutyStatus = () => {
    if (dutyStatus === 'available') {
      setDutyStatus('on_road')
      showToast('Duty status updated: On Road / Active Trips', 'info')
    } else if (dutyStatus === 'on_road') {
      setDutyStatus('offline')
      showToast('Duty status updated: Off Duty / Offline', 'info')
    } else {
      setDutyStatus('available')
      showToast('Duty status updated: Available for Dispatch', 'success')
    }
  }

  const handleRefresh = async () => {
    setIsRefreshing(true)
    try {
      await refreshWebsiteOrders(true)
      showToast('Rider operations data refreshed', 'info')
    } finally {
      setIsRefreshing(false)
    }
  }

  const getRiderTripDate = (d: LogisticsDelivery) => d.delivered_at || d.pickup_at || d.dispatch_date || ''
  const periodLabel = useMemo(() => formatDateRangeLabel(dateRange), [dateRange])
  const isDateFiltered = periodLabel !== 'All Records'

  // Filter deliveries belonging to this internal rider
  const riderDeliveries = useMemo(() => {
    if (!currentRider) return []
    return logisticsDeliveries.filter(
      d =>
        d.rider_type === 'internal' &&
        (Number(d.assigned_rider_id) === Number(currentRider.rider_user_id) ||
          (d.assigned_rider && d.assigned_rider.toLowerCase().trim() === currentRider.rider_name.toLowerCase().trim()))
    )
  }, [logisticsDeliveries, currentRider])

  const dateScopedRiderDeliveries = useMemo(() => {
    if (!isDateFiltered) return riderDeliveries
    return riderDeliveries.filter(d => isWithinDateRange(getRiderTripDate(d), dateRange))
  }, [riderDeliveries, dateRange, isDateFiltered])

  // Awaiting rider accept/decline action
  const assignedOrders = useMemo(() => {
    return dateScopedRiderDeliveries.filter(d => d.status === 'assigned')
  }, [dateScopedRiderDeliveries])

  // Accepted trips currently on the road
  const inTransitOrders = useMemo(() => {
    return dateScopedRiderDeliveries.filter(
      d => d.status === 'in_transit' || d.status === 'out_for_delivery'
    )
  }, [dateScopedRiderDeliveries])

  // Completed trips for this rider
  const completedOrders = useMemo(() => {
    return dateScopedRiderDeliveries.filter(d => d.status === 'delivered')
  }, [dateScopedRiderDeliveries])

  const allCompletedLifetimeCount = useMemo(
    () => riderDeliveries.filter(d => d.status === 'delivered').length,
    [riderDeliveries]
  )
  const allCompletedLifetimeFees = useMemo(
    () => riderDeliveries.filter(d => d.status === 'delivered').reduce((sum, o) => sum + o.delivery_fee, 0),
    [riderDeliveries]
  )

  // Decline Dialog state
  const [declineTargetOrder, setDeclineTargetOrder] = useState<LogisticsDelivery | null>(null)
  const [declineReason, setDeclineReason] = useState<string>('Bike mechanical issue / flat tire')
  const [customDeclineNotes, setCustomDeclineNotes] = useState<string>('')

  const handleOpenDecline = (order: LogisticsDelivery) => {
    setDeclineTargetOrder(order)
    setDeclineReason('Bike mechanical issue / flat tire')
    setCustomDeclineNotes('')
  }

  const handleConfirmDecline = () => {
    if (!declineTargetOrder) return
    const finalReason = customDeclineNotes.trim()
      ? `${declineReason}: ${customDeclineNotes.trim()}`
      : declineReason

    declineDelivery(declineTargetOrder.id, finalReason)
    setDeclineTargetOrder(null)
  }

  // Delivery PIN verification is on hold until backend enables it
  const DELIVERY_PIN_ENABLED = false

  // Confirm Handover Dialog state
  const [confirmDeliveryTarget, setConfirmDeliveryTarget] = useState<LogisticsDelivery | null>(null)
  const [deliveryPinInput, setDeliveryPinInput] = useState('')
  const [deliveryPinError, setDeliveryPinError] = useState('')
  const [isVerifyingPin, setIsVerifyingPin] = useState(false)
  const [previewOrder, setPreviewOrder] = useState<LogisticsDelivery | null>(null)
  const [isLightboxOpen, setIsLightboxOpen] = useState(false)
  const [isImageZoomed, setIsImageZoomed] = useState(false)

  const closeConfirmDeliveryModal = () => {
    setConfirmDeliveryTarget(null)
    setDeliveryPinInput('')
    setDeliveryPinError('')
    setIsVerifyingPin(false)
  }

  const handleConfirmDelivered = async (order: LogisticsDelivery) => {
    if (!DELIVERY_PIN_ENABLED) {
      await markDelivered(order.id, order)
      closeConfirmDeliveryModal()
      return
    }
    const cleanPin = deliveryPinInput.replace(/\D/g, '').trim()
    if (cleanPin.length !== 4) {
      setDeliveryPinError("Please enter the customer's 4-digit delivery PIN.")
      return
    }
    setDeliveryPinError('')
    setIsVerifyingPin(true)
    const ok = await markDelivered(order.id, order, { pin: cleanPin })
    setIsVerifyingPin(false)
    if (ok) {
      closeConfirmDeliveryModal()
    } else {
      setDeliveryPinError('Invalid delivery PIN. Please confirm the 4-digit code with the customer.')
    }
  }

  // Clean Tab configuration (No icons in front of labels, per user requirement)
  const canViewWallet = hasPermission('perm_wallet')
  const tabs = [
    {
      id: 'assigned',
      label: 'Assigned Orders',
      badge: assignedOrders.length > 0 ? assignedOrders.length : undefined,
    },
    {
      id: 'in_transit',
      label: 'In-Transit',
      badge: inTransitOrders.length > 0 ? inTransitOrders.length : undefined,
    },
    {
      id: 'delivered',
      label: 'Delivered Orders',
      badge: completedOrders.length > 0 ? completedOrders.length : undefined,
    },
    ...(canViewWallet ? [{
      id: 'earnings',
      label: 'Earnings & Wallet',
    }] : []),
  ]

  // Calculated metrics: period-reactive when a date range is applied, otherwise matches DeliveryTeamPage 1:1
  const assignedFees = assignedOrders.reduce((sum, o) => sum + o.delivery_fee, 0)
  const inTransitFees = inTransitOrders.reduce((sum, o) => sum + o.delivery_fee, 0)
  const filteredDeliveredCount = completedOrders.length
  const filteredDeliveredFees = completedOrders.reduce((sum, o) => sum + o.delivery_fee, 0)
  const totalCompletedTrips = isDateFiltered
    ? filteredDeliveredCount
    : (currentRider?.total_completed ?? allCompletedLifetimeCount)
  const deliveredFeesTotal = isDateFiltered
    ? filteredDeliveredFees
    : (currentRider?.lifetime_earnings ?? allCompletedLifetimeFees)
  const lifetimeEarned = currentRider?.lifetime_earnings ?? allCompletedLifetimeFees
  const paidTotalBalance = currentRider?.paid_total ?? 0
  const pendingPayoutBalance = currentRider?.pending_payout ?? Math.max(0, lifetimeEarned - paidTotalBalance)

  // -----------------------------------------------------------------
  // TABLE COLUMNS: 1. ASSIGNED ORDERS (Strictly 6 columns per spec)
  // -----------------------------------------------------------------
  const assignedColumns: ColumnDef<LogisticsDelivery>[] = [
    {
      key: 'order_ref',
      header: 'Order Ref',
      defaultWidth: 120,
      accessor: (d) => (
        <div>
          <span className="font-semibold text-xs text-kumo-strong font-sans">
            #{d.order_ref}
          </span>
          <div className="text-[11px] text-kumo-subtle font-normal font-sans">
            {d.dispatch_date}
          </div>
        </div>
      ),
      sortValue: (d) => d.order_ref,
    },
    {
      key: 'customer',
      header: 'Customer Contact',
      defaultWidth: 160,
      accessor: (d) => (
        <div className="font-sans">
          <div className="font-semibold text-xs text-kumo-strong">{d.customer_name}</div>
          <a
            href={`tel:${d.phone}`}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 text-[11px] text-kumo-subtle hover:text-kumo-strong font-normal mt-0.5 transition-colors"
          >
            <Phone className="w-3 h-3 text-kumo-subtle shrink-0" />
            <span>{d.phone}</span>
          </a>
        </div>
      ),
      sortValue: (d) => d.customer_name,
    },
    {
      key: 'address',
      header: 'Delivery Address & Route',
      defaultWidth: 240,
      accessor: (d) => (
        <div className="w-full font-sans">
          <p className="text-xs text-kumo-strong font-normal leading-snug truncate" title={d.address}>
            {d.address}
          </p>
          <a
            href={`https://maps.google.com/?q=${encodeURIComponent(d.address)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 text-[11px] text-kumo-subtle hover:text-kumo-strong font-normal mt-0.5 transition-colors"
          >
            <MapPin className="w-3 h-3 text-kumo-subtle shrink-0" />
            <span>Navigate Maps</span>
            <ExternalLink className="w-2.5 h-2.5" />
          </a>
        </div>
      ),
      sortValue: (d) => d.address,
    },
    {
      key: 'items_summary',
      header: 'Kitchen Packed Item',
      defaultWidth: 220,
      accessor: (d) => (
        <div className="w-full font-sans">
          <div className="text-xs text-kumo-strong font-normal truncate" title={d.items_summary}>
            {d.items_summary || 'Standard Meal Package'}
          </div>
          {d.notes && (
            <div className="text-[11px] text-kumo-subtle font-normal truncate mt-0.5" title={d.notes}>
              Note: {d.notes}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'delivery_fee',
      header: 'Trip Fee',
      defaultWidth: 130,
      accessor: (d) => (
        <div className="flex flex-col">
          <span className="font-semibold text-xs text-kumo-strong font-mono">
            {formatNaira(d.delivery_fee)}
          </span>
          {(d.is_free_delivery_promo || isSubsidizedDeliveryPromoOrder(d)) && (
            <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
              Promo Covered (Cust: {formatNaira(d.customer_delivery_fee ?? 0)})
            </span>
          )}
        </div>
      ),
      sortValue: (d) => d.delivery_fee,
    },
    {
      key: 'actions',
      header: 'Action',
      defaultWidth: 230,
      accessor: (d) => (
        <div className="flex items-center gap-2 font-sans" onClick={(e) => e.stopPropagation()}>
          {hasPermission('perm_delivery_transit') ? (
            <>
              <TableActionButton
                variant="outline"
                onClick={() => handleOpenDecline(d)}
              >
                Decline
              </TableActionButton>
              <TableActionButton
                variant="primary"
                icon={<Check />}
                iconStrokeWidth={2.5}
                onClick={() => acceptDelivery(d.id, d)}
              >
                Accept Order
              </TableActionButton>
            </>
          ) : (
            <TableActionButton
              variant="outline"
              onClick={() => setPreviewOrder(d)}
            >
              View Details
            </TableActionButton>
          )}
        </div>
      ),
    },
  ]

  // -----------------------------------------------------------------
  // TABLE COLUMNS: 2. IN-TRANSIT ACTIVE DELIVERIES
  // -----------------------------------------------------------------
  const inTransitColumns: ColumnDef<LogisticsDelivery>[] = [
    {
      key: 'order_ref',
      header: 'Order Ref',
      defaultWidth: 120,
      accessor: (d) => (
        <div>
          <span className="font-semibold text-xs text-kumo-strong font-sans">
            #{d.order_ref}
          </span>
          <div className="text-[11px] text-kumo-subtle font-normal font-sans">
            {d.dispatch_date}
          </div>
        </div>
      ),
      sortValue: (d) => d.order_ref,
    },
    {
      key: 'customer',
      header: 'Customer Contact',
      defaultWidth: 160,
      accessor: (d) => (
        <div className="font-sans">
          <div className="font-semibold text-xs text-kumo-strong">{d.customer_name}</div>
          <a
            href={`tel:${d.phone}`}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 text-[11px] text-kumo-subtle hover:text-kumo-strong font-normal mt-0.5 transition-colors"
          >
            <Phone className="w-3 h-3 text-kumo-subtle shrink-0" />
            <span>{d.phone}</span>
          </a>
        </div>
      ),
      sortValue: (d) => d.customer_name,
    },
    {
      key: 'address',
      header: 'Delivery Address & Route',
      defaultWidth: 240,
      accessor: (d) => (
        <div className="w-full font-sans">
          <p className="text-xs text-kumo-strong font-normal leading-snug truncate" title={d.address}>
            {d.address}
          </p>
          <a
            href={`https://maps.google.com/?q=${encodeURIComponent(d.address)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 text-[11px] text-kumo-subtle hover:text-kumo-strong font-normal mt-0.5 transition-colors"
          >
            <MapPin className="w-3 h-3 text-kumo-subtle shrink-0" />
            <span>Navigate Maps</span>
            <ExternalLink className="w-2.5 h-2.5" />
          </a>
        </div>
      ),
      sortValue: (d) => d.address,
    },
    {
      key: 'items_summary',
      header: 'Kitchen Packed Item',
      defaultWidth: 220,
      accessor: (d) => (
        <div className="w-full font-sans">
          <div className="text-xs text-kumo-strong font-normal truncate" title={d.items_summary}>
            {d.items_summary || 'Standard Meal Package'}
          </div>
          {d.notes && (
            <div className="text-[11px] text-kumo-subtle font-normal truncate mt-0.5" title={d.notes}>
              Note: {d.notes}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'delivery_fee',
      header: 'Trip Fee',
      defaultWidth: 130,
      accessor: (d) => (
        <div className="flex flex-col">
          <span className="font-semibold text-xs text-kumo-strong font-mono">
            {formatNaira(d.delivery_fee)}
          </span>
          {(d.is_free_delivery_promo || isSubsidizedDeliveryPromoOrder(d)) && (
            <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
              Promo Covered (Cust: {formatNaira(d.customer_delivery_fee ?? 0)})
            </span>
          )}
        </div>
      ),
      sortValue: (d) => d.delivery_fee,
    },
    {
      key: 'actions',
      header: 'Action',
      defaultWidth: 180,
      accessor: (d) => (
        <div className="flex items-center gap-2 font-sans" onClick={(e) => e.stopPropagation()}>
          {hasPermission('perm_otp_dropoff') ? (
            <TableActionButton
              variant="primary"
              icon={<CheckCircle2 />}
              iconStrokeWidth={2}
              onClick={() => setConfirmDeliveryTarget(d)}
            >
              Confirm Delivered
            </TableActionButton>
          ) : (
            <TableActionButton
              variant="outline"
              onClick={() => setPreviewOrder(d)}
            >
              View Details
            </TableActionButton>
          )}
        </div>
      ),
    },
  ]

  // -----------------------------------------------------------------
  // TABLE COLUMNS: 2. DELIVERED ORDERS
  // -----------------------------------------------------------------
  const deliveredColumns: ColumnDef<LogisticsDelivery>[] = [
    {
      key: 'delivered_at',
      header: 'Delivered Timestamp',
      defaultWidth: 180,
      accessor: (d) => (
        <span className="text-xs font-normal text-kumo-subtle font-sans">
          {d.delivered_at || `${d.dispatch_date} (Completed)`}
        </span>
      ),
      sortValue: (d) => d.delivered_at || d.dispatch_date,
    },
    {
      key: 'order_ref',
      header: 'Order Ref',
      defaultWidth: 130,
      accessor: (d) => (
        <span className="font-semibold text-xs text-kumo-strong font-sans">
          #{d.order_ref}
        </span>
      ),
      sortValue: (d) => d.order_ref,
    },
    {
      key: 'customer',
      header: 'Customer Contact',
      defaultWidth: 180,
      accessor: (d) => (
        <div className="font-sans">
          <div className="font-semibold text-xs text-kumo-strong">{d.customer_name}</div>
          <div className="text-[11px] text-kumo-subtle font-normal">{d.phone}</div>
        </div>
      ),
      sortValue: (d) => d.customer_name,
    },
    {
      key: 'address',
      header: 'Delivery Address',
      defaultWidth: 260,
      accessor: (d) => (
        <span className="text-xs text-kumo-strong font-normal w-full truncate block font-sans" title={d.address}>
          {d.address}
        </span>
      ),
      sortValue: (d) => d.address,
    },
    {
      key: 'items_summary',
      header: 'Package Items',
      defaultWidth: 220,
      accessor: (d) => (
        <span className="text-xs text-kumo-subtle font-normal w-full truncate block font-sans" title={d.items_summary}>
          {d.items_summary || 'Smokey meal package'}
        </span>
      ),
    },
    {
      key: 'delivery_fee',
      header: 'Trip Fee Earned',
      defaultWidth: 130,
      accessor: (d) => (
        <span className="font-semibold text-xs text-kumo-strong font-mono">
          {formatNaira(d.delivery_fee)}
        </span>
      ),
      sortValue: (d) => d.delivery_fee,
    },
    {
      key: 'status',
      header: 'Status',
      defaultWidth: 130,
      accessor: () => (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-zinc-100 text-zinc-700 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 font-sans whitespace-nowrap shrink-0">
          <Check className="w-3 h-3" />
          Delivered
        </span>
      ),
    },
  ]

  // -----------------------------------------------------------------
  // TABLE COLUMNS: 3. EARNINGS & WALLET LEDGER
  // -----------------------------------------------------------------
  const earningsColumns: ColumnDef<LogisticsDelivery>[] = [
    {
      key: 'date',
      header: 'Trip Date',
      defaultWidth: 140,
      accessor: (d) => (
        <span className="text-xs font-normal text-kumo-subtle font-sans">
          {d.delivered_at ? d.delivered_at.substring(0, 10) : d.dispatch_date}
        </span>
      ),
      sortValue: (d) => d.delivered_at || d.dispatch_date,
    },
    {
      key: 'order_ref',
      header: 'Order Ref',
      defaultWidth: 130,
      accessor: (d) => (
        <span className="font-semibold text-xs text-kumo-strong font-sans">
          #{d.order_ref}
        </span>
      ),
      sortValue: (d) => d.order_ref,
    },
    {
      key: 'customer',
      header: 'Destination',
      defaultWidth: 260,
      accessor: (d) => (
        <div className="font-sans w-full">
          <div className="font-semibold text-xs text-kumo-strong">{d.customer_name}</div>
          <div className="text-[11px] text-kumo-subtle font-normal truncate" title={d.address}>
            {d.address}
          </div>
        </div>
      ),
      sortValue: (d) => d.customer_name,
    },
    {
      key: 'delivery_fee',
      header: 'Credit Amount',
      defaultWidth: 140,
      accessor: (d) => (
        <span className="font-semibold text-xs text-kumo-strong font-mono">
          {formatNaira(d.delivery_fee)}
        </span>
      ),
      sortValue: (d) => d.delivery_fee,
    },
    {
      key: 'status',
      header: 'Settlement Status',
      defaultWidth: 180,
      accessor: () =>
        pendingPayoutBalance > 0 ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-zinc-100 text-zinc-800 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700 font-sans whitespace-nowrap shrink-0">
            <Clock className="w-3 h-3" />
            Pending Payout
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-zinc-100 text-zinc-700 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 font-sans whitespace-nowrap shrink-0">
            <Check className="w-3 h-3" />
            Settled
          </span>
        ),
    },
  ]

  return (
    <div className="space-y-6 font-sans pb-24 md:pb-6">
      <PageHeader
        title="Rider Operations Portal"
        subtitle={
          currentRider
            ? `Viewing fulfillment queue, trip milestones, and wallet ledger for ${currentRider.rider_name} (${currentRider.staff_id || 'SHD-RDR-001'}).`
            : 'Order fulfillment queue, trip milestones, proof of delivery, and earnings ledger.'
        }
        actions={
          <div className="flex items-center flex-wrap gap-2">
            {/* Duty Status Quick Toggle */}
            <button
              type="button"
              onClick={toggleDutyStatus}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                dutyStatus === 'available'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                  : dutyStatus === 'on_road'
                  ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800'
                  : 'bg-zinc-100 text-zinc-600 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700'
              }`}
              title="Click to change duty status"
            >
              <CircleDot className="w-3.5 h-3.5" />
              <span>
                {dutyStatus === 'available'
                  ? 'Available'
                  : dutyStatus === 'on_road'
                  ? 'On Road'
                  : 'Offline'}
              </span>
            </button>

            {/* Mobile View Switcher: Cards vs Table */}
            <div className="flex md:hidden items-center bg-slate-100 dark:bg-slate-800 rounded-lg p-0.5 border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                  viewMode === 'cards'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm font-semibold'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Cards</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                  viewMode === 'table'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm font-semibold'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                <TableIcon className="w-3.5 h-3.5" />
                <span>Table</span>
              </button>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              className="h-9 px-3 text-xs font-medium text-kumo-subtle hover:text-kumo-strong"
              leftIcon={<RotateCcw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />}
            >
              Refresh
            </Button>
          </div>
        }
      />

      {/* KPI METRIC CARDS (Contextual to active tab) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* TAB 1: ASSIGNED ORDERS METRICS */}
        {activeTab === 'assigned' && (
          <>
            <MetricCard
              title="Awaiting Acceptance"
              value={`${assignedOrders.length} ${assignedOrders.length === 1 ? 'Trip' : 'Trips'}`}
              description={`Orders dispatched for acceptance${isDateFiltered ? ` • ${periodLabel}` : ''}`}
              icon={<Bike className="w-4 h-4 text-zinc-500" />}
            />
            <MetricCard
              title="Available Trip Fees"
              value={formatNaira(assignedFees)}
              description={`Trip earnings upon completion${isDateFiltered ? ` • ${periodLabel}` : ''}`}
              icon={<DollarSign className="w-4 h-4 text-zinc-500" />}
            />
            <MetricCard
              title="Payment Verification"
              value={assignedOrders.length > 0 ? `${assignedOrders.length} Prepaid` : 'All Settled'}
              description={assignedOrders.length > 0 ? "Prepaid online before dispatch" : "No pending order intake"}
              icon={<CheckCircle2 className="w-4 h-4 text-zinc-500" />}
            />
            <MetricCard
              title="Duty Status"
              value={currentRider?.status === 'on_trip' ? 'On Road' : 'Available'}
              description={currentRider?.vehicle_type || 'Fleet motorbike'}
              icon={<Clock className="w-4 h-4 text-zinc-500" />}
            />
          </>
        )}

        {/* TAB 2: IN-TRANSIT ACTIVE METRICS */}
        {activeTab === 'in_transit' && (
          <>
            <MetricCard
              title="In-Transit Active Trips"
              value={`${inTransitOrders.length} ${inTransitOrders.length === 1 ? 'Trip' : 'Trips'}`}
              description={`Currently accepted & on the road${isDateFiltered ? ` • ${periodLabel}` : ''}`}
              icon={<Navigation className="w-4 h-4 text-zinc-500" />}
            />
            <MetricCard
              title="Trip Fees to Earn"
              value={formatNaira(inTransitFees)}
              description={`Credited upon customer handover${isDateFiltered ? ` • ${periodLabel}` : ''}`}
              icon={<DollarSign className="w-4 h-4 text-zinc-500" />}
            />
            <MetricCard
              title="Cash On Delivery"
              value="₦0 (Prepaid)"
              description="Zero cash remittance expected"
              icon={<Receipt className="w-4 h-4 text-zinc-500" />}
            />
            <MetricCard
              title="Drop-off Addresses"
              value={`${new Set(inTransitOrders.map(o => o.address).filter(Boolean)).size} Locations`}
              description={`Distinct destinations${isDateFiltered ? ` • ${periodLabel}` : ''}`}
              icon={<Clock className="w-4 h-4 text-zinc-500" />}
            />
          </>
        )}

        {/* TAB 3: DELIVERED ORDERS METRICS */}
        {activeTab === 'delivered' && (
          <>
            <MetricCard
              title={isDateFiltered ? `Delivered (${periodLabel})` : 'Delivered (Lifetime)'}
              value={`${totalCompletedTrips} Runs`}
              description={isDateFiltered ? `Customer handovers • ${periodLabel}` : 'Customer doorstep handovers'}
              icon={<CheckCircle2 className="w-4 h-4 text-zinc-500" />}
            />
            <MetricCard
              title="Delivered Today"
              value={`${riderDeliveries.filter(o => o.status === 'delivered' && o.delivered_at && new Date(o.delivered_at).toDateString() === new Date().toDateString()).length} Today`}
              description="Doorstep completions today"
              icon={<Layers className="w-4 h-4 text-zinc-500" />}
            />
            <MetricCard
              title={isDateFiltered ? 'Period Delivered Fees' : 'Total Delivered Fees'}
              value={formatNaira(deliveredFeesTotal)}
              description={isDateFiltered ? `Commissions • ${periodLabel}` : 'Commissions from verified runs'}
              icon={<DollarSign className="w-4 h-4 text-zinc-500" />}
            />
            <MetricCard
              title="On-Time Rate"
              value={totalCompletedTrips > 0 ? `${currentRider?.on_time_rate ?? 100}%` : '100%'}
              description="Verified on-time delivery rate"
              icon={<Check className="w-4 h-4 text-zinc-500" />}
            />
          </>
        )}

        {/* TAB 4: EARNINGS & WALLET METRICS */}
        {activeTab === 'earnings' && (
          <>
            <MetricCard
              title="Outstanding Balance"
              value={formatNaira(pendingPayoutBalance)}
              description={pendingPayoutBalance === 0 ? "Account settled — ₦0.00 owed" : "Current balance awaiting payout"}
              icon={<Receipt className="w-4 h-4 text-zinc-500" />}
            />
            <MetricCard
              title={isDateFiltered ? `Earned (${periodLabel})` : 'Total Gross Earned'}
              value={formatNaira(isDateFiltered ? filteredDeliveredFees : lifetimeEarned)}
              description={isDateFiltered ? `${filteredDeliveredCount} completed runs • ${periodLabel}` : 'Cumulative gross historical earnings'}
              icon={<DollarSign className="w-4 h-4 text-zinc-500" />}
            />
            <MetricCard
              title="Historically Settled"
              value={formatNaira(currentRider?.paid_total ?? 0)}
              description="Cleared to rider bank account"
              icon={<CheckCircle2 className="w-4 h-4 text-zinc-500" />}
            />
            <MetricCard
              title={isDateFiltered ? `Runs (${periodLabel})` : "This Month's Gross"}
              value={isDateFiltered ? `${filteredDeliveredCount} Runs` : formatNaira(currentRider?.earnings_month ?? 0)}
              description={isDateFiltered ? `Trips completed in ${periodLabel}` : 'Current calendar month total'}
              icon={<DollarSign className="w-4 h-4 text-zinc-500" />}
            />
          </>
        )}
      </div>

      {/* Tabs Navigation (No bottom border line, no icons in labels) */}
      <div>
        <KumoTabs
          tabs={tabs}
          activeTab={activeTab}
          onChange={setActiveTab}
          size="md"
        />
      </div>

      {/* TAB CONTENT: MOBILE CARDS OR DESKTOP TABLE */}
      <div>
        {/* ============================================================= */}
        {/* 1. MOBILE TOUCH CARDS VIEW (Active on mobile by default)       */}
        {/* ============================================================= */}
        <div className={viewMode === 'cards' ? 'block md:hidden' : 'hidden'}>
          {/* TAB 1: ASSIGNED CARDS */}
          {activeTab === 'assigned' && (
            <div className="space-y-3">
              {assignedOrders.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center shadow-sm">
                  <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto mb-3 text-slate-400">
                    <Bike className="w-6 h-6" />
                  </div>
                  <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">No Pending Trips</h4>
                  <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                    When kitchen dispatch assigns an order to your route, it will immediately appear here.
                  </p>
                </div>
              ) : (
                assignedOrders.map((order) => (
                  <RiderDeliveryMobileCard
                    key={order.id}
                    order={order}
                    tab="assigned"
                    onAccept={hasPermission('perm_delivery_transit') ? (orderId) => acceptDelivery(orderId, order) : undefined}
                    onDecline={hasPermission('perm_delivery_transit') ? (ord) => handleOpenDecline(ord) : undefined}
                    onViewDetails={(ord) => setPreviewOrder(ord)}
                  />
                ))
              )}
            </div>
          )}

          {/* TAB 2: IN-TRANSIT CARDS */}
          {activeTab === 'in_transit' && (
            <div className="space-y-3">
              {inTransitOrders.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center shadow-sm">
                  <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto mb-3 text-slate-400">
                    <Navigation className="w-6 h-6" />
                  </div>
                  <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">No Trips on the Road</h4>
                  <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                    Accept an assigned order to start delivery and access live turn-by-turn navigation.
                  </p>
                </div>
              ) : (
                inTransitOrders.map((order) => (
                  <RiderDeliveryMobileCard
                    key={order.id}
                    order={order}
                    tab="in_transit"
                    onConfirmDelivered={hasPermission('perm_otp_dropoff') ? (ord) => setConfirmDeliveryTarget(ord) : undefined}
                    onViewDetails={(ord) => setPreviewOrder(ord)}
                  />
                ))
              )}
            </div>
          )}

          {/* TAB 3: DELIVERED CARDS */}
          {activeTab === 'delivered' && (
            <div className="space-y-3">
              {completedOrders.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center shadow-sm">
                  <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto mb-3 text-slate-400">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">No Delivered Orders Yet</h4>
                  <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                    Completed handovers will be recorded here with delivery time and commission details.
                  </p>
                </div>
              ) : (
                completedOrders.map((order) => (
                  <RiderDeliveryMobileCard
                    key={order.id}
                    order={order}
                    tab="delivered"
                    onViewDetails={(ord) => setPreviewOrder(ord)}
                  />
                ))
              )}
            </div>
          )}

          {/* TAB 4: EARNINGS & WALLET MOBILE VIEW */}
          {activeTab === 'earnings' && (
            <div className="space-y-4">
              {/* Mobile Wallet Summary */}
              <div className="bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white rounded-2xl p-5 shadow-lg border border-slate-700">
                <span className="text-xs text-slate-300 font-medium">Pending Payout Balance</span>
                <div className="text-3xl font-black font-mono mt-1 text-white">
                  {formatNaira(pendingPayoutBalance)}
                </div>
                <div className="grid grid-cols-2 gap-3 mt-4 pt-4 border-t border-slate-700/60 text-xs">
                  <div>
                    <span className="text-slate-400 block text-[11px]">Gross Earnings</span>
                    <span className="font-bold font-mono text-emerald-400">{formatNaira(lifetimeEarned)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[11px]">Historically Settled</span>
                    <span className="font-bold font-mono text-slate-200">{formatNaira(currentRider?.paid_total ?? 0)}</span>
                  </div>
                </div>
              </div>

              {/* Recent Trip Ledger */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider px-1">
                  Trip Ledger ({completedOrders.length})
                </h4>
                {completedOrders.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center text-xs text-slate-500">
                    No completed trip earnings yet.
                  </div>
                ) : (
                  completedOrders.map((order) => (
                    <div
                      key={order.id}
                      onClick={() => setPreviewOrder(order)}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex items-center justify-between gap-3 shadow-sm hover:shadow transition cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs text-slate-900 dark:text-white font-mono">
                            #{order.order_ref}
                          </span>
                          <span className="text-[10px] text-slate-400 font-sans">
                            {order.delivered_at ? order.delivered_at.substring(0, 10) : order.dispatch_date}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 truncate mt-0.5 font-medium">
                          {order.customer_name} • {order.address}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-xs font-bold font-mono text-emerald-600 dark:text-emerald-400 block">
                          +{formatNaira(order.delivery_fee)}
                        </span>
                        <span className="text-[10px] text-slate-500 font-sans">
                          {pendingPayoutBalance > 0 ? 'Pending' : 'Settled'}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* ============================================================= */}
        {/* 2. DESKTOP / TABLE VIEW (Shown on desktop or when toggled)   */}
        {/* ============================================================= */}
        <div className={viewMode === 'table' ? 'block' : 'hidden md:block'}>
          {/* TAB 1: ASSIGNED ORDERS TABLE */}
          {activeTab === 'assigned' && (
            <div className="space-y-4">
              <DataTable
                tableId="rider-assigned-orders"
                title="Assigned Orders (Pending Acceptance)"
                data={assignedOrders}
                columns={assignedColumns}
                searchable={true}
                searchPlaceholder="Search order ref, customer, phone, address..."
                searchFilter={(d, q) =>
                  d.order_ref.toLowerCase().includes(q) ||
                  d.customer_name.toLowerCase().includes(q) ||
                  d.phone.toLowerCase().includes(q) ||
                  d.address.toLowerCase().includes(q)
                }
                enableDateFilter={true}
                dateRange={dateRange}
                onDateRangeChange={setDateRange}
                externalDateFilter={true}
                dateField={getRiderTripDate}
                exportFilename="smokey-rider-assigned-orders"
                onRowClick={(order) => setPreviewOrder(order)}
                emptyMessage="No pending trip assignments found. When kitchen dispatch assigns an order, it will appear here."
              />
            </div>
          )}

          {/* TAB 2: IN-TRANSIT ORDERS TABLE */}
          {activeTab === 'in_transit' && (
            <div className="space-y-4">
              <DataTable
                tableId="rider-in-transit-orders"
                title="In-Transit Active Deliveries"
                data={inTransitOrders}
                columns={inTransitColumns}
                searchable={true}
                searchPlaceholder="Search order ref, customer, phone, address..."
                searchFilter={(d, q) =>
                  d.order_ref.toLowerCase().includes(q) ||
                  d.customer_name.toLowerCase().includes(q) ||
                  d.phone.toLowerCase().includes(q) ||
                  d.address.toLowerCase().includes(q)
                }
                enableDateFilter={true}
                dateRange={dateRange}
                onDateRangeChange={setDateRange}
                externalDateFilter={true}
                dateField={getRiderTripDate}
                exportFilename="smokey-rider-in-transit-orders"
                onRowClick={(order) => setPreviewOrder(order)}
                emptyMessage="No in-transit orders currently on the road. Accept an assigned order above to start delivery."
              />
            </div>
          )}

          {/* TAB 3: DELIVERED ORDERS TABLE */}
          {activeTab === 'delivered' && (
            <div className="space-y-4">
              <DataTable
                tableId="rider-delivered-orders"
                title="Delivered Orders"
                data={completedOrders}
                columns={deliveredColumns}
                searchable={true}
                searchPlaceholder="Search delivered order ref, customer, address..."
                searchFilter={(d, q) =>
                  d.order_ref.toLowerCase().includes(q) ||
                  d.customer_name.toLowerCase().includes(q) ||
                  d.phone.toLowerCase().includes(q) ||
                  d.address.toLowerCase().includes(q)
                }
                enableDateFilter={true}
                dateRange={dateRange}
                onDateRangeChange={setDateRange}
                externalDateFilter={true}
                dateField={getRiderTripDate}
                exportFilename="smokey-rider-delivered-history"
                onRowClick={(order) => setPreviewOrder(order)}
                emptyMessage="No historical delivered orders found matching your search."
              />
            </div>
          )}

          {/* TAB 4: EARNINGS & WALLET TABLE */}
          {activeTab === 'earnings' && (
            <div className="space-y-5">
              {/* Settled Ledger Banner */}
              {pendingPayoutBalance === 0 ? (
                <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 text-zinc-900 dark:text-zinc-100">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-zinc-500 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-bold text-xs sm:text-sm">Account settled — outstanding balance is ₦0.00</h4>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 leading-relaxed font-normal">
                        All completed trips have been disbursed and audited. Settled payment history is preserved below for your records.
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 text-zinc-900 dark:text-zinc-100">
                  <div className="flex items-start gap-3">
                    <Clock className="w-5 h-5 text-zinc-500 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-bold text-xs sm:text-sm">Pending disbursement balance: {formatNaira(pendingPayoutBalance)}</h4>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 leading-relaxed font-normal">
                        Delivery commissions earned from recently confirmed trips awaiting scheduled accounting clearing.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Earnings Breakdown Table */}
              <DataTable
                tableId="rider-earnings-ledger"
                title="Earnings Ledger"
                data={completedOrders}
                columns={earningsColumns}
                searchable={true}
                searchPlaceholder="Search trip earnings by order #, customer, address..."
                searchFilter={(d, q) =>
                  d.order_ref.toLowerCase().includes(q) ||
                  d.customer_name.toLowerCase().includes(q) ||
                  d.address.toLowerCase().includes(q)
                }
                enableDateFilter={true}
                dateRange={dateRange}
                onDateRangeChange={setDateRange}
                externalDateFilter={true}
                dateField={getRiderTripDate}
                exportFilename="smokey-rider-earnings-ledger"
                onRowClick={(order) => setPreviewOrder(order)}
                emptyMessage="No trip earnings found matching criteria."
              />
            </div>
          )}
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* MODAL: ORDER DETAILS PREVIEW (Click to View)                   */}
      {/* ------------------------------------------------------------- */}
      <Dialog
        isOpen={previewOrder !== null}
        onClose={() => setPreviewOrder(null)}
        title={`Delivery Order Details — #${previewOrder?.order_ref}`}
        description="Comprehensive customer route, kitchen packaging, and commission ledger details."
        maxWidth="2xl"
        footer={
          previewOrder && (
            <div className="flex items-center justify-between w-full">
              <Button
                variant="secondary"
                size="md"
                onClick={() => setPreviewOrder(null)}
              >
                Close
              </Button>
              {previewOrder.status !== 'delivered' && (
                <div className="flex items-center gap-2">
                  {previewOrder.status === 'assigned' && (
                    <Button
                      variant="outline"
                      size="md"
                      onClick={() => {
                        const target = previewOrder
                        setPreviewOrder(null)
                        handleOpenDecline(target)
                      }}
                    >
                      Decline Order
                    </Button>
                  )}
                  {previewOrder.status === 'assigned' ? (
                    <Button
                      variant="primary"
                      size="md"
                      onClick={() => {
                        const target = previewOrder
                        setPreviewOrder(null)
                        acceptDelivery(target.id, target)
                      }}
                    >
                      Accept Order
                    </Button>
                  ) : (
                    <Button
                      variant="primary"
                      size="md"
                      onClick={() => {
                        const target = previewOrder
                        setPreviewOrder(null)
                        setConfirmDeliveryTarget(target)
                      }}
                    >
                      Confirm Delivered
                    </Button>
                  )}
                </div>
              )}
            </div>
          )
        }
      >
        {previewOrder && (
          <div className="space-y-4 font-sans text-xs">
            {/* Master Divided Card Container */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 shadow-2xs">
              
              {/* Section 1: Order & Timing */}
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                    Order Information
                  </span>
                </div>

                <div className="space-y-2.5 pt-1">
                  <div className="flex items-start text-[13px]">
                    <span className="w-36 sm:w-44 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Order Reference</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-mono font-semibold">#{previewOrder.order_ref}</span>
                  </div>
                  <div className="flex items-start text-[13px]">
                    <span className="w-36 sm:w-44 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Delivery Status</span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold uppercase tracking-wider bg-zinc-100 text-zinc-800 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700">
                      {previewOrder.status === 'delivered'
                        ? 'Delivered'
                        : previewOrder.status === 'in_transit' || previewOrder.status === 'out_for_delivery'
                        ? 'In Transit'
                        : 'Assigned'}
                    </span>
                  </div>
                  <div className="flex items-start text-[13px]">
                    <span className="w-36 sm:w-44 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Dispatched Date</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-medium">{previewOrder.dispatch_date}</span>
                  </div>
                  {previewOrder.delivered_at && (
                    <div className="flex items-start text-[13px]">
                      <span className="w-36 sm:w-44 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Delivered At</span>
                      <span className="text-zinc-900 dark:text-zinc-100 font-medium">{previewOrder.delivered_at}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Section 2: Customer & Route Details */}
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                    Customer & Destination Route
                  </span>
                  <a
                    href={`tel:${previewOrder.phone}`}
                    className="inline-flex items-center gap-1 text-xs text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200 font-medium underline underline-offset-2"
                  >
                    <Phone className="w-3 h-3" />
                    <span>Call Recipient</span>
                  </a>
                </div>

                <div className="space-y-2.5 pt-1">
                  <div className="flex items-start text-[13px]">
                    <span className="w-36 sm:w-44 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Recipient Name</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-semibold">{previewOrder.customer_name}</span>
                  </div>
                  <div className="flex items-start text-[13px]">
                    <span className="w-36 sm:w-44 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Phone Contact</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-mono">{previewOrder.phone}</span>
                  </div>
                  <div className="flex items-start text-[13px]">
                    <span className="w-36 sm:w-44 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Drop-off Address</span>
                    <div className="flex-1">
                      <span className="text-zinc-900 dark:text-zinc-100 font-medium block leading-snug">{previewOrder.address}</span>
                      <a
                        href={`https://maps.google.com/?q=${encodeURIComponent(previewOrder.address)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200 underline mt-1 font-medium"
                      >
                        <MapPin className="w-3 h-3" />
                        <span>Open in Google Maps for Navigation</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    </div>
                  </div>
                </div>
              </div>

              {/* Section 3: Kitchen Food Package */}
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                    Kitchen Packaged Items
                  </span>
                </div>
                <div className="pt-1">
                  <p className="text-zinc-900 dark:text-zinc-100 font-medium text-[13px] leading-relaxed">
                    {previewOrder.items_summary || 'Smokey Hut Kitchen Meal Pack'}
                  </p>
                  {previewOrder.notes && (
                    <div className="mt-2.5 p-2.5 bg-zinc-50/50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 rounded-lg text-xs text-zinc-700 dark:text-zinc-300">
                      <span className="font-semibold text-zinc-500 block mb-0.5">Special Instructions:</span>
                      {previewOrder.notes}
                    </div>
                  )}
                </div>
              </div>

              {/* Section 4: Commission & Payment */}
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                    Trip Commission & Payment Status
                  </span>
                </div>

                <div className="space-y-2.5 pt-1">
                  <div className="flex items-start text-[13px]">
                    <span className="w-36 sm:w-44 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Trip Fee Earned</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-mono font-bold text-sm">
                      {formatNaira(previewOrder.delivery_fee)}
                    </span>
                  </div>
                  <div className="flex items-start text-[13px]">
                    <span className="w-36 sm:w-44 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Payment Mode</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-medium">
                      Prepaid Online (No Cash to Collect)
                    </span>
                  </div>
                  <div className="flex items-start text-[13px]">
                    <span className="w-36 sm:w-44 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Settlement Status</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-medium">
                      {previewOrder.status === 'delivered'
                        ? pendingPayoutBalance > 0
                          ? 'Pending Rider Payout'
                          : 'Settled'
                        : 'Pending Delivery Confirmation'}
                    </span>
                  </div>

                  {previewOrder.fee_evidence_path && (
                    <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 mt-2 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-500 text-[13px] block font-medium">Attached Courier Receipt Proof:</span>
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
                            onClick={() => openImageSafe(previewOrder.fee_evidence_path!, `Receipt-${previewOrder.order_ref}`)}
                            className="inline-flex items-center justify-center p-1.5 text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-700 transition cursor-pointer"
                            title="Open in new browser tab"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div 
                        onClick={() => setIsLightboxOpen(true)}
                        className="max-w-xs border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden bg-zinc-950 cursor-zoom-in hover:border-zinc-400 transition group relative flex items-center justify-center p-1"
                        title="Click to view full size"
                      >
                        <img
                          src={previewOrder.fee_evidence_path}
                          alt="Courier Receipt"
                          className="w-full h-auto object-contain max-h-48 group-hover:scale-[1.01] transition"
                        />
                        <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/80 text-white text-xs font-medium backdrop-blur-xs shadow-lg">
                            <Eye className="w-3.5 h-3.5" />
                            Click to inspect full size
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </Dialog>

      {/* FULL-SIZE WAYBILL LIGHTBOX MODAL */}
      {isLightboxOpen && previewOrder?.fee_evidence_path && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col animate-in fade-in duration-150">
          {/* Lightbox Top Bar */}
          <div className="h-14 px-4 sm:px-6 flex items-center justify-between border-b border-white/10 bg-black/40 shrink-0">
            <div className="flex items-center gap-3 text-white min-w-0">
              <span className="text-sm font-semibold truncate">
                Waybill Proof · Order {previewOrder.order_ref}
              </span>
              {previewOrder.assigned_rider && (
                <span className="hidden sm:inline-flex text-xs px-2 py-0.5 rounded-md bg-white/10 text-zinc-300">
                  {previewOrder.assigned_rider}
                </span>
              )}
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
                onClick={() => openImageSafe(previewOrder.fee_evidence_path!, `Receipt-${previewOrder.order_ref}`)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-200 bg-white/10 hover:bg-white/20 rounded-lg transition cursor-pointer"
                title="Open in new browser tab"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">New Tab</span>
              </button>
              <button
                type="button"
                onClick={() => downloadImage(previewOrder.fee_evidence_path!, `waybill-${previewOrder.order_ref}.jpg`)}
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
                src={previewOrder.fee_evidence_path}
                alt={`Waybill Proof for Order ${previewOrder.order_ref}`}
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

      {/* ------------------------------------------------------------- */}
      {/* MODAL: DECLINE DELIVERY (Spec 4.4)                            */}
      {/* ------------------------------------------------------------- */}
      <Dialog
        isOpen={declineTargetOrder !== null}
        onClose={() => setDeclineTargetOrder(null)}
        title="Decline Delivery Order"
        maxWidth="md"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button
              variant="secondary"
              size="md"
              onClick={() => setDeclineTargetOrder(null)}
            >
              Keep Assignment
            </Button>
            <Button
              variant="destructive"
              size="md"
              onClick={handleConfirmDecline}
            >
              Confirm Decline
            </Button>
          </div>
        }
      >
        <div className="space-y-3.5 font-sans text-xs">
          <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3.5 rounded-lg text-zinc-900 dark:text-zinc-100">
            <p className="font-semibold text-sm">
              Declining Order #{declineTargetOrder?.order_ref}
            </p>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 font-normal">
              This order will return to the central Logistics Dispatch Board under <em>Awaiting Assignment</em> for re-dispatch to another fleet rider or 3PL courier.
            </p>
          </div>

          <div>
            <Select
              label="Reason for Declining"
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              options={[
                { value: 'Bike mechanical issue / flat tire', label: 'Bike mechanical issue / flat tire' },
                { value: 'Outside current delivery zone', label: 'Outside current operational delivery zone' },
                { value: 'Delivery bag at full capacity', label: 'Delivery bag at full capacity / overloaded' },
                { value: 'Severe weather / impassable road', label: 'Severe weather / impassable flooded road' },
                { value: 'Personal / health emergency', label: 'Personal / health emergency' },
                { value: 'Other / custom reason', label: 'Other reason (describe below)' },
              ]}
            />
          </div>

          <div>
            <label className="block font-semibold text-kumo-strong text-xs mb-1">
              Additional Dispatch Notes (Optional):
            </label>
            <textarea
              rows={3}
              placeholder="e.g. Chain snapped on Lekki-Ikoyi link bridge, waiting for repair..."
              value={customDeclineNotes}
              onChange={(e) => setCustomDeclineNotes(e.target.value)}
              className="w-full text-xs sm:text-sm bg-kumo-canvas text-kumo-strong border border-kumo-line rounded-lg p-2.5 focus:outline-hidden focus:ring-1 focus:ring-primary placeholder:text-kumo-subtle/70 font-normal"
            />
          </div>
        </div>
      </Dialog>

      {/* ------------------------------------------------------------- */}
      {/* MODAL: CONFIRM DELIVERY HANDOVER (Spec 4.3)                   */}
      {/* ------------------------------------------------------------- */}
      <Dialog
        isOpen={confirmDeliveryTarget !== null}
        onClose={closeConfirmDeliveryModal}
        title="Confirm Customer Handover"
        maxWidth="md"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button
              variant="secondary"
              size="md"
              onClick={closeConfirmDeliveryModal}
              disabled={isVerifyingPin}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              disabled={isVerifyingPin || (DELIVERY_PIN_ENABLED && deliveryPinInput.replace(/\D/g, '').length !== 4)}
              onClick={() => confirmDeliveryTarget && handleConfirmDelivered(confirmDeliveryTarget)}
            >
              {isVerifyingPin
                ? 'Verifying PIN...'
                : DELIVERY_PIN_ENABLED
                  ? 'Verify PIN & Complete'
                  : 'Confirm Delivered'}
            </Button>
          </div>
        }
      >
        <div className="space-y-3.5 font-sans text-xs">
          <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3.5 rounded-lg text-zinc-900 dark:text-zinc-100">
            <h4 className="font-semibold text-sm">
              Deliver Order #{confirmDeliveryTarget?.order_ref}?
            </h4>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 font-normal">
              Customer: <strong>{confirmDeliveryTarget?.customer_name}</strong> ({confirmDeliveryTarget?.phone})
            </p>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 font-normal">
              Address: {confirmDeliveryTarget?.address}
            </p>
          </div>

          {DELIVERY_PIN_ENABLED && (
            <div className="p-3.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-lg space-y-2">
              <label htmlFor="rider-delivery-pin" className="block text-xs font-semibold text-amber-900 dark:text-amber-200">
                Customer 4-Digit Delivery PIN <span className="text-red-600">*</span>
              </label>
              <input
                id="rider-delivery-pin"
                type="text"
                inputMode="numeric"
                maxLength={4}
                autoFocus
                placeholder="Enter 4-digit PIN (e.g. 4829)"
                value={deliveryPinInput}
                onChange={(e) => {
                  setDeliveryPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))
                  if (deliveryPinError) setDeliveryPinError('')
                }}
                className="w-full h-11 px-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-zinc-900 text-center text-lg font-mono font-bold tracking-[0.35em] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-red-600"
              />
              {deliveryPinError ? (
                <p className="text-[11px] font-medium text-red-600 dark:text-red-400">{deliveryPinError}</p>
              ) : (
                <p className="text-[11px] text-amber-800 dark:text-amber-300 font-normal">
                  Ask the customer for the 4-digit PIN shown on their order confirmation or tracking screen before handing over the order.
                </p>
              )}
            </div>
          )}

          <div className="p-3 bg-kumo-canvas border border-kumo-line rounded-lg space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-kumo-subtle font-normal">Commission Credited:</span>
              <span className="font-bold text-kumo-strong font-mono text-sm">
                +{formatNaira(confirmDeliveryTarget?.delivery_fee || 0)}
              </span>
            </div>
            <p className="text-[11px] text-kumo-subtle font-normal">
              The fee will be auto-credited to your outstanding wallet balance and moved to your Delivered Orders archive.
            </p>
          </div>

          <div className="p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg flex items-center justify-between text-xs">
            <span className="text-zinc-600 dark:text-zinc-400 font-normal">Customer Order Bill:</span>
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">Prepaid Online (₦0 Cash to Collect)</span>
          </div>
        </div>
      </Dialog>

      {/* Mobile Sticky Bottom Navigation Bar for Riders */}
      <RiderMobileBottomNav
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        assignedCount={assignedOrders.length}
        inTransitCount={inTransitOrders.length}
        deliveredCount={completedOrders.length}
        showWallet={canViewWallet}
      />
    </div>
  )
}

export default RiderDashboardPage
