import React, { useState, useMemo, useEffect, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { useSmokeyOps, isRootSuperAdmin } from '@/context/SmokeyOpsContext'
import { LogisticsDelivery } from '@/lib/smokeyData'
import {
  canBackfillAssignedOrder,
  validateBackfillDeliveryInput,
  resolveHistoricalOrderDateYMD,
  toLagosDateYMD,
  buildLagosIsoTimestamp,
} from '@/lib/backfillDelivery'
import { BackfillDeliveredModal, type BackfillModalTarget } from './components/BackfillDeliveredModal'
import { HistoricalBackfillSection } from './components/HistoricalBackfillSection'
import {
  filterEligibleBulkExternal3PTransferOrders,
  summarizeBulkTransferOrders,
} from '@/lib/externalThirdPartyBulk'
import { MetricCard } from '@/components/ui/MetricCard'
import { DataTable, ColumnDef } from '@/components/ui/DataTable'
import { StatusBadge, StatusPill } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { OrderLocationBanner } from '@/components/ui/OrderLocationBanner'
import { ActionMenu, type ActionMenuItem } from '@/components/ui/ActionMenu'
import { TableActionButton } from '@/components/ui/TableActionButton'
import { PageHeader } from '@/components/ui/PageHeader'
import { KumoTabs } from '@/components/ui/KumoTabs'
import { Dialog } from '@/components/ui/Dialog'
import { Select } from '@/components/ui/Select'
import { Input } from '@/components/ui/Input'
import { Tooltip } from '@/components/ui/Tooltip'
import { Toggle } from '@/components/ui/Toggle'
import { FileUpload } from '@/components/ui/FileUpload'
import { type DateRange, isWithinDateRange } from '@/components/ui/DateRangePicker'
import { resolveDateRangeBounds, formatDateRangeLabel } from '@/lib/dateFilterUtils'
import { formatNaira, formatDate, parseOrderNotes } from '@/lib/utils'
import { 
  Truck, 
  Store,
  CheckCircle2, 
  Clock, 
  Navigation, 
  UserCheck, 
  DollarSign, 
  Phone, 
  MapPin, 
  AlertTriangle,
  Upload,
  X,
  Image as ImageIcon,
  FileText,
  Eye,
  ExternalLink,
  ZoomIn,
  ZoomOut,
  Download,
  MessageCircle,
  CalendarClock
} from 'lucide-react'
import { openImageSafe, downloadImage } from '@/lib/imageUtils'
import { OrderAgeBadge, useNowTick } from '@/components/ui/OrderAgeBadge'
import { CopyableText } from '@/components/ui/CopyableText'
import { computeOrderSla } from '@/lib/orderSla'
import { buildOutForDeliveryMessage, buildWhatsAppUrl } from '@/lib/whatsappTemplates'
import { cn } from '@/lib/utils'
import {
  getCanonicalOrderRef,
  extractNumericOrderId,
  deduplicateByOrderRef,
  isStorePickupOrder,
  getEffectiveRiderDeliveryFee,
  isFreeDeliveryPromoOrder,
  isSubsidizedDeliveryPromoOrder,
} from '@/lib/orderCanonical'
import { OPS_FRESH_START_CUTOFF } from '@/context/SmokeyOpsContext'
import { OrderQueries, OrderSyncManager, type OrderCursor, type AuthoritativeOrder } from '@/services/orders'
import { useOrderSearchRedirect, useSyncedOrderSearchParam } from '@/hooks/useOrderSearchRedirect'

function mapAuthoritativeToLogisticsDelivery(raw: AuthoritativeOrder, idx = 0): LogisticsDelivery {
  const items = Array.isArray(raw.order_items) && raw.order_items.length > 0
    ? raw.order_items.map((i: any) => `${i.qty || 1}x ${i.name || 'Item'}`).join(', ')
    : (raw.notes || 'Assorted Items')
  const st = String(raw.delivery_status || raw.status || '').toLowerCase()
  const rawRider = raw.rider_name && String(raw.rider_name).trim() !== '' && raw.rider_name !== 'Unassigned'
    ? String(raw.rider_name).trim()
    : null
  let status: LogisticsDelivery['status'] = 'pending'
  if (st.includes('deliver') || Boolean(raw.delivered_at)) status = 'delivered'
  else if ((st.includes('transit') || st.includes('out_for_delivery') || Boolean(raw.pickup_at)) && rawRider) status = 'in_transit'
  else if ((st.includes('assigned') || rawRider) && rawRider) status = 'assigned'

  const canonicalRef = getCanonicalOrderRef(raw)
  const numericId = extractNumericOrderId(raw.id ?? canonicalRef, 10000 + idx)

  return {
    id: numericId,
    delivery_ref: `DEL-${numericId}`,
    order_id: numericId,
    order_ref: canonicalRef,
    customer_name: raw.customer_name || 'Customer',
    phone: raw.customer_phone || 'N/A',
    address: raw.delivery_address || 'Lagos',
    assigned_rider: rawRider || 'Unassigned',
    assigned_rider_id: raw.rider_id ? Number(raw.rider_id) : undefined,
    rider_type: raw.rider_type || 'internal',
    third_party_provider: raw.third_party_provider || null,
    booked_fee: raw.booked_fee ? Number(raw.booked_fee) : null,
    total_amount: Number(raw.total) || 0,
    status,
    delivery_fee: getEffectiveRiderDeliveryFee(raw),
    base_delivery_fee: Number(raw.base_delivery_fee) || 0,
    delivery_zone: raw.delivery_zone || null,
    customer_delivery_fee: Number(raw.delivery_fee) || 0,
    is_free_delivery_promo: isFreeDeliveryPromoOrder(raw),
    dispatch_date:
      toLagosDateYMD(raw.delivered_at || raw.pickup_at || raw.scheduled_delivery_date || raw.created_at) ||
      (raw.created_at || new Date().toISOString()).split('T')[0],
    created_at: raw.created_at || null,
    packaged_at: raw.packaged_at || null,
    pickup_at: raw.pickup_at || null,
    delivered_at: raw.delivered_at || null,
    fee_evidence_path: raw.fee_evidence_path || null,
    fee_verify_status: (raw.fee_verify_status as any) || 'none',
    items_summary: items,
    notes: raw.notes || '',
  }
}

export const LogisticsBoardPage: React.FC = () => {
  const {
    logisticsDeliveries,
    riders,
    assignRider,
    unassignRider,
    confirmRiderCollect,
    markDelivered,
    backfillAssignedOrderDelivered,
    backfillOrderDispatch,
    transferOrderToExternalThirdParty,
    convertOrderToStorePickup,
    confirmPackagingOrder,
    refreshWebsiteOrders,
    showToast,
    hasPermission,
    currentAccount
  } = useSmokeyOps()
  const isSuperAdmin = isRootSuperAdmin(currentAccount)
  const [backfillTarget, setBackfillTarget] = useState<{ delivery: LogisticsDelivery; modalTarget: BackfillModalTarget } | null>(null)
  const [assignCustomDateEnabled, setAssignCustomDateEnabled] = useState(false)
  const [assignCustomDate, setAssignCustomDate] = useState(() => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }))
  const [assignCustomTime, setAssignCustomTime] = useState('18:00')
  const [assignMarkDelivered, setAssignMarkDelivered] = useState(true)
  const [assignBackfillReason, setAssignBackfillReason] = useState('')
  const [assignBackfillError, setAssignBackfillError] = useState('')
  const [isSubmittingAssign, setIsSubmittingAssign] = useState(false)

  const [activeTab, setActiveTab] = useState<'unassigned' | 'assigned'>('unassigned')
  const [activeSubTab, setActiveSubTab] = useState<'all' | 'in_transit' | 'delivered'>('all')
  const [showOverdueOnly, setShowOverdueOnly] = useState(false)
  const nowMs = useNowTick(30_000)

  const sortedInternalRiders = useMemo(
    () =>
      [...riders].sort((a, b) => {
        const aActive = a.status === 'active' ? 0 : 1
        const bActive = b.status === 'active' ? 0 : 1
        if (aActive !== bActive) return aActive - bActive
        const tripDiff = (a.active_assignments || 0) - (b.active_assignments || 0)
        if (tripDiff !== 0) return tripDiff
        return a.rider_name.localeCompare(b.rider_name)
      }),
    [riders]
  )

  const [batchAssignTargets, setBatchAssignTargets] = useState<LogisticsDelivery[]>([])
  const [batchRiderId, setBatchRiderId] = useState<number>(() => riders[0]?.rider_user_id || 513)
  const [isBatchAssigning, setIsBatchAssigning] = useState(false)
  const [batchExternal3PTargets, setBatchExternal3PTargets] = useState<LogisticsDelivery[]>([])
  const [batchExternal3PReason, setBatchExternal3PReason] = useState('')
  const [batchExternal3PBackfillEnabled, setBatchExternal3PBackfillEnabled] = useState(false)
  const [batchExternal3PBackfillDate, setBatchExternal3PBackfillDate] = useState(() =>
    new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' })
  )
  const [batchExternal3PBackfillTime, setBatchExternal3PBackfillTime] = useState('18:00')
  const [batchExternal3PError, setBatchExternal3PError] = useState('')
  const [isBatchExternal3PTransferring, setIsBatchExternal3PTransferring] = useState(false)
  const [batchExternal3PProgress, setBatchExternal3PProgress] = useState<{ done: number; total: number } | null>(null)
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false)
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false)
  const [selectedDelivery, setSelectedDelivery] = useState<LogisticsDelivery | null>(null)
  const [selectedDetailsDelivery, setSelectedDetailsDelivery] = useState<LogisticsDelivery | null>(null)

  const handleOpenDetails = (d: LogisticsDelivery) => {
    setSelectedDetailsDelivery(d)
    setIsDetailsModalOpen(true)
  }

  // Assign Form State
  const [riderType, setRiderType] = useState<'internal' | 'third_party' | 'external_third_party' | 'store_pickup'>('internal')
  const [internalRiderId, setInternalRiderId] = useState<number>(riders[0]?.rider_user_id || 513)
  const [thirdPartyName, setThirdPartyName] = useState<string>('Uber Connect')
  const [bookedFee, setBookedFee] = useState<number>(3500)
  const [transferReason, setTransferReason] = useState<string>('')
  const [receiptImage, setReceiptImage] = useState<string | null>(null)
  const [receiptUploadError, setReceiptUploadError] = useState<string | null>(null)
  const [isLightboxOpen, setIsLightboxOpen] = useState(false)
  const [isImageZoomed, setIsImageZoomed] = useState(false)

  const [dateRange, setDateRange] = useState<DateRange>({ start: null, end: null, presetKey: 'all' })
  const periodLabel = useMemo(() => formatDateRangeLabel(dateRange), [dateRange])
  const isDateFiltered = periodLabel !== 'All Records'
  const getBoardDeliveryDate = (d: LogisticsDelivery) => d.dispatch_date || d.pickup_at || d.delivered_at || ''

  // Search State with Full Historical Supabase Querying
  const [searchQuery, setSearchQuery] = useSyncedOrderSearchParam()
  const [backendDeliveries, setBackendDeliveries] = useState<LogisticsDelivery[]>([])
  const [isSearchingBackend, setIsSearchingBackend] = useState(false)
  const [isRecoveringOrder, setIsRecoveringOrder] = useState(false)

  // Debounced Historical Backend Search for Deliveries
  useEffect(() => {
    const q = searchQuery.trim()
    if (!q || q.length < 2) {
      setBackendDeliveries([])
      setIsSearchingBackend(false)
      return
    }

    let cancelled = false
    const timer = setTimeout(async () => {
      setIsSearchingBackend(true)
      try {
        const result = await OrderQueries.getLogisticsQueue({ search: q }, undefined, 50)
        const mapped = result.items
          .filter(o => !isStorePickupOrder(o) && o.rider_type !== 'external_third_party')
          .map(mapAuthoritativeToLogisticsDelivery)
        if (!cancelled) setBackendDeliveries(mapped)
      } catch (err) {
        console.warn('Backend search error in Logistics:', err)
      } finally {
        if (!cancelled) setIsSearchingBackend(false)
      }
    }, 250)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [searchQuery])

  // Server-side pagination for delivered deliveries
  const [deliveredPage, setDeliveredPage] = useState(1)
  const [deliveredTotalCount, setDeliveredTotalCount] = useState(0)
  const [serverDeliveredOrders, setServerDeliveredOrders] = useState<LogisticsDelivery[]>([])
  const [isDeliveredLoading, setIsDeliveredLoading] = useState(false)

  const fetchDeliveredPage = useCallback(async () => {
    if (activeSubTab !== 'delivered') return
    setIsDeliveredLoading(true)
    const bounds = resolveDateRangeBounds(dateRange)
    const dateRangeFilter = bounds
      ? {
          from: bounds.fromYMD,
          to: bounds.toYMD,
          fromIso: bounds.fromIso,
          toIso: bounds.toIso,
        }
      : undefined
    try {
      const res = await OrderQueries.getDeliveredOrdersPage({
        search: searchQuery.trim() || undefined,
        dateRange: dateRangeFilter,
        page: deliveredPage,
        limit: 50
      })
      const mapped = res.items
        .filter(o => !isStorePickupOrder(o) && o.rider_type !== 'external_third_party')
        .map(mapAuthoritativeToLogisticsDelivery)
      setServerDeliveredOrders(mapped)
      setDeliveredTotalCount(res.totalCount)
    } catch (err) {
      console.warn('Error fetching delivered orders page:', err)
    } finally {
      setIsDeliveredLoading(false)
    }
  }, [activeSubTab, dateRange, searchQuery, deliveredPage])

  useEffect(() => {
    fetchDeliveredPage()
  }, [fetchDeliveredPage])

  // Real-time synchronization for delivered deliveries
  useEffect(() => {
    const unsubscribe = OrderSyncManager.subscribe((event) => {
      if (
        event.event === 'order.updated' ||
        event.event === 'order.lifecycle_transition' ||
        event.event === 'order.created' ||
        event.event === 'order.deleted'
      ) {
        fetchDeliveredPage()
      }
    })
    return () => unsubscribe()
  }, [fetchDeliveredPage])

  // Dynamic KPIs and Tables reflecting custom date range (strictly excluding Store Pickup & External Third Party orders)
  const activeDeliveriesForKPI = useMemo(() => {
    const dispatchable = logisticsDeliveries.filter(
      d => !isStorePickupOrder(d) && d.rider_type !== 'external_third_party'
    )
    if (!isDateFiltered) return dispatchable
    return dispatchable.filter(d => isWithinDateRange(getBoardDeliveryDate(d), dateRange))
  }, [logisticsDeliveries, dateRange, isDateFiltered])

  const hasValidAssignedRider = (riderName?: string | null) => {
    const clean = (riderName || '').trim()
    return Boolean(clean && clean.toLowerCase() !== 'unassigned')
  }

  // A delivery is truly "unassigned" if it has not been delivered and is pending or lacks a designated rider
  const unassignedDeliveries = useMemo(
    () => activeDeliveriesForKPI.filter(d => d.status !== 'delivered' && (d.status === 'pending' || !hasValidAssignedRider(d.assigned_rider))),
    [activeDeliveriesForKPI]
  )

  // A delivery is in "assigned trips" ONLY if it is not pending AND has an actual rider/courier assigned!
  const activeDeliveries = useMemo(
    () => activeDeliveriesForKPI.filter(d => d.status !== 'pending' && hasValidAssignedRider(d.assigned_rider)),
    [activeDeliveriesForKPI]
  )
  const inTransitCount = useMemo(
    () => activeDeliveries.filter(d => d.status === 'in_transit' || d.status === 'out_for_delivery').length,
    [activeDeliveries]
  )
  const deliveredCount = useMemo(() => activeDeliveries.filter(d => d.status === 'delivered').length, [activeDeliveries])

  const filteredActiveDeliveries = useMemo(() => {
    if (activeSubTab === 'in_transit') {
      return activeDeliveries.filter(d => d.status === 'in_transit' || d.status === 'out_for_delivery')
    }
    if (activeSubTab === 'delivered') {
      return serverDeliveredOrders
    }
    return activeDeliveries
  }, [activeDeliveries, activeSubTab, serverDeliveredOrders])

  // Merge client fresh orders with deep backend search results when operator searches
  const searchedUnassignedDeliveries = useMemo(() => {
    if (!searchQuery.trim()) return unassignedDeliveries
    const q = searchQuery.toLowerCase().trim()
    const map = new Map<string, LogisticsDelivery>()
    const assignedRefs = new Set(activeDeliveries.map(d => getCanonicalOrderRef(d)))

    unassignedDeliveries.forEach(d => {
      const ref = getCanonicalOrderRef(d)
      if (!ref) return
      if (
        ref.toLowerCase().includes(q) ||
        d.order_ref.toLowerCase().includes(q) ||
        d.customer_name.toLowerCase().includes(q) ||
        d.phone.toLowerCase().includes(q) ||
        d.address.toLowerCase().includes(q)
      ) {
        map.set(ref, d)
      }
    })
    backendDeliveries.forEach(d => {
      const ref = getCanonicalOrderRef(d)
      if (!ref || assignedRefs.has(ref) || map.has(ref)) return
      if (d.status === 'pending' || !d.assigned_rider || d.assigned_rider === 'Unassigned') {
        map.set(ref, d)
      }
    })
    return Array.from(map.values())
  }, [unassignedDeliveries, activeDeliveries, searchQuery, backendDeliveries])

  const searchedActiveDeliveries = useMemo(() => {
    if (activeSubTab === 'delivered') return filteredActiveDeliveries
    if (!searchQuery.trim()) return filteredActiveDeliveries
    const q = searchQuery.toLowerCase().trim()
    const map = new Map<string, LogisticsDelivery>()
    const unassignedRefs = new Set(unassignedDeliveries.map(d => getCanonicalOrderRef(d)))

    filteredActiveDeliveries.forEach(d => {
      const ref = getCanonicalOrderRef(d)
      if (!ref) return
      if (
        ref.toLowerCase().includes(q) ||
        d.order_ref.toLowerCase().includes(q) ||
        d.customer_name.toLowerCase().includes(q) ||
        d.phone.toLowerCase().includes(q) ||
        d.address.toLowerCase().includes(q) ||
        (d.assigned_rider && d.assigned_rider.toLowerCase().includes(q))
      ) {
        map.set(ref, d)
      }
    })
    backendDeliveries.forEach(d => {
      const ref = getCanonicalOrderRef(d)
      if (!ref || unassignedRefs.has(ref) || map.has(ref)) return
      if (d.status !== 'pending' && d.assigned_rider && d.assigned_rider !== 'Unassigned') {
        if (activeSubTab === 'in_transit' && d.status !== 'in_transit' && d.status !== 'out_for_delivery') return
        map.set(ref, d)
      }
    })
    return Array.from(map.values())
  }, [filteredActiveDeliveries, unassignedDeliveries, searchQuery, backendDeliveries, activeSubTab])

  const deliveredTodayCount = activeDeliveriesForKPI.filter(d => d.status === 'delivered').length
  const totalFeesCollected = activeDeliveriesForKPI.reduce((acc, d) => acc + d.delivery_fee, 0)

  const overdueUnassignedDeliveries = useMemo(
    () =>
      searchedUnassignedDeliveries.filter(
        d => computeOrderSla(d.packaged_at || d.created_at || d.dispatch_date, 'dispatch_unassigned', nowMs)?.isOverdue
      ),
    [searchedUnassignedDeliveries, nowMs]
  )

  const overdueActiveDeliveries = useMemo(
    () =>
      searchedActiveDeliveries.filter(
        d =>
          d.status !== 'delivered' &&
          d.status !== 'cancelled' &&
          d.status !== 'failed' &&
          computeOrderSla(d.pickup_at || d.packaged_at || d.created_at || d.dispatch_date, 'dispatch_transit', nowMs)?.isOverdue
      ),
    [searchedActiveDeliveries, nowMs]
  )

  const displayedUnassignedDeliveries =
    showOverdueOnly && overdueUnassignedDeliveries.length > 0
      ? overdueUnassignedDeliveries
      : searchedUnassignedDeliveries

  const displayedActiveDeliveries =
    showOverdueOnly && activeSubTab !== 'delivered' && overdueActiveDeliveries.length > 0
      ? overdueActiveDeliveries
      : searchedActiveDeliveries

  const currentTabMatchCount =
    activeTab === 'unassigned'
      ? searchedUnassignedDeliveries.length
      : searchedActiveDeliveries.length

  const {
    diagnosticOrder: searchDiagnosticOrder,
    resolution: orderRedirectResolution,
    dismiss: dismissOrderRedirect,
    clearFoundOrder: clearDiagnosticOrder,
  } = useOrderSearchRedirect({
    currentPage: 'dispatch_board',
    searchQuery,
    visibleMatchCount: currentTabMatchCount,
    isDateFiltered,
    currentTab: activeTab,
    enabled: !isSearchingBackend && !isDeliveredLoading,
  })

  const handleOpenAssign = (
    delivery: LogisticsDelivery,
    initialMode: 'internal' | 'third_party' | 'external_third_party' | 'store_pickup' = 'internal'
  ) => {
    setSelectedDelivery(delivery)
    setRiderType(initialMode)
    if (sortedInternalRiders.length > 0) {
      setInternalRiderId(sortedInternalRiders[0].rider_user_id)
    }
    setBookedFee(delivery.delivery_fee)
    setTransferReason('')
    setReceiptImage(null)
    setReceiptUploadError(null)
    setAssignCustomDateEnabled(false)
    setAssignCustomDate(
      resolveHistoricalOrderDateYMD({
        dispatch_date: delivery.dispatch_date,
        pickup_at: delivery.pickup_at,
        delivered_at: delivery.delivered_at,
        created_at: delivery.created_at,
      })
    )
    setAssignCustomTime('18:00')
    setAssignMarkDelivered(true)
    setAssignBackfillReason('')
    setAssignBackfillError('')
    setIsSubmittingAssign(false)
    setIsAssignModalOpen(true)
  }

  const handleConfirmAssign = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedDelivery) return

    if (riderType === 'store_pickup') {
      const ok = await convertOrderToStorePickup(selectedDelivery.order_ref, transferReason)
      if (ok) {
        setIsAssignModalOpen(false)
      }
      return
    }

    if (riderType === 'third_party' && !receiptImage && !(isSuperAdmin && assignCustomDateEnabled)) {
      setReceiptUploadError('Receipt upload is compulsory for third-party rider assignment. Please upload the fare screenshot.')
      return
    }

    if (
      isSuperAdmin &&
      assignCustomDateEnabled &&
      (riderType === 'internal' || riderType === 'third_party' || riderType === 'external_third_party')
    ) {
      const match = riderType === 'internal'
        ? riders.find(r => Number(r.rider_user_id) === Number(internalRiderId))
        : null
      const chosenRiderName = riderType === 'internal'
        ? (match?.rider_name || 'Internal Rider')
        : riderType === 'third_party'
          ? thirdPartyName
          : ''
      const chosenRiderId = riderType === 'internal' ? Number(internalRiderId) : null

      const validation = validateBackfillDeliveryInput({
        deliveryDate: assignCustomDate,
        deliveryTime: assignCustomTime,
        dispatchMode: riderType,
        riderName: chosenRiderName,
        bookedFee: riderType === 'third_party' ? Number(bookedFee) : undefined,
      })
      if (!validation.valid) {
        setAssignBackfillError(validation.error)
        return
      }

      setAssignBackfillError('')
      setIsSubmittingAssign(true)

      const ok = await backfillOrderDispatch(
        selectedDelivery.id,
        {
          backfillDate: validation.deliveryDate,
          backfillTime: validation.deliveryTime,
          dispatchMode: riderType,
          markDelivered: riderType === 'external_third_party' ? false : assignMarkDelivered,
          reason: assignBackfillReason.trim() || transferReason.trim(),
          riderId: chosenRiderId,
          riderName: chosenRiderName || null,
          bookedFee: riderType === 'third_party' ? Number(bookedFee) : null,
          feeEvidencePath: riderType === 'third_party' ? receiptImage : null,
        },
        selectedDelivery
      )
      setIsSubmittingAssign(false)

      if (ok) {
        const targetRef = getCanonicalOrderRef(selectedDelivery)
        if (riderType === 'external_third_party') {
          setBackendDeliveries(prev =>
            prev.filter(item => item.id !== selectedDelivery.id && getCanonicalOrderRef(item) !== targetRef)
          )
        } else {
          const lagosIso = buildLagosIsoTimestamp(validation.deliveryDate, validation.deliveryTime)
          setBackendDeliveries(prev =>
            prev.map(item =>
              item.id === selectedDelivery.id || getCanonicalOrderRef(item) === targetRef
                ? {
                    ...item,
                    status: assignMarkDelivered ? 'delivered' : 'in_transit',
                    pickup_at: lagosIso,
                    delivered_at: assignMarkDelivered ? lagosIso : null,
                    dispatch_date: validation.deliveryDate,
                    assigned_rider: chosenRiderName,
                    assigned_rider_id: chosenRiderId ?? undefined,
                    rider_type: riderType,
                    third_party_provider: riderType === 'third_party' ? chosenRiderName : null,
                    booked_fee: riderType === 'third_party' ? Number(bookedFee) : null,
                    fee_evidence_path: riderType === 'third_party' ? (receiptImage || item.fee_evidence_path) : item.fee_evidence_path,
                  }
                : item
            )
          )
          setActiveTab('assigned')
        }
        setIsAssignModalOpen(false)
        refreshWebsiteOrders?.()
      }
      return
    }

    if (riderType === 'external_third_party') {
      const ok = await transferOrderToExternalThirdParty(selectedDelivery.order_ref, transferReason)
      if (ok) {
        const targetRef = getCanonicalOrderRef(selectedDelivery)
        setBackendDeliveries(prev =>
          prev.filter(item => item.id !== selectedDelivery.id && getCanonicalOrderRef(item) !== targetRef)
        )
        setIsAssignModalOpen(false)
        refreshWebsiteOrders?.()
      }
      return
    }

    let ok = false
    if (riderType === 'internal') {
      const match = riders.find(r => Number(r.rider_user_id) === Number(internalRiderId))
      ok = await assignRider(
        selectedDelivery.id,
        'internal',
        match?.rider_name || 'Internal Rider',
        Number(internalRiderId)
      )
    } else {
      ok = await assignRider(
        selectedDelivery.id,
        'third_party',
        thirdPartyName,
        undefined,
        Number(bookedFee),
        receiptImage || undefined
      )
    }
    if (ok) {
      setIsAssignModalOpen(false)
      setActiveTab('assigned')
    }
  }

  const handleOpenBatchAssign = (items: LogisticsDelivery[]) => {
    if (!items || items.length === 0) return
    if (sortedInternalRiders.length > 0) {
      setBatchRiderId(sortedInternalRiders[0].rider_user_id)
    }
    setBatchAssignTargets(items)
  }

  const handleConfirmBatchAssign = async (e: React.FormEvent) => {
    e.preventDefault()
    if (batchAssignTargets.length === 0) return
    const match = sortedInternalRiders.find(r => Number(r.rider_user_id) === Number(batchRiderId)) || sortedInternalRiders[0]
    if (!match) return

    setIsBatchAssigning(true)
    let assignedCount = 0
    for (const delivery of batchAssignTargets) {
      const ok = await assignRider(delivery.id, 'internal', match.rider_name, Number(match.rider_user_id))
      if (ok) assignedCount += 1
    }
    setIsBatchAssigning(false)
    setBatchAssignTargets([])

    showToast(
      `Assigned ${assignedCount} of ${batchAssignTargets.length} selected order(s) to ${match.rider_name}.`,
      assignedCount > 0 ? 'success' : 'error',
      'Batch Rider Dispatch'
    )
    if (assignedCount > 0) {
      setActiveTab('assigned')
      setActiveSubTab('all')
    }
  }

  const batchExternal3PSummary = useMemo(
    () => summarizeBulkTransferOrders(batchExternal3PTargets),
    [batchExternal3PTargets]
  )

  const handleOpenBatchExternal3P = (items: LogisticsDelivery[]) => {
    const eligible = filterEligibleBulkExternal3PTransferOrders(items || [])
    if (eligible.length === 0) {
      showToast('No eligible active or unassigned orders selected for External 3P transfer.', 'info')
      return
    }
    const firstOrder = eligible[0]
    setBatchExternal3PReason('')
    setBatchExternal3PBackfillEnabled(false)
    setBatchExternal3PBackfillDate(
      resolveHistoricalOrderDateYMD({
        dispatch_date: firstOrder.dispatch_date,
        pickup_at: firstOrder.pickup_at,
        delivered_at: firstOrder.delivered_at,
        created_at: firstOrder.created_at,
      })
    )
    setBatchExternal3PBackfillTime('18:00')
    setBatchExternal3PError('')
    setBatchExternal3PProgress(null)
    setIsBatchExternal3PTransferring(false)
    setBatchExternal3PTargets(eligible)
  }

  const handleConfirmBatchExternal3P = async (e: React.FormEvent) => {
    e.preventDefault()
    if (batchExternal3PTargets.length === 0) return

    const useBackfill = isSuperAdmin && batchExternal3PBackfillEnabled
    let validatedDate = batchExternal3PBackfillDate
    let validatedTime = batchExternal3PBackfillTime

    if (useBackfill) {
      const validation = validateBackfillDeliveryInput({
        deliveryDate: batchExternal3PBackfillDate,
        deliveryTime: batchExternal3PBackfillTime,
        dispatchMode: 'external_third_party',
      })
      if (!validation.valid) {
        setBatchExternal3PError(validation.error)
        return
      }
      validatedDate = validation.deliveryDate
      validatedTime = validation.deliveryTime
    }

    setBatchExternal3PError('')
    setIsBatchExternal3PTransferring(true)
    setBatchExternal3PProgress({ done: 0, total: batchExternal3PTargets.length })

    const succeededRefs = new Set<string>()
    const failedRefs: string[] = []
    const cleanReason = batchExternal3PReason.trim()

    for (let i = 0; i < batchExternal3PTargets.length; i += 1) {
      const delivery = batchExternal3PTargets[i]
      const canonicalRef = getCanonicalOrderRef(delivery)
      const ok = useBackfill
        ? await backfillOrderDispatch(
            delivery.id,
            {
              backfillDate: validatedDate,
              backfillTime: validatedTime,
              dispatchMode: 'external_third_party',
              markDelivered: false,
              reason: cleanReason || undefined,
            },
            delivery,
            { silent: true }
          )
        : await transferOrderToExternalThirdParty(
            delivery.order_ref,
            cleanReason || undefined,
            { silent: true }
          )

      if (ok) {
        succeededRefs.add(canonicalRef)
      } else {
        failedRefs.push(canonicalRef || delivery.order_ref)
      }
      setBatchExternal3PProgress({ done: i + 1, total: batchExternal3PTargets.length })
    }

    if (succeededRefs.size > 0) {
      setBackendDeliveries(prev =>
        prev.filter(item => !succeededRefs.has(getCanonicalOrderRef(item)))
      )
      refreshWebsiteOrders?.()
    }

    const totalRequested = batchExternal3PTargets.length
    setIsBatchExternal3PTransferring(false)
    setBatchExternal3PProgress(null)
    setBatchExternal3PTargets([])

    if (failedRefs.length === 0) {
      showToast(
        useBackfill
          ? `Backfilled & transferred ${succeededRefs.size} order(s) to External 3P for ${validatedDate} (${validatedTime} WAT).`
          : `Transferred ${succeededRefs.size} order(s) to External Third Party (3PL Dispatch).`,
        'success',
        'Bulk External 3P Transfer'
      )
    } else {
      showToast(
        `Transferred ${succeededRefs.size} of ${totalRequested} order(s). Failed: ${failedRefs.join(', ')}.`,
        succeededRefs.size > 0 ? 'info' : 'error',
        'Bulk External 3P Transfer'
      )
    }
  }

  const handleRiderCollect = async (delivery: LogisticsDelivery) => {
    const ok = await confirmRiderCollect(delivery.id, delivery)
    if (!ok) return
    const nowTime = new Date().toISOString().replace('T', ' ').substring(0, 19)
    setBackendDeliveries(prev => prev.map(item =>
      (item.id === delivery.id || getCanonicalOrderRef(item) === getCanonicalOrderRef(delivery))
        ? { ...item, status: 'in_transit', pickup_at: nowTime }
        : item
    ))
  }

  const DELIVERY_PIN_ENABLED = false

  const [pinConfirmTarget, setPinConfirmTarget] = useState<LogisticsDelivery | null>(null)
  const [boardPinInput, setBoardPinInput] = useState('')
  const [boardOverrideReason, setBoardOverrideReason] = useState('')
  const [boardPinError, setBoardPinError] = useState('')
  const [isBoardVerifying, setIsBoardVerifying] = useState(false)

  const closeBoardPinModal = () => {
    setPinConfirmTarget(null)
    setBoardPinInput('')
    setBoardOverrideReason('')
    setBoardPinError('')
    setIsBoardVerifying(false)
  }

  const handleMarkDelivered = async (delivery: LogisticsDelivery) => {
    if (!DELIVERY_PIN_ENABLED) {
      const ok = await markDelivered(delivery.id, delivery)
      if (!ok) return
      const nowTime = new Date().toISOString().replace('T', ' ').substring(0, 19)
      setBackendDeliveries(prev => prev.map(item =>
        (item.id === delivery.id || getCanonicalOrderRef(item) === getCanonicalOrderRef(delivery))
          ? { ...item, status: 'delivered', delivered_at: nowTime }
          : item
      ))
      return
    }
    setPinConfirmTarget(delivery)
    setBoardPinInput('')
    setBoardOverrideReason('')
    setBoardPinError('')
  }

  const submitBoardMarkDelivered = async () => {
    if (!pinConfirmTarget) return
    const cleanPin = boardPinInput.replace(/\D/g, '').trim()
    const cleanOverride = boardOverrideReason.trim()
    if (!cleanOverride && cleanPin.length !== 4) {
      setBoardPinError("Enter the customer's 4-digit PIN or an admin override reason.")
      return
    }
    setBoardPinError('')
    setIsBoardVerifying(true)
    const ok = await markDelivered(pinConfirmTarget.id, pinConfirmTarget, {
      pin: cleanPin,
      overrideReason: cleanOverride || undefined,
    })
    setIsBoardVerifying(false)
    if (ok) {
      const nowTime = new Date().toISOString().replace('T', ' ').substring(0, 19)
      const targetId = pinConfirmTarget.id
      const targetRef = getCanonicalOrderRef(pinConfirmTarget)
      setBackendDeliveries(prev => prev.map(item =>
        (item.id === targetId || getCanonicalOrderRef(item) === targetRef)
          ? { ...item, status: 'delivered', delivered_at: nowTime }
          : item
      ))
      closeBoardPinModal()
    } else {
      setBoardPinError('Invalid customer delivery PIN. Please verify the 4-digit PIN or provide an admin override reason.')
    }
  }

  const buildTransferMenuItems = (
    delivery: LogisticsDelivery,
    closeDetailsFirst = false
  ): ActionMenuItem[] => {
    const customerPaidFee = Number(delivery.customer_delivery_fee) || 0
    return [
      {
        id: 'transfer-store-pickup',
        label: 'Transfer to Store Pickup',
        description:
          customerPaidFee > 0
            ? `Move to Store Pickup Counter (${formatNaira(customerPaidFee)} paid fee logged)`
            : 'Move free-delivery order (₦0) to Store Pickup Counter',
        icon: <Store className="w-4 h-4 text-kumo-strong" />,
        onClick: () => {
          if (closeDetailsFirst) setIsDetailsModalOpen(false)
          handleOpenAssign(delivery, 'store_pickup')
        },
      },
      {
        id: 'transfer-external-3p',
        label: 'Transfer to External 3P',
        description:
          customerPaidFee > 0
            ? `Customer sending own rider — pay out ${formatNaira(customerPaidFee)}`
            : "Free Delivery promo — ₦0 payout (track customer's rider under External 3P)",
        icon: <Truck className="w-4 h-4 text-zinc-600 dark:text-zinc-300" />,
        onClick: () => {
          if (closeDetailsFirst) setIsDetailsModalOpen(false)
          handleOpenAssign(delivery, 'external_third_party')
        },
      },
    ]
  }

  const unassignedColumns: ColumnDef<LogisticsDelivery>[] = [
    {
      key: 'order_ref',
      header: 'Order Ref',
      accessor: (d) => (
        <div className="space-y-1">
          <CopyableText value={d.order_ref} label="Order Ref" className="font-medium text-xs text-kumo-strong font-sans" />
          <div>
            <OrderAgeBadge
              timestamp={d.packaged_at || d.created_at || d.dispatch_date}
              queue="dispatch_unassigned"
              nowMs={nowMs}
            />
          </div>
          {d.decline_reason && (
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate max-w-[180px]" title={`Declined: ${d.decline_reason}`}>
              Returned: {d.decline_reason}
            </div>
          )}
        </div>
      ),
      sortValue: (d) => d.order_ref,
    },
    {
      key: 'customer_name',
      header: 'Recipient & Contact',
      accessor: (d) => (
        <div>
          <div className="font-semibold text-kumo-strong font-sans">{d.customer_name}</div>
          <div className="text-xs text-kumo-subtle flex items-center gap-1 font-sans">
            <Phone className="w-3 h-3" /> {d.phone}
          </div>
        </div>
      ),
      sortValue: (d) => d.customer_name,
    },
    {
      key: 'address',
      header: 'Destination Address',
      accessor: (d) => (
        <span className="text-xs text-kumo-default max-w-sm line-clamp-2 font-sans">
          {d.address}
        </span>
      ),
    },
    {
      key: 'items_summary',
      header: 'Meal Pack',
      accessor: (d) => <span className="text-xs text-kumo-subtle font-sans">{d.items_summary}</span>,
    },
    {
      key: 'delivery_fee',
      header: 'Rider Delivery Fee',
      accessor: (d) => (
        <div className="flex flex-col">
          <span className="font-medium text-kumo-strong font-mono">{formatNaira(d.delivery_fee)}</span>
          {(d.is_free_delivery_promo || isSubsidizedDeliveryPromoOrder(d)) && (
            <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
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
        <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
          {hasPermission('perm_queue_assign') ? (
            <>
              <Tooltip content="Assign order to an in-house rider or courier">
                <TableActionButton
                  variant="primary"
                  icon={<UserCheck />}
                  iconStrokeWidth={2}
                  onClick={() => handleOpenAssign(d, 'internal')}
                >
                  Assign Rider
                </TableActionButton>
              </Tooltip>
              <ActionMenu
                label="Transfer"
                size="xs"
                variant="outline"
                align="right"
                buttonClassName="px-3 font-semibold"
                items={buildTransferMenuItems(d)}
              />
            </>
          ) : (
            <TableActionButton
              variant="outline"
              onClick={() => handleOpenDetails(d)}
            >
              View
            </TableActionButton>
          )}
        </div>
      ),
    },
  ]

  const assignedColumns: ColumnDef<LogisticsDelivery>[] = [
    {
      key: 'order_ref',
      header: 'Order Ref',
      accessor: (d) => (
        <div className="space-y-1">
          <CopyableText value={d.order_ref} label="Order Ref" className="font-medium text-xs text-kumo-strong font-sans" />
          {d.status !== 'delivered' && d.status !== 'cancelled' && d.status !== 'failed' && (
            <div>
              <OrderAgeBadge
                timestamp={d.pickup_at || d.packaged_at || d.created_at || d.dispatch_date}
                queue="dispatch_transit"
                nowMs={nowMs}
              />
            </div>
          )}
        </div>
      ),
      sortValue: (d) => d.order_ref,
    },
    {
      key: 'assigned_rider',
      header: 'Assigned Rider',
      accessor: (d) => (
        <div>
          <div className="font-semibold text-kumo-strong font-sans">
            {d.assigned_rider}
          </div>
          <div className="text-[10px] text-kumo-subtle uppercase">
            {d.rider_type === 'internal' ? 'In-House Rider' : 'Third-Party Courier'}
          </div>
        </div>
      ),
      sortValue: (d) => d.assigned_rider,
    },
    {
      key: 'customer_name',
      header: 'Recipient',
      accessor: (d) => (
        <div>
          <div className="font-medium text-kumo-strong">{d.customer_name}</div>
          <div className="text-xs text-kumo-subtle">{d.address}</div>
        </div>
      ),
      sortValue: (d) => d.customer_name,
    },
    {
      key: 'status',
      header: 'Trip Status',
      accessor: (d) => {
        if (d.status === 'delivered') {
          return <StatusPill state="completed" label="delivered" />
        }
        if (d.status === 'in_transit' || d.status === 'out_for_delivery') {
          return <StatusPill state="in-progress" label="in-transit" />
        }
        if (d.status === 'assigned') {
          return <StatusPill state="in-review" label="assigned" />
        }
        if (d.status === 'failed' || d.status === 'cancelled') {
          return <StatusPill state="flagged" label={d.status} />
        }
        return <StatusPill state="draft" label="no-action" />
      },
      sortValue: (d) => d.status,
    },
    {
      key: 'timestamps',
      header: 'Dispatch Milestones',
      accessor: (d) => (
        <div className="text-[11px] text-kumo-subtle space-y-0.5">
          {d.pickup_at && <div>Picked: {formatDate(d.pickup_at)}</div>}
          {d.delivered_at && <div className="text-kumo-strong font-medium">Delivered: {formatDate(d.delivered_at)}</div>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      defaultWidth: 180,
      accessor: (d) => (
        <div className="flex items-center gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
          {hasPermission('perm_queue_assign') ? (
            <>
              {d.status === 'assigned' && (
                <Tooltip content="Confirm rider collected food from kitchen">
                  <TableActionButton
                    variant="outline"
                    onClick={() => handleRiderCollect(d)}
                  >
                    Rider Collect
                  </TableActionButton>
                </Tooltip>
              )}

              {(d.status === 'in_transit' || d.status === 'out_for_delivery') && (
                <Tooltip content="Confirm order delivered to customer">
                  <TableActionButton
                    variant="primary"
                    icon={<CheckCircle2 />}
                    iconStrokeWidth={2}
                    onClick={() => handleMarkDelivered(d)}
                  >
                    Delivered
                  </TableActionButton>
                </Tooltip>
              )}

              {isSuperAdmin &&
                canBackfillAssignedOrder(currentAccount, d) &&
                (d.status === 'assigned' || d.status === 'in_transit' || d.status === 'out_for_delivery') && (
                  <Tooltip content="Super Admin: Backfill historical delivery date & time">
                    <TableActionButton
                      variant="outline"
                      icon={<CalendarClock />}
                      iconStrokeWidth={2}
                      onClick={() =>
                        setBackfillTarget({
                          delivery: d,
                          modalTarget: {
                            orderRef: d.order_ref,
                            customerName: d.customer_name,
                            currentStatus: d.status,
                            assignedRider: d.assigned_rider,
                            assignedRiderId: d.assigned_rider_id,
                            riderType: d.rider_type,
                            defaultDate: d.dispatch_date,
                          },
                        })
                      }
                    >
                      Backfill Date
                    </TableActionButton>
                  </Tooltip>
                )}

              {(d.status === 'assigned' || d.status === 'in_transit' || d.status === 'out_for_delivery') &&
                buildWhatsAppUrl(
                  d.phone,
                  buildOutForDeliveryMessage({
                    customerName: d.customer_name,
                    orderRef: d.order_ref,
                    riderName: d.assigned_rider,
                  })
                ) && (
                  <Tooltip content="Message customer on WhatsApp">
                    <a
                      href={
                        buildWhatsAppUrl(
                          d.phone,
                          buildOutForDeliveryMessage({
                            customerName: d.customer_name,
                            orderRef: d.order_ref,
                            riderName: d.assigned_rider,
                          })
                        )!
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center h-[30px] w-[30px] rounded-lg border border-kumo-line bg-kumo-surface hover:bg-kumo-control text-kumo-subtle hover:text-emerald-600 dark:hover:text-emerald-400 shadow-2xs transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                    </a>
                  </Tooltip>
                )}

              {d.status === 'delivered' && (
                <span className="text-xs text-kumo-subtle font-medium flex items-center gap-1 whitespace-nowrap shrink-0 px-2 font-sans">
                  <CheckCircle2 className="w-3.5 h-3.5 text-zinc-500" /> Completed
                </span>
              )}
            </>
          ) : (
            <TableActionButton
              variant="outline"
              onClick={() => handleOpenDetails(d)}
            >
              View
            </TableActionButton>
          )}
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6 font-sans">
      <PageHeader
        title="Logistics Dispatch Board"
        subtitle="Central dispatch control for packaged orders. Assign trips to in-house riders or third-party riders and track delivery completion."
      />

      {/* KPI Stat Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <MetricCard
          title="Awaiting Assignment"
          value={unassignedDeliveries.length}
          description={`Packed & ready for pickup${isDateFiltered ? ` • ${periodLabel}` : ''}`}
          icon={<Clock className="w-4 h-4 text-zinc-500" />}
          isActive={activeTab === 'unassigned'}
          onClick={() => setActiveTab('unassigned')}
        />
        <MetricCard
          title="Active on Delivery Trip"
          value={activeDeliveries.filter(d => d.status !== 'delivered').length}
          description={`Currently in transit across Lagos${isDateFiltered ? ` • ${periodLabel}` : ''}`}
          icon={<Navigation className="w-4 h-4 text-zinc-500" />}
          isActive={activeTab === 'assigned' && activeSubTab === 'in_transit'}
          onClick={() => {
            setActiveTab('assigned')
            setActiveSubTab('in_transit')
          }}
        />
        <MetricCard
          title={
            dateRange.presetKey === 'today'
              ? 'Delivered Today'
              : !isDateFiltered
                ? 'Total Delivered'
                : `Delivered (${periodLabel})`
          }
          value={deliveredTodayCount}
          description={`Trip fees credited to riders${isDateFiltered ? ` • ${periodLabel}` : ''}`}
          icon={<CheckCircle2 className="w-4 h-4 text-zinc-500" />}
          isActive={activeTab === 'assigned' && activeSubTab === 'delivered'}
          onClick={() => {
            setActiveTab('assigned')
            setActiveSubTab('delivered')
            setDeliveredPage(1)
          }}
        />
        <MetricCard
          title="Total Delivery Fees"
          value={formatNaira(totalFeesCollected)}
          description={`Gross delivery fee pool${isDateFiltered ? ` • ${periodLabel}` : ''}`}
          icon={<DollarSign className="w-4 h-4 text-zinc-500" />}
        />
      </div>

      {/* Filter Tabs & SLA Filter Pill */}
      <div className="py-1 flex flex-wrap items-center justify-between gap-2 max-w-full overflow-x-auto [scrollbar-width:none]">
        <KumoTabs
          activeTab={activeTab}
          onChange={(val) => setActiveTab(val as any)}
          tabs={[
            { id: 'unassigned', label: 'Unassigned', badge: unassignedDeliveries.length },
            { id: 'assigned', label: 'Assigned Trips', badge: activeDeliveries.length },
          ]}
        />
        {((activeTab === 'unassigned' && overdueUnassignedDeliveries.length > 0) ||
          (activeTab === 'assigned' && activeSubTab !== 'delivered' && overdueActiveDeliveries.length > 0)) && (
          <Tooltip content="Filter to orders waiting 40 minutes or more">
            <div className="inline-flex items-center gap-2 shrink-0 px-1">
              <Toggle
                size="sm"
                checked={showOverdueOnly}
                onCheckedChange={setShowOverdueOnly}
                ariaLabel="Show overdue orders only"
              />
              <span
                onClick={() => setShowOverdueOnly(prev => !prev)}
                className="text-xs font-medium text-kumo-default select-none cursor-pointer inline-flex items-center gap-1.5"
              >
                <span>Overdue only</span>
                <span className="text-[11px] font-normal text-kumo-subtle tabular-nums">
                  (
                  {activeTab === 'unassigned'
                    ? overdueUnassignedDeliveries.length
                    : overdueActiveDeliveries.length}
                  )
                </span>
              </span>
            </div>
          </Tooltip>
        )}
      </div>

      {/* Smart Cross-Page & Same-Page Order Location Hint */}
      <OrderLocationBanner
        resolution={orderRedirectResolution}
        onDismiss={dismissOrderRedirect}
        onSamePageAction={(res) => {
          if (res.samePageHint === 'switch_tab_assigned') {
            setActiveTab('assigned')
            setActiveSubTab('all')
          } else if (res.samePageHint === 'switch_tab_unassigned') {
            setActiveTab('unassigned')
          } else if (res.samePageHint === 'clear_date_filter') {
            setDateRange({ start: null, end: null, presetKey: 'all' })
          }
        }}
        extraAction={
          orderRedirectResolution?.isUnpackaged &&
          searchDiagnosticOrder &&
          hasPermission('perm_packout') ? (
            <Button
              variant="primary"
              size="sm"
              disabled={isRecoveringOrder}
              onClick={async () => {
                const diagRef = orderRedirectResolution.orderRef
                const diagNumId = extractNumericOrderId(searchDiagnosticOrder.id ?? diagRef)
                setIsRecoveringOrder(true)
                try {
                  const ok = await confirmPackagingOrder(diagNumId)
                  if (ok) {
                    clearDiagnosticOrder()
                    await refreshWebsiteOrders(true)
                    const refreshed = await OrderQueries.getLogisticsQueue({ search: diagRef }, undefined, 25)
                    setBackendDeliveries(
                      refreshed.items
                        .filter(o => !isStorePickupOrder(o) && o.rider_type !== 'external_third_party')
                        .map(mapAuthoritativeToLogisticsDelivery)
                    )
                  }
                } finally {
                  setIsRecoveringOrder(false)
                }
              }}
            >
              {isRecoveringOrder ? 'Sending to Dispatch...' : 'Pack & Send to Dispatch'}
            </Button>
          ) : undefined
        }
      />

      {/* Active Table */}
      <div>
        {activeTab === 'unassigned' ? (
          <DataTable
            tableId="logistics_unassigned_deliveries"
            data={displayedUnassignedDeliveries}
            keyExtractor={(d) => getCanonicalOrderRef(d)}
            columns={unassignedColumns}
            searchable={true}
            searchQuery={searchQuery}
            searchPlaceholder="Search order ref, customer, or address..."
            title="Unassigned Delivery"
            exportFilename="smokey-unassigned-deliveries"
            enableRowSelection={hasPermission('perm_queue_assign')}
            bulkActions={
              hasPermission('perm_queue_assign')
                ? [
                    {
                      label: 'Assign In-House Rider',
                      icon: <Truck className="w-3.5 h-3.5" />,
                      variant: 'primary',
                      onClick: handleOpenBatchAssign,
                    },
                    {
                      label: 'Transfer to External 3P',
                      icon: <Truck className="w-3.5 h-3.5" />,
                      variant: 'secondary',
                      onClick: handleOpenBatchExternal3P,
                    },
                  ]
                : undefined
            }
            onRowClick={(d) => handleOpenDetails(d)}
            dateRange={dateRange}
            externalDateFilter={true}
            dateField={getBoardDeliveryDate}
            onDateRangeChange={(range) => {
              setDateRange(range)
              setDeliveredPage(1)
            }}
            onSearchChange={setSearchQuery}
            emptyMessage={
              searchQuery.trim()
                ? `No unassigned deliveries found matching "${searchQuery}".`
                : "Packaged orders ready for dispatch will appear here in real time. Search by Customer Name, Order ID, or Phone to locate any record."
            }
          />
        ) : (
          <div className="space-y-4">
            <div className="py-1 max-w-full overflow-x-auto [scrollbar-width:none]">
              <KumoTabs
                activeTab={activeSubTab}
                onChange={(val) => {
                  setActiveSubTab(val as any)
                  if (val === 'delivered') setDeliveredPage(1)
                }}
                tabs={[
                  { id: 'all', label: 'All Active Trips', badge: activeDeliveries.length },
                  { id: 'in_transit', label: 'In Transit', badge: inTransitCount },
                  { id: 'delivered', label: 'Delivered', badge: deliveredTotalCount || deliveredCount },
                ]}
              />
            </div>

            <DataTable
              tableId="logistics_active_deliveries"
              data={displayedActiveDeliveries}
              keyExtractor={(d) => getCanonicalOrderRef(d)}
              columns={assignedColumns}
              searchable={true}
              searchQuery={searchQuery}
              searchPlaceholder="Search active deliveries or riders..."
              enableRowSelection={hasPermission('perm_queue_assign') && activeSubTab !== 'delivered'}
              bulkActions={
                hasPermission('perm_queue_assign') && activeSubTab !== 'delivered'
                  ? [
                      {
                        label: 'Transfer to External 3P',
                        icon: <Truck className="w-3.5 h-3.5" />,
                        variant: 'secondary',
                        onClick: handleOpenBatchExternal3P,
                      },
                    ]
                  : undefined
              }
              onRowClick={(d) => handleOpenDetails(d)}
              title={
                activeSubTab === 'in_transit' 
                  ? 'In-Transit Trips' 
                  : activeSubTab === 'delivered' 
                  ? 'Delivered Trips' 
                  : 'All Active Delivery Trips'
              }
              exportFilename={`smokey-active-deliveries-${activeSubTab}`}
              dateRange={dateRange}
              externalDateFilter={true}
              dateField={getBoardDeliveryDate}
              onDateRangeChange={(range) => {
                setDateRange(range)
                setDeliveredPage(1)
              }}
              onSearchChange={(q) => {
                setSearchQuery(q)
                if (activeSubTab === 'delivered') setDeliveredPage(1)
              }}
              serverTotalCount={activeSubTab === 'delivered' ? deliveredTotalCount : undefined}
              currentPage={activeSubTab === 'delivered' ? deliveredPage : undefined}
              onPageChange={activeSubTab === 'delivered' ? setDeliveredPage : undefined}
              isLoading={activeSubTab === 'delivered' ? isDeliveredLoading : false}
              itemsPerPageOptions={[10, 25, 50, 100]}
              emptyMessage={
                searchQuery.trim()
                  ? `No active trips found matching "${searchQuery}".`
                  : "Assigned deliveries will appear here as riders are dispatched. Search by Customer Name, Order ID, or Rider to locate any record."
              }
            />
          </div>
        )}
      </div>

      {/* MODAL: Assign Rider Dialog */}
      <Dialog
        isOpen={isAssignModalOpen}
        onClose={() => setIsAssignModalOpen(false)}
        title={`Dispatch Mode: Order ${selectedDelivery?.order_ref}`}
        description="Assign an in-house/3PL rider or transfer to External Third Party / Store Pickup when customer sends their own rider."
        maxWidth="xl"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="secondary" size="md" type="button" onClick={() => setIsAssignModalOpen(false)} disabled={isSubmittingAssign}>
              Close
            </Button>
            <Button variant="primary" size="md" type="submit" form="assign-rider-form" disabled={isSubmittingAssign}>
              {isSubmittingAssign
                ? 'Saving...'
                : isSuperAdmin && assignCustomDateEnabled
                  ? riderType === 'external_third_party'
                    ? 'Backfill External 3P Transfer'
                    : assignMarkDelivered
                      ? 'Backfill Rider & Mark Delivered'
                      : 'Backfill Dispatched (In-Transit)'
                  : riderType === 'external_third_party'
                    ? 'Transfer to External Third Party'
                    : riderType === 'store_pickup'
                      ? 'Transfer to Store Pickup'
                      : 'Confirm Assignment'}
            </Button>
          </div>
        }
      >
        <form id="assign-rider-form" onSubmit={handleConfirmAssign} className="space-y-4">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 shadow-2xs font-sans text-xs">
            <div className="p-3.5 flex justify-between items-baseline">
              <span className="text-zinc-500 dark:text-zinc-400">Customer</span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">{selectedDelivery?.customer_name} ({selectedDelivery?.phone})</span>
            </div>
            <div className="p-3.5 flex justify-between items-baseline gap-4">
              <span className="text-zinc-500 dark:text-zinc-400 shrink-0">Delivery Address</span>
              <span className="text-zinc-900 dark:text-zinc-100 font-medium text-right truncate max-w-xs">{selectedDelivery?.address}</span>
            </div>
            <div className="p-3.5 flex justify-between items-center">
              <span className="text-zinc-500 dark:text-zinc-400">
                {(selectedDelivery?.is_free_delivery_promo || isSubsidizedDeliveryPromoOrder(selectedDelivery)) ? 'Rider Zone Fee (Promo Covered)' : 'Delivery Fee'}
              </span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100 font-mono">
                {formatNaira(selectedDelivery?.delivery_fee || 0)}
                {(selectedDelivery?.is_free_delivery_promo || isSubsidizedDeliveryPromoOrder(selectedDelivery))
                  ? ` (Cust: ${formatNaira(selectedDelivery?.customer_delivery_fee ?? 0)})`
                  : ''}
              </span>
            </div>
          </div>

          <Select
            label="Rider Dispatch Mode"
            value={riderType}
            onChange={(e) => {
              setRiderType(e.target.value as any)
              setReceiptUploadError(null)
            }}
            onValueChange={(val) => {
              setRiderType(val as any)
              setReceiptUploadError(null)
            }}
            options={[
              { value: 'internal', label: 'In-House Rider (Smokey Hut In-House Dispatch Rider)' },
              { value: 'third_party', label: 'Third-Party Rider (Uber, InDrive, Gokada, Bolt, GIG)' },
              {
                value: 'external_third_party',
                label: Number(selectedDelivery?.customer_delivery_fee) > 0
                  ? `Transfer to External 3P (Customer's Own Rider — Pay Out ${formatNaira(selectedDelivery?.customer_delivery_fee || 0)})`
                  : "Transfer to External 3P (Customer's Own Rider — Free Delivery ₦0 Payout)"
              },
              {
                value: 'store_pickup',
                label: Number(selectedDelivery?.customer_delivery_fee) > 0
                  ? `Transfer to Store Pickup Counter (No Payout — ${formatNaira(selectedDelivery?.customer_delivery_fee || 0)} Noted)`
                  : "Transfer to Store Pickup Counter (Free Delivery ₦0 — Customer's Own Rider)"
              },
            ]}
          />

          {riderType === 'external_third_party' ? (
            <div className="space-y-3.5">
              <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs space-y-1.5">
                <div className="font-semibold text-kumo-strong">
                  Transfer to External Third Party (Customer&apos;s Own Rider)
                </div>
                {(Number(selectedDelivery?.customer_delivery_fee) || 0) > 0 ? (
                  <p className="text-kumo-subtle leading-relaxed">
                    Customer paid <strong className="font-mono">{formatNaira(selectedDelivery?.customer_delivery_fee || 0)}</strong> for delivery.
                    This order will leave the Dispatch Board, remove any in-house rider ledger entry, and move to{' '}
                    <strong>Logistics → External Third Party</strong> so counter staff pay out the delivery fee when the customer&apos;s rider collects it.
                  </p>
                ) : (
                  <p className="text-kumo-subtle leading-relaxed">
                    Customer paid <strong className="font-mono">₦0</strong> for delivery (Free Delivery Promo).
                    This order will leave the Dispatch Board, remove any in-house rider ledger entry, and move to{' '}
                    <strong>Logistics → External Third Party</strong> so counter staff log the customer&apos;s rider handover with <strong>₦0 payout</strong>.
                  </p>
                )}
              </div>
              <Input
                label="Transfer Note / Reason (Optional)"
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                placeholder="e.g. Customer called to send their own dispatch rider"
              />
            </div>
          ) : riderType === 'store_pickup' ? (
            <div className="space-y-3.5">
              <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs space-y-1.5">
                <div className="font-semibold text-kumo-strong">
                  Transfer Order to Store Pickup Counter
                </div>
                {(Number(selectedDelivery?.customer_delivery_fee) || 0) > 0 ? (
                  <p className="text-kumo-subtle leading-relaxed">
                    Customer paid <strong className="font-mono">{formatNaira(selectedDelivery?.customer_delivery_fee || 0)}</strong> for delivery.
                    Transferring moves this order directly to the <strong>Store Pickup Counter</strong> with <strong>₦0 rider payout</strong> (order total is preserved and the original paid fee is recorded in order audit notes).
                  </p>
                ) : (
                  <p className="text-kumo-subtle leading-relaxed">
                    Customer paid <strong className="font-mono">₦0</strong> for delivery (Free Delivery promo). Since no delivery fee was paid to Smokey Hut,
                    this order will move directly to the <strong>Store Pickup Counter</strong> with <strong>₦0 payout</strong> for their rider to collect.
                  </p>
                )}
              </div>
              <Input
                label="Transfer Note / Reason (Optional)"
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                placeholder="e.g. Customer requested pickup at Store Pickup Counter"
              />
            </div>
          ) : riderType === 'internal' ? (
            <Select
              label="Select In-House Rider (Sorted by Active Availability & Fewest Trips)"
              value={internalRiderId}
              onChange={(e) => setInternalRiderId(Number(e.target.value))}
              onValueChange={(val) => setInternalRiderId(Number(val))}
              options={sortedInternalRiders.map(r => ({
                value: r.rider_user_id,
                label: `${r.rider_name} (${r.active_assignments} active trips • ${r.status.toUpperCase()})`
              }))}
            />
          ) : (
            <div className="space-y-3.5">
              <Select
                label="Third-Party Rider Company"
                value={thirdPartyName}
                onChange={(e) => setThirdPartyName(e.target.value)}
                options={[
                  { value: 'Uber Connect', label: 'Uber Connect (Uber App)' },
                  { value: 'InDrive Courier', label: 'InDrive Courier' },
                  { value: 'Gokada Express', label: 'Gokada Express' },
                  { value: 'Bolt Dispatch', label: 'Bolt Dispatch' },
                  { value: 'GIG Logistics', label: 'GIG Logistics' },
                  { value: 'Independent Courier', label: 'Independent Courier' }
                ]}
              />
              <Input
                label="Booked Delivery Fee (Charged by Third-Party Rider ₦)"
                type="number"
                value={bookedFee}
                onChange={(e) => setBookedFee(Number(e.target.value))}
                helperText={`Variance: ${formatNaira((selectedDelivery?.delivery_fee || 0) - bookedFee)}`}
                required
              />
              {bookedFee > (selectedDelivery?.delivery_fee || 0) && (
                <div className="p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg text-xs text-zinc-800 dark:text-zinc-200 font-sans flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-zinc-500 shrink-0" />
                  <span><strong>Subsidy Deficit Notice:</strong> Third-party rider charges {formatNaira(bookedFee - (selectedDelivery?.delivery_fee || 0))} more than customer paid. Management fee subsidy will be logged.</span>
                </div>
              )}

              {/* Compulsory 3rd-Party Receipt / Fare Proof Upload */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between gap-3">
                  <label className="text-sm font-semibold text-kumo-strong leading-tight">
                    Waybill Proof of Delivery Slip / Rider Fare Receipt
                    <span className="text-[#c0201f] font-bold ml-1 inline-block">*</span>
                  </label>
                  <span className="shrink-0 text-[10px] font-semibold text-zinc-700 bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 dark:text-zinc-300 px-2.5 py-0.5 rounded-lg uppercase tracking-wider">
                    Required
                  </span>
                </div>
                <p className="text-xs text-kumo-subtle leading-relaxed">
                  Upload waybill proof of delivery slip or charged fare screenshot from Uber, InDrive, Gokada, Bolt, GIG, etc., before confirming assignment.
                </p>

                <FileUpload
                  value={receiptImage || ''}
                  onChange={(newUrl) => {
                    setReceiptImage(newUrl || null)
                    if (newUrl) {
                      setReceiptUploadError(null)
                    }
                  }}
                  onFilesAccepted={(files) => {
                    if (files[0]) {
                      setReceiptUploadError(null)
                    }
                  }}
                  title="Click to upload or drop Waybill Slip / Fare Receipt"
                  description="PNG, JPG, or WEBP up to 5MB (Uber, InDrive, Gokada, Bolt, or GIG)"
                  browseLabel="Browse image"
                  draggingLabel="Drop receipt image"
                  fileReadyText="Proof of delivery attached"
                  accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp,application/pdf,.pdf"
                  showBorderBeam={true}
                  showFileList={true}
                />

                {receiptUploadError && (
                  <div className="flex items-center gap-1.5 text-xs text-[#c0201f] font-medium mt-1">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{receiptUploadError}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {isSuperAdmin && (riderType === 'internal' || riderType === 'third_party' || riderType === 'external_third_party') && (
            <HistoricalBackfillSection
              enabled={assignCustomDateEnabled}
              onEnabledChange={(checked) => {
                setAssignCustomDateEnabled(checked)
                setAssignBackfillError('')
                if (checked) {
                  setReceiptUploadError(null)
                }
              }}
              date={assignCustomDate}
              time={assignCustomTime}
              onDateChange={setAssignCustomDate}
              onTimeChange={setAssignCustomTime}
              variant={riderType === 'external_third_party' ? 'external_transfer' : 'dispatch'}
              markDelivered={assignMarkDelivered}
              onMarkDeliveredChange={setAssignMarkDelivered}
              reason={assignBackfillReason}
              onReasonChange={setAssignBackfillReason}
              error={assignBackfillError}
            />
          )}
        </form>
      </Dialog>

      {/* Dispatch Trip Details Modal */}
      {selectedDetailsDelivery && (
        <Dialog
          isOpen={isDetailsModalOpen}
          onClose={() => setIsDetailsModalOpen(false)}
          title={`Delivery Dispatch: ${selectedDetailsDelivery.order_ref}`}
          description="Customer delivery manifest, assigned rider, and trip routing"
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
              {selectedDetailsDelivery.status !== 'delivered' && (
                <div className="flex items-center gap-2 flex-wrap justify-end">
                  {(!selectedDetailsDelivery.assigned_rider || selectedDetailsDelivery.assigned_rider === 'Unassigned' || selectedDetailsDelivery.status === 'pending') ? (
                    <>
                      <ActionMenu
                        label="Transfer"
                        size="md"
                        variant="outline"
                        align="right"
                        items={buildTransferMenuItems(selectedDetailsDelivery, true)}
                      />
                      <Button
                        variant="primary"
                        size="md"
                        onClick={() => {
                          setIsDetailsModalOpen(false)
                          handleOpenAssign(selectedDetailsDelivery, 'internal')
                        }}
                      >
                        Assign Rider
                      </Button>
                    </>
                  ) : (
                    <>
                      {hasPermission('perm_queue_assign') && (
                        <>
                          <ActionMenu
                            label="Transfer"
                            size="md"
                            variant="outline"
                            align="right"
                            items={buildTransferMenuItems(selectedDetailsDelivery, true)}
                          />
                          <Button
                            variant="outline"
                            size="md"
                            onClick={() => {
                              setIsDetailsModalOpen(false)
                              handleOpenAssign(selectedDetailsDelivery, 'internal')
                            }}
                          >
                            Reassign Rider
                          </Button>
                          <Button
                            variant="secondary"
                            size="md"
                            className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                            onClick={async () => {
                              await unassignRider(selectedDetailsDelivery.order_ref)
                              setIsDetailsModalOpen(false)
                            }}
                          >
                            Unassign Rider
                          </Button>
                        </>
                      )}
                      {selectedDetailsDelivery.status === 'assigned' ? (
                        <Button
                          variant="primary"
                          size="md"
                          onClick={async () => {
                            const ok = await confirmRiderCollect(selectedDetailsDelivery.id, selectedDetailsDelivery)
                            if (ok) {
                              const nowTime = new Date().toISOString().replace('T', ' ').substring(0, 19)
                              setBackendDeliveries(prev => prev.map(item =>
                                (item.id === selectedDetailsDelivery.id || getCanonicalOrderRef(item) === getCanonicalOrderRef(selectedDetailsDelivery))
                                  ? { ...item, status: 'in_transit', pickup_at: nowTime }
                                  : item
                              ))
                              setIsDetailsModalOpen(false)
                            }
                          }}
                        >
                          Rider Collect
                        </Button>
                      ) : (selectedDetailsDelivery.status === 'in_transit' || selectedDetailsDelivery.status === 'out_for_delivery') ? (
                        <Button
                          variant="primary"
                          size="md"
                          onClick={() => {
                            handleMarkDelivered(selectedDetailsDelivery)
                            setIsDetailsModalOpen(false)
                          }}
                        >
                          Delivered
                        </Button>
                      ) : null}
                    </>
                  )}
                </div>
              )}
              {isSuperAdmin && canBackfillAssignedOrder(currentAccount, selectedDetailsDelivery) && (
                <Button
                  variant="outline"
                  size="md"
                  leftIcon={<CalendarClock className="w-4 h-4" />}
                  onClick={() =>
                    setBackfillTarget({
                      delivery: selectedDetailsDelivery,
                      modalTarget: {
                        orderRef: selectedDetailsDelivery.order_ref,
                        customerName: selectedDetailsDelivery.customer_name,
                        currentStatus: selectedDetailsDelivery.status,
                        assignedRider: selectedDetailsDelivery.assigned_rider,
                        assignedRiderId: selectedDetailsDelivery.assigned_rider_id,
                        riderType: selectedDetailsDelivery.rider_type,
                        defaultDate: selectedDetailsDelivery.dispatch_date,
                      },
                    })
                  }
                >
                  Backfill Delivered Date
                </Button>
              )}
            </div>
          }
        >
          <div className="space-y-4">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 shadow-2xs font-sans">
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                    Delivery Destination &amp; Order Contents
                  </span>
                  <div className="flex items-center gap-3">
                    {selectedDetailsDelivery.phone && (
                      <>
                        {buildWhatsAppUrl(
                          selectedDetailsDelivery.phone,
                          buildOutForDeliveryMessage({
                            customerName: selectedDetailsDelivery.customer_name,
                            orderRef: selectedDetailsDelivery.order_ref,
                            riderName:
                              selectedDetailsDelivery.assigned_rider !== 'Unassigned'
                                ? selectedDetailsDelivery.assigned_rider
                                : undefined,
                          })
                        ) && (
                          <a
                            href={
                              buildWhatsAppUrl(
                                selectedDetailsDelivery.phone,
                                buildOutForDeliveryMessage({
                                  customerName: selectedDetailsDelivery.customer_name,
                                  orderRef: selectedDetailsDelivery.order_ref,
                                  riderName:
                                    selectedDetailsDelivery.assigned_rider !== 'Unassigned'
                                      ? selectedDetailsDelivery.assigned_rider
                                      : undefined,
                                })
                              )!
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300 font-medium underline underline-offset-2"
                          >
                            <MessageCircle className="w-3 h-3" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                        <a
                          href={`tel:${selectedDetailsDelivery.phone}`}
                          className="inline-flex items-center gap-1 text-xs text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200 font-medium underline underline-offset-2"
                        >
                          <Phone className="w-3 h-3" />
                          <span>Call Customer</span>
                        </a>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Customer Name</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-semibold">{selectedDetailsDelivery.customer_name}</span>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Phone Number</span>
                  <CopyableText value={selectedDetailsDelivery.phone} label="Phone" mono className="text-zinc-900 dark:text-zinc-100" />
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Delivery Address</span>
                  <CopyableText value={selectedDetailsDelivery.address} label="Address" className="text-zinc-900 dark:text-zinc-100 font-medium" />
                </div>
                {parseOrderNotes(selectedDetailsDelivery.notes).deliveryNote && (
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Delivery Note</span>
                    <div className="flex-1 bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700/80 rounded-lg p-2.5 text-zinc-900 dark:text-zinc-100">
                      <div className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400 font-semibold text-[11px] uppercase tracking-wider mb-1">
                        <FileText className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
                        <span>Customer Instructions</span>
                      </div>
                      <p className="text-[12.5px] font-medium leading-relaxed whitespace-pre-wrap text-zinc-900 dark:text-zinc-100">
                        {parseOrderNotes(selectedDetailsDelivery.notes).deliveryNote}
                      </p>
                    </div>
                  </div>
                )}
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Meal Pack</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-medium">{selectedDetailsDelivery.items_summary}</span>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">
                    {(selectedDetailsDelivery.is_free_delivery_promo || isSubsidizedDeliveryPromoOrder(selectedDetailsDelivery)) ? 'Rider Zone Fee' : 'Customer Paid Fee'}
                  </span>
                  <div className="flex flex-col">
                    <span className="text-zinc-900 dark:text-zinc-100 font-semibold font-mono">{formatNaira(selectedDetailsDelivery.delivery_fee)}</span>
                    {(selectedDetailsDelivery.is_free_delivery_promo || isSubsidizedDeliveryPromoOrder(selectedDetailsDelivery)) && (
                      <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                        Promo Delivery — Customer paid {formatNaira(selectedDetailsDelivery.customer_delivery_fee ?? 0)}, rider covered at zone fee
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="p-4 space-y-3">
                <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider block">
                  Dispatch &amp; Delivery Rider
                </span>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Current Status</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-medium capitalize">{selectedDetailsDelivery.status.replace(/_/g, ' ')}</span>
                </div>
                <div className="flex items-start text-[13px]">
                  <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Assigned Rider</span>
                  <span className="text-zinc-900 dark:text-zinc-100 font-semibold">{selectedDetailsDelivery.assigned_rider || 'Unassigned'}</span>
                </div>
                {selectedDetailsDelivery.decline_reason && (
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Previous Decline Reason</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-medium">{selectedDetailsDelivery.decline_reason}</span>
                  </div>
                )}
                {selectedDetailsDelivery.booked_fee && (
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Rider Booked Fee</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-mono">{formatNaira(selectedDetailsDelivery.booked_fee)}</span>
                  </div>
                )}
                {selectedDetailsDelivery.dispatch_date && (
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Dispatch Date</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-mono">{selectedDetailsDelivery.dispatch_date}</span>
                  </div>
                )}
                {selectedDetailsDelivery.pickup_at && (
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Food Pickup Time</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-mono">{formatDate(selectedDetailsDelivery.pickup_at)}</span>
                  </div>
                )}
                {selectedDetailsDelivery.delivered_at && (
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Delivered Timestamp</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-mono">{formatDate(selectedDetailsDelivery.delivered_at)}</span>
                  </div>
                )}
                {selectedDetailsDelivery.fee_evidence_path && (
                  <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-500 dark:text-zinc-400 text-xs block font-medium">Attached Waybill / Fare Receipt</span>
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
                          onClick={() => openImageSafe(selectedDetailsDelivery.fee_evidence_path!, `Waybill-${selectedDetailsDelivery.order_ref}`)}
                          className="inline-flex items-center justify-center p-1.5 text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-700 transition cursor-pointer"
                          title="Open in new browser tab"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div 
                      onClick={() => setIsLightboxOpen(true)}
                      className="max-w-xs rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-zinc-950 cursor-zoom-in hover:border-zinc-400 transition group relative flex items-center justify-center p-1"
                      title="Click to view full size"
                    >
                      <img
                        src={selectedDetailsDelivery.fee_evidence_path}
                        alt="Waybill Fare Proof"
                        className="w-full h-auto max-h-48 object-contain transition group-hover:scale-[1.01]"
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
        </Dialog>
      )}

      {/* FULL-SIZE WAYBILL LIGHTBOX MODAL */}
      {isLightboxOpen && selectedDetailsDelivery?.fee_evidence_path && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col animate-in fade-in duration-150">
          {/* Lightbox Top Bar */}
          <div className="h-14 px-4 sm:px-6 flex items-center justify-between border-b border-white/10 bg-black/40 shrink-0">
            <div className="flex items-center gap-3 text-white min-w-0">
              <span className="text-sm font-semibold truncate">
                Waybill Proof · Order {selectedDetailsDelivery.order_ref}
              </span>
              {selectedDetailsDelivery.assigned_rider && (
                <span className="hidden sm:inline-flex text-xs px-2 py-0.5 rounded-md bg-white/10 text-zinc-300">
                  {selectedDetailsDelivery.assigned_rider}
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
                onClick={() => openImageSafe(selectedDetailsDelivery.fee_evidence_path!, `Waybill-${selectedDetailsDelivery.order_ref}`)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-200 bg-white/10 hover:bg-white/20 rounded-lg transition cursor-pointer"
                title="Open in new browser tab"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">New Tab</span>
              </button>
              <button
                type="button"
                onClick={() => downloadImage(selectedDetailsDelivery.fee_evidence_path!, `waybill-${selectedDetailsDelivery.order_ref}.jpg`)}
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
                src={selectedDetailsDelivery.fee_evidence_path}
                alt={`Waybill Proof for Order ${selectedDetailsDelivery.order_ref}`}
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

      {/* Delivery PIN Verification Modal */}
      <Dialog
        isOpen={pinConfirmTarget !== null}
        onClose={closeBoardPinModal}
        title="Verify Customer Delivery PIN"
        maxWidth="md"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="secondary" size="md" onClick={closeBoardPinModal} disabled={isBoardVerifying}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              disabled={isBoardVerifying || (boardPinInput.replace(/\D/g, '').length !== 4 && !boardOverrideReason.trim())}
              onClick={submitBoardMarkDelivered}
            >
              {isBoardVerifying ? 'Verifying...' : 'Confirm Delivered'}
            </Button>
          </div>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
            <p className="font-semibold text-sm text-zinc-900 dark:text-zinc-100">
              Order #{pinConfirmTarget?.order_ref}
            </p>
            <p className="text-zinc-600 dark:text-zinc-400 mt-0.5">
              Customer: <strong>{pinConfirmTarget?.customer_name}</strong> ({pinConfirmTarget?.phone})
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="board-delivery-pin" className="block font-semibold text-zinc-800 dark:text-zinc-200">
              Customer 4-Digit Delivery PIN
            </label>
            <input
              id="board-delivery-pin"
              type="text"
              inputMode="numeric"
              maxLength={4}
              placeholder="e.g. 4829"
              value={boardPinInput}
              onChange={(e) => {
                setBoardPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))
                if (boardPinError) setBoardPinError('')
              }}
              className="w-full h-11 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-center text-lg font-mono font-bold tracking-[0.35em]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="board-override-reason" className="block font-medium text-zinc-600 dark:text-zinc-400">
              Admin Override Reason (optional, only if customer cannot provide PIN)
            </label>
            <input
              id="board-override-reason"
              type="text"
              placeholder="e.g. Verified via phone call with customer"
              value={boardOverrideReason}
              onChange={(e) => {
                setBoardOverrideReason(e.target.value)
                if (boardPinError) setBoardPinError('')
              }}
              className="w-full h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
            />
          </div>

          {boardPinError && (
            <p className="text-[11px] font-medium text-red-600 dark:text-red-400">{boardPinError}</p>
          )}
        </div>
      </Dialog>

      {/* Batch In-House Rider Dispatch Modal */}
      <Dialog
        isOpen={batchAssignTargets.length > 0}
        onClose={() => !isBatchAssigning && setBatchAssignTargets([])}
        title={`Batch Assign In-House Rider (${batchAssignTargets.length} Orders)`}
        description="Dispatch multiple corridor orders simultaneously to one in-house rider."
        maxWidth="md"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="secondary" size="md" type="button" onClick={() => setBatchAssignTargets([])} disabled={isBatchAssigning}>
              Cancel
            </Button>
            <Button variant="primary" size="md" type="submit" form="batch-assign-rider-form" disabled={isBatchAssigning}>
              {isBatchAssigning ? 'Dispatching...' : `Assign ${batchAssignTargets.length} Orders`}
            </Button>
          </div>
        }
      >
        <form id="batch-assign-rider-form" onSubmit={handleConfirmBatchAssign} className="space-y-4">
          <div className="max-h-40 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-200/70 dark:divide-zinc-800 text-xs">
            {batchAssignTargets.map(item => (
              <div key={item.order_ref} className="px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-semibold text-kumo-strong">{item.order_ref}</span>
                  <span className="text-kumo-subtle ml-2 truncate">{item.customer_name}</span>
                </div>
                <span className="text-[11px] text-kumo-subtle truncate max-w-[160px]">{item.address}</span>
              </div>
            ))}
          </div>

          <Select
            label="Select In-House Rider (Fewest Active Trips First)"
            value={batchRiderId}
            onChange={(e) => setBatchRiderId(Number(e.target.value))}
            onValueChange={(val) => setBatchRiderId(Number(val))}
            options={sortedInternalRiders.map(r => ({
              value: r.rider_user_id,
              label: `${r.rider_name} (${r.active_assignments} active trips • ${r.status.toUpperCase()})`,
            }))}
          />
        </form>
      </Dialog>

      {/* Bulk Transfer to External Third Party Modal */}
      <Dialog
        isOpen={batchExternal3PTargets.length > 0}
        onClose={() => !isBatchExternal3PTransferring && setBatchExternal3PTargets([])}
        title={`Bulk Transfer to External 3P (${batchExternal3PTargets.length} Orders)`}
        description="Move selected orders to Logistics → External Third Party so counter staff can log handover & delivery fee payout for the customer's rider."
        maxWidth="lg"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button
              variant="secondary"
              size="md"
              type="button"
              onClick={() => setBatchExternal3PTargets([])}
              disabled={isBatchExternal3PTransferring}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              type="submit"
              form="batch-external-3p-form"
              disabled={isBatchExternal3PTransferring}
            >
              {isBatchExternal3PTransferring && batchExternal3PProgress
                ? `Transferring ${batchExternal3PProgress.done} of ${batchExternal3PProgress.total}...`
                : isSuperAdmin && batchExternal3PBackfillEnabled
                  ? `Backfill & Transfer ${batchExternal3PTargets.length} Orders`
                  : `Transfer ${batchExternal3PTargets.length} Orders to External 3P`}
            </Button>
          </div>
        }
      >
        <form id="batch-external-3p-form" onSubmit={handleConfirmBatchExternal3P} className="space-y-4">
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 p-3 text-xs">
            <div>
              <span className="text-[11px] text-kumo-subtle block">Selected Orders</span>
              <span className="font-semibold text-kumo-strong font-mono">{batchExternal3PSummary.totalCount}</span>
            </div>
            <div>
              <span className="text-[11px] text-kumo-subtle block">Paid / Free Promo</span>
              <span className="font-semibold text-kumo-strong font-mono">
                {batchExternal3PSummary.paidCount} paid · {batchExternal3PSummary.freeCount} ₦0
              </span>
            </div>
            <div className="text-right">
              <span className="text-[11px] text-kumo-subtle block">Payout Queue</span>
              <span className="font-semibold text-kumo-strong font-mono">
                {formatNaira(batchExternal3PSummary.totalPayoutQueue)}
              </span>
            </div>
          </div>

          <div className="max-h-44 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-200/70 dark:divide-zinc-800 text-xs">
            {batchExternal3PTargets.map(item => {
              const fee = Math.max(0, Number(item.customer_delivery_fee) || 0)
              return (
                <div key={item.order_ref} className="px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-semibold text-kumo-strong">{item.order_ref}</span>
                    <span className="text-kumo-subtle ml-2 truncate">{item.customer_name}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-kumo-subtle truncate max-w-[140px] hidden sm:inline">
                      {item.address}
                    </span>
                    <span className="px-2 py-0.5 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 font-mono text-[11px] font-semibold text-kumo-strong">
                      {fee > 0 ? formatNaira(fee) : '₦0 Free'}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>

          <Input
            label="Shared Transfer Note / Reason (Optional)"
            value={batchExternal3PReason}
            onChange={(e) => setBatchExternal3PReason(e.target.value)}
            placeholder="e.g. Bulk dispatch batch collected by customer's logistics rider"
          />

          {isSuperAdmin && (
            <HistoricalBackfillSection
              enabled={batchExternal3PBackfillEnabled}
              onEnabledChange={(checked) => {
                setBatchExternal3PBackfillEnabled(checked)
                setBatchExternal3PError('')
              }}
              date={batchExternal3PBackfillDate}
              time={batchExternal3PBackfillTime}
              onDateChange={setBatchExternal3PBackfillDate}
              onTimeChange={setBatchExternal3PBackfillTime}
              variant="external_transfer"
              error={batchExternal3PError}
            />
          )}
        </form>
      </Dialog>

      {isSuperAdmin && (
        <BackfillDeliveredModal
          isOpen={Boolean(backfillTarget)}
          target={backfillTarget?.modalTarget || null}
          onClose={() => setBackfillTarget(null)}
          onSubmit={async (payload) => {
            if (!backfillTarget) return false
            const ok = await backfillAssignedOrderDelivered(
              backfillTarget.delivery.id,
              payload,
              backfillTarget.delivery
            )
            if (!ok) return false
            const deliveredIso = `${payload.deliveryDate}T${payload.deliveryTime}:00+01:00`
            const targetRef = getCanonicalOrderRef(backfillTarget.delivery)
            setBackendDeliveries(prev =>
              prev.map(item =>
                item.id === backfillTarget.delivery.id || getCanonicalOrderRef(item) === targetRef
                  ? {
                      ...item,
                      status: 'delivered',
                      delivered_at: deliveredIso,
                      dispatch_date: payload.deliveryDate,
                      assigned_rider: payload.riderName || item.assigned_rider,
                      assigned_rider_id: payload.riderId ?? item.assigned_rider_id,
                      rider_type: payload.riderType || item.rider_type,
                    }
                  : item
              )
            )
            refreshWebsiteOrders?.()
            return true
          }}
        />
      )}
    </div>
  )
}
export default LogisticsBoardPage
