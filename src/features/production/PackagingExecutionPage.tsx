import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import { useSmokeyOps } from '@/context/SmokeyOpsContext'
import { PackagingQueueOrder, PackagingMaterialDaily } from '@/lib/smokeyData'
import {
  getCanonicalOrderRef,
  extractNumericOrderId,
  deduplicateByOrderRef,
  isStorePickupOrder,
  isFreeDeliveryPromoOrder,
} from '@/lib/orderCanonical'
import { OrderQueries, OrderSyncManager, type OrderCursor, type AuthoritativeOrder } from '@/services/orders'
import { MetricCard } from '@/components/ui/MetricCard'
import { DataTable, ColumnDef } from '@/components/ui/DataTable'
import { OrderLocationBanner } from '@/components/ui/OrderLocationBanner'
import { StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { TableActionButton } from '@/components/ui/TableActionButton'
import { PageHeader } from '@/components/ui/PageHeader'
import { KumoTabs } from '@/components/ui/KumoTabs'
import { Select } from '@/components/ui/Select'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { Tooltip } from '@/components/ui/Tooltip'
import { Toggle } from '@/components/ui/Toggle'
import { OrderAgeBadge, useNowTick } from '@/components/ui/OrderAgeBadge'
import { CopyableText } from '@/components/ui/CopyableText'
import { computeOrderSla } from '@/lib/orderSla'
import { aggregatePendingMealDemand, formatPrepDemandForClipboard } from '@/lib/prepDemand'
import { formatNaira, formatDate, cleanOrderNotes, cn } from '@/lib/utils'
import { type DateRange, isWithinDateRange } from '@/components/ui/DateRangePicker'
import { resolveDateRangeBounds, formatDateRangeLabel } from '@/lib/dateFilterUtils'
import {
  countMatchingOrderSearchRows,
  useOrderSearchRedirect,
  useSyncedOrderSearchParam,
} from '@/hooks/useOrderSearchRedirect'
import { 
  Package, 
  ShoppingBag, 
  CheckCircle2, 
  Clock, 
  AlertCircle, 
  Layers, 
  Send, 
  Plus, 
  Trash2, 
  Check,
  Sparkles,
  Eye,
  ArrowRightLeft,
  RotateCcw,
  Copy,
  ChevronDown,
  ChevronUp
} from 'lucide-react'

const mapAuthoritativeToPackagingOrder = (raw: AuthoritativeOrder): PackagingQueueOrder => {
  const canonicalRef = getCanonicalOrderRef(raw)
  const numId = extractNumericOrderId(raw.id ?? canonicalRef, 10000)
  const isScheduled = Boolean(raw.scheduled_delivery_date) || Boolean(raw.notes && raw.notes.includes('[Scheduled Delivery:'))
  const items = Array.isArray(raw.order_items)
    ? raw.order_items.map((i: any) => ({
        product_name: i.name || 'Meal Item',
        quantity: Number(i.qty) || 1,
        unit_price: Number(i.price) || 0,
        line_total: (Number(i.price) || 0) * (Number(i.qty) || 1)
      }))
    : []
  const itemsSummary = items.map(i => `${i.quantity}x ${i.product_name}`).join(', ') || raw.notes || 'Packed Meal'

  return {
    id: numId,
    order_ref: canonicalRef,
    customer_name: raw.customer_name || 'Customer',
    phone: raw.customer_phone || '',
    address: raw.delivery_address || 'Store Pickup',
    total_amount: Number(raw.total) || 0,
    delivery_fee: Number(raw.delivery_fee) || 0,
    base_delivery_fee: Number(raw.base_delivery_fee) || 0,
    delivery_zone: raw.delivery_zone || null,
    is_free_delivery_promo: isFreeDeliveryPromoOrder(raw),
    delivery_mode: isScheduled ? 'scheduled' : 'instant',
    scheduled_delivery_date: raw.scheduled_delivery_date || null,
    payment_status: (raw.paid_at || raw.status === 'processing' || raw.status === 'delivered') ? 'paid' : 'pending',
    order_status: (raw.packaging_status as any) || (raw.delivery_status === 'Delivered' ? 'packaged' : 'ready_for_fulfillment'),
    items_summary: itemsSummary,
    items,
    packaging_materials_picked: [],
    notes: raw.notes || '',
    packaged_at: raw.packaged_at || null,
    packaged_by_name: raw.packaged_by || 'Kitchen Staff',
    created_at: raw.created_at || new Date().toISOString()
  }
}

export const PackagingExecutionPage: React.FC = () => {
  const {
    packagingQueue,
    logisticsDeliveries,
    storePickups,
    packagingProducts,
    packagingMaterialsDaily,
    hasHydratedOrders,
    startPackagingOrder,
    confirmPackagingOrder,
    addPackagingQueueOrder,
    issuePackagingFromCentral,
    returnPackagingToCentral,
    currentAccount,
    hasPermission
  } = useSmokeyOps()

  const [activeTab, setActiveTab] = useState<'ready' | 'daily' | 'history'>('ready')
  const [isManualOrderModalOpen, setIsManualOrderModalOpen] = useState(false)
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false)
  const [isPrepTallyExpanded, setIsPrepTallyExpanded] = useState(false)
  const [showOverdueOnly, setShowOverdueOnly] = useState(false)
  const [copiedPrepList, setCopiedPrepList] = useState(false)
  const nowMs = useNowTick(30_000)
  
  // Shift Requisition State
  const [isRequisitionModalOpen, setIsRequisitionModalOpen] = useState(false)
  const [requisitionMode, setRequisitionMode] = useState<'single' | 'multiple'>('single')
  const [requisitionProductId, setRequisitionProductId] = useState<number>(packagingProducts[0]?.id || 93)
  const [requisitionQty, setRequisitionQty] = useState<number>(30)
  const [multipleRequisitionItems, setMultipleRequisitionItems] = useState<Array<{ productId: number; quantity: number }>>([
    { productId: packagingProducts[0]?.id || 93, quantity: 25 },
    { productId: packagingProducts[1]?.id || 94, quantity: 25 }
  ])
  const [requisitionNotes, setRequisitionNotes] = useState<string>('Bench stock top-up for active shift orders')

  // End of Day Return & Wastage State
  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false)
  const [returnItems, setReturnItems] = useState<Array<{ productId: number; returnQty: number; damagedQty: number }>>([])
  const [returnNotes, setReturnNotes] = useState<string>('EOD return of unused packaging materials')
  const [returnVerifiedBy, setReturnVerifiedBy] = useState<string>('')

  const [selectedDetailsOrder, setSelectedDetailsOrder] = useState<PackagingQueueOrder | null>(null)

  const handleOpenDetails = (order: PackagingQueueOrder) => {
    setSelectedDetailsOrder(order)
    setIsDetailsModalOpen(true)
  }

  // Open EOD Return modal with active bench products
  const handleOpenReturnModal = () => {
    setReturnItems(packagingProducts.map(p => ({
      productId: p.id,
      returnQty: 0,
      damagedQty: 0
    })))
    setReturnVerifiedBy(currentAccount?.name || 'Shift Supervisor')
    setReturnNotes('EOD shift return and packaging materials reconciliation')
    setIsReturnModalOpen(true)
  }

  // Manual Order Form State
  const [manualOrderForm, setManualOrderForm] = useState({
    customer_name: '',
    phone: '',
    address: '',
    items_summary: '',
    total_amount: 15000,
    delivery_fee: 2500,
    payment_status: 'paid' as 'paid' | 'pending'
  })

  // Server-side pagination for historical packaged orders
  const [historyPage, setHistoryPage] = useState(1)
  const [historyTotalCount, setHistoryTotalCount] = useState(0)
  const [serverHistoryOrders, setServerHistoryOrders] = useState<PackagingQueueOrder[]>([])
  const [isHistoryLoading, setIsHistoryLoading] = useState(false)
  const [hasLoadedHistory, setHasLoadedHistory] = useState(false)
  const [historySearch, setHistorySearch] = useState('')
  const [dateRange, setDateRange] = useState<DateRange>({ start: null, end: null, presetKey: 'all' })
  const hasLoadedHistoryRef = useRef(false)
  const prevTabRef = useRef<'ready' | 'daily' | 'history'>('ready')

  const periodLabel = useMemo(() => formatDateRangeLabel(dateRange), [dateRange])
  const isDateFiltered = periodLabel !== 'All Records'

  const fetchHistoryPage = useCallback(async (options?: { silent?: boolean }) => {
    const silent = Boolean(options?.silent)
    if (!silent) {
      setIsHistoryLoading(true)
    }
    try {
      const bounds = resolveDateRangeBounds(dateRange)
      const res = await OrderQueries.getPackagedOrdersPage({
        search: historySearch.trim() || undefined,
        page: historyPage,
        limit: 50,
        dateRange: bounds ? { fromIso: bounds.fromIso, toIso: bounds.toIso } : undefined,
      })
      const mapped = res.items.map(mapAuthoritativeToPackagingOrder)
      setServerHistoryOrders(mapped)
      setHistoryTotalCount(res.totalCount)
      hasLoadedHistoryRef.current = true
      setHasLoadedHistory(true)
    } catch (err) {
      console.warn('Error fetching packaged orders page:', err)
      hasLoadedHistoryRef.current = true
      setHasLoadedHistory(true)
    } finally {
      if (!silent) {
        setIsHistoryLoading(false)
      }
    }
  }, [historySearch, historyPage, dateRange])

  useEffect(() => {
    const tabChangedToHistory = prevTabRef.current !== 'history' && activeTab === 'history'
    prevTabRef.current = activeTab

    if (activeTab === 'history') {
      fetchHistoryPage({ silent: tabChangedToHistory && hasLoadedHistoryRef.current })
    } else if (!hasLoadedHistoryRef.current) {
      // Prefetch page 1 + total count on mount so KPI badge is accurate and tab switch never flashes empty
      fetchHistoryPage({ silent: true })
    }
  }, [activeTab, fetchHistoryPage])

  // Real-time synchronization for packaged history orders (debounced & silent so rows never flash)
  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null
    const unsubscribe = OrderSyncManager.subscribe((event) => {
      if (
        event.event === 'order.updated' ||
        event.event === 'order.lifecycle_transition' ||
        event.event === 'order.created' ||
        event.event === 'order.deleted'
      ) {
        if (debounceTimer) clearTimeout(debounceTimer)
        debounceTimer = setTimeout(() => {
          debounceTimer = null
          fetchHistoryPage({ silent: true })
        }, 400)
      }
    })
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer)
      unsubscribe()
    }
  }, [fetchHistoryPage])

  // Filter queues with defensive invariant: any order already packaged/dispatched on the Logistics Board or collected/ready at Store Pickup Counter cannot appear in Ready/In-Packaging
  const dispatchedOrPickupRefs = useMemo(() => {
    const refs = new Set<string>()
    logisticsDeliveries.forEach(d => {
      if (d.status === 'in_transit' || d.status === 'delivered' || d.status === 'assigned') {
        const ref = getCanonicalOrderRef(d)
        if (ref) refs.add(ref)
      }
    })
    storePickups.forEach(p => {
      // ONLY exclude store pickups that have actually been packaged or collected
      if (p.packaged_at || p.order_status === 'collected') {
        const ref = getCanonicalOrderRef(p)
        if (ref) refs.add(ref)
      }
    })
    return refs
  }, [logisticsDeliveries, storePickups])

  const uniquePackagingQueue = useMemo(() => deduplicateByOrderRef(packagingQueue), [packagingQueue])

  // Server-side historical search for Ready / Orders to Pack tab (guarantees any order ref is found regardless of age)
  const [readySearch, setReadySearch] = useSyncedOrderSearchParam()
  const [serverReadyMatches, setServerReadyMatches] = useState<PackagingQueueOrder[]>([])
  const [isSearchingReady, setIsSearchingReady] = useState(false)

  useEffect(() => {
    const q = readySearch.trim()
    if (!q || q.length < 2) {
      setServerReadyMatches([])
      setIsSearchingReady(false)
      return
    }

    let cancelled = false
    const timer = setTimeout(async () => {
      setIsSearchingReady(true)
      try {
        const res = await OrderQueries.getPackagingQueue({ tab: 'ready', search: q }, undefined, 50)
        if (!cancelled) {
          setServerReadyMatches(res.items.map(mapAuthoritativeToPackagingOrder))
        }
      } catch (err) {
        console.warn('Error searching ready packaging orders:', err)
      } finally {
        if (!cancelled) setIsSearchingReady(false)
      }
    }, 250)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [readySearch])

  const handlePackOrderFromTable = useCallback((order: PackagingQueueOrder) => {
    startPackagingOrder(order.id, [], true)
    const canonicalRef = getCanonicalOrderRef(order)
    if (canonicalRef) {
      setServerReadyMatches(prev => prev.filter(item => getCanonicalOrderRef(item) !== canonicalRef))
    }
  }, [startPackagingOrder])

  const readyOrders = useMemo(() => {
    const merged = deduplicateByOrderRef([...uniquePackagingQueue, ...serverReadyMatches])
    const baseReady = merged.filter(o =>
      (o.order_status === 'ready_for_fulfillment' || o.order_status === 'in_packaging') &&
      !o.packaged_at &&
      !dispatchedOrPickupRefs.has(getCanonicalOrderRef(o))
    )
    if (!isDateFiltered) return baseReady
    return baseReady.filter(o => isWithinDateRange(o.scheduled_delivery_date || o.created_at, dateRange))
  }, [uniquePackagingQueue, serverReadyMatches, dispatchedOrPickupRefs, isDateFiltered, dateRange])

  const prepDemand = useMemo(() => aggregatePendingMealDemand(readyOrders), [readyOrders])
  const pickupReadyCount = useMemo(() => readyOrders.filter(o => isStorePickupOrder(o)).length, [readyOrders])
  const doorDeliveryReadyCount = Math.max(0, readyOrders.length - pickupReadyCount)
  const overdueReadyOrders = useMemo(
    () => readyOrders.filter(o => computeOrderSla(o.created_at, 'packaging', nowMs)?.isOverdue),
    [readyOrders, nowMs]
  )
  const displayedReadyOrders = useMemo(
    () => (showOverdueOnly && overdueReadyOrders.length > 0 ? overdueReadyOrders : readyOrders),
    [showOverdueOnly, overdueReadyOrders, readyOrders]
  )
  const handleCopyPrepDemand = async () => {
    const text = formatPrepDemandForClipboard(prepDemand, {
      pickupCount: pickupReadyCount,
      deliveryCount: doorDeliveryReadyCount,
    })
    try {
      await navigator.clipboard.writeText(text)
      setCopiedPrepList(true)
      window.setTimeout(() => setCopiedPrepList(false), 1800)
    } catch {}
  }

  const historyOrders = serverHistoryOrders

  // KPIs
  const totalDailyMaterials = packagingMaterialsDaily.reduce((acc, m) => acc + m.total_consumed, 0)

  const activeSearchQuery =
    activeTab === 'ready' ? readySearch : activeTab === 'history' ? historySearch : ''
  const activeVisibleMatchCount =
    activeTab === 'ready'
      ? countMatchingOrderSearchRows(readyOrders, readySearch)
      : activeTab === 'history'
        ? historyOrders.length
        : 1

  const {
    resolution: orderRedirectResolution,
    dismiss: dismissOrderRedirect,
  } = useOrderSearchRedirect({
    currentPage: 'packaging',
    searchQuery: activeSearchQuery,
    visibleMatchCount: activeVisibleMatchCount,
    isDateFiltered,
    currentTab: activeTab,
    enabled:
      activeTab !== 'daily' &&
      !(activeTab === 'ready' && isSearchingReady) &&
      !(activeTab === 'history' && isHistoryLoading),
  })

  const handleConfirmManualOrder = (e: React.FormEvent) => {
    e.preventDefault()
    addPackagingQueueOrder({
      customer_name: manualOrderForm.customer_name,
      phone: manualOrderForm.phone,
      address: manualOrderForm.address,
      items_summary: manualOrderForm.items_summary,
      total_amount: Number(manualOrderForm.total_amount),
      delivery_fee: Number(manualOrderForm.delivery_fee),
      payment_status: manualOrderForm.payment_status
    })
    setIsManualOrderModalOpen(false)
    setManualOrderForm({
      customer_name: '',
      phone: '',
      address: '',
      items_summary: '',
      total_amount: 15000,
      delivery_fee: 2500,
      payment_status: 'paid'
    })
    setActiveTab('ready')
  }

  // Column defs for Ready for Packaging
  const readyColumns: ColumnDef<PackagingQueueOrder>[] = [
    {
      key: 'order_ref',
      header: 'Order Ref',
      accessor: (o) => (
        <div className="space-y-1">
          <CopyableText value={o.order_ref} label="Order Ref" className="font-medium text-xs text-kumo-strong font-sans" />
          <div>
            <OrderAgeBadge timestamp={o.created_at} queue="packaging" nowMs={nowMs} />
          </div>
        </div>
      ),
      sortValue: (o) => o.order_ref,
    },
    {
      key: 'customer_name',
      header: 'Customer & Contact',
      accessor: (o) => (
        <div>
          <div className="font-semibold text-kumo-strong">{o.customer_name}</div>
          <div className="text-xs text-kumo-subtle">{o.phone}</div>
        </div>
      ),
      sortValue: (o) => o.customer_name,
    },
    {
      key: 'items_summary',
      header: 'Meal Items to Pack',
      accessor: (o) => <span className="text-xs text-kumo-default font-normal font-sans">{o.items_summary}</span>,
    },
    {
      key: 'destination',
      header: 'Delivery Zone / Type',
      accessor: (o) => {
        const isPickup = isStorePickupOrder(o)
        const isPromoFree = !isPickup && isFreeDeliveryPromoOrder(o)
        return (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className={cn(
                "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider",
                isPickup 
                  ? "bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-400 dark:border-indigo-800"
                  : "bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800"
              )}>
                {isPickup ? (
                  <>
                    <ShoppingBag className="w-2.5 h-2.5" />
                    Store Pickup
                  </>
                ) : (
                  <>
                    <Send className="w-2.5 h-2.5" />
                    Door Delivery
                  </>
                )}
              </span>
              {isPromoFree && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                  Free Delivery Promo
                </span>
              )}
              <span className="text-[10px] text-zinc-500 uppercase font-medium">{o.delivery_mode} mode</span>
            </div>
            <span className="text-xs text-kumo-strong block truncate max-w-xs">{o.address}</span>
          </div>
        )
      },
    },
    {
      key: 'total_amount',
      header: 'Order Value',
      accessor: (o) => <span className="font-medium text-kumo-strong font-sans">{formatNaira(o.total_amount)}</span>,
      sortValue: (o) => o.total_amount,
    },
    {
      key: 'actions',
      header: 'Action',
      defaultWidth: 180,
      accessor: (o) => {
        const isPickup = isStorePickupOrder(o)
        return (
          <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
            {hasPermission('perm_packout') ? (
              <Tooltip content={isPickup ? "Pack and transfer directly to Pickup Counter" : "Pack and transfer directly to Dispatch Board"}>
                <TableActionButton
                  variant="primary"
                  onClick={() => handlePackOrderFromTable(o)}
                  leftIcon={isPickup ? <ShoppingBag className="w-3.5 h-3.5" strokeWidth={2} /> : <Send className="w-3.5 h-3.5" strokeWidth={2} />}
                >
                  {isPickup ? 'Pack to Pickup' : 'Pack & Dispatch'}
                </TableActionButton>
              </Tooltip>
            ) : (
              <TableActionButton
                variant="outline"
                onClick={() => handleOpenDetails(o)}
                leftIcon={<Eye className="w-3.5 h-3.5" />}
              >
                Details
              </TableActionButton>
            )}
          </div>
        )
      },
    },
  ]

  // Column defs for Daily Materials Used
  const dailyColumns: ColumnDef<PackagingMaterialDaily>[] = [
    {
      key: 'sku',
      header: 'SKU Ref',
      accessor: (m) => <span className="font-medium text-xs text-kumo-strong font-sans">{m.sku}</span>,
      sortValue: (m) => m.sku,
    },
    {
      key: 'product_name',
      header: 'Packaging Consumable',
      accessor: (m) => <span className="font-medium text-kumo-strong font-sans">{m.product_name}</span>,
      sortValue: (m) => m.product_name,
    },
    {
      key: 'total_consumed',
      header: 'Units Deducted (Today)',
      accessor: (m) => <span className="font-semibold text-red-600 dark:text-red-400 font-sans">-{m.total_consumed} {m.unit}</span>,
      sortValue: (m) => m.total_consumed,
    },
    {
      key: 'total_orders',
      header: 'Orders Sealed',
      accessor: (m) => <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-kumo-surface text-kumo-default border border-kumo-line font-sans">{m.total_orders} orders</span>,
      sortValue: (m) => m.total_orders,
    },
    {
      key: 'current_stock',
      header: 'Available Stock (Bench / Central)',
      accessor: (m) => {
        const prod = packagingProducts.find(p => p.name.toLowerCase() === m.product_name.toLowerCase())
        return (
          <span className="font-mono text-xs text-kumo-default font-medium">
            {prod ? `${prod.bench_stock_qty ?? 0} bench • ${prod.central_stock_qty ?? 0} central` : '—'}
          </span>
        )
      },
    },
  ]

  // Column defs for Packaging History
  const historyColumns: ColumnDef<PackagingQueueOrder>[] = [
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
      accessor: (o) => <span className="font-medium text-kumo-strong">{o.customer_name}</span>,
      sortValue: (o) => o.customer_name,
    },
    {
      key: 'packaged_at',
      header: 'Packaged Timestamp',
      accessor: (o) => <span className="text-xs text-kumo-subtle">{formatDate(o.packaged_at || o.created_at)}</span>,
      sortValue: (o) => o.packaged_at || o.created_at,
    },
    {
      key: 'packaged_by_name',
      header: 'Staff Pack Lead',
      accessor: (o) => <span className="text-xs font-medium text-kumo-default">{o.packaged_by_name || 'Kitchen Staff'}</span>,
    },
    {
      key: 'status',
      header: 'Logistics Routing',
      accessor: (o) => {
        const isPickup = isStorePickupOrder(o)
        return isPickup ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-400 dark:border-indigo-800">
            <ShoppingBag className="w-3 h-3" />
            Store Pickup Counter
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800">
            <Send className="w-3 h-3" />
            Dispatch Board
          </span>
        )
      },
    },
    {
      key: 'actions',
      header: 'Action',
      defaultWidth: 180,
      accessor: (o) => (
        <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
          <Tooltip content="View packed meal items and consumable packaging manifest">
            <TableActionButton
              variant="secondary"
              onClick={() => handleOpenDetails(o)}
              leftIcon={<Eye className="w-3.5 h-3.5" />}
            >
              View Pack Manifest
            </TableActionButton>
          </Tooltip>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6 font-sans">
      <PageHeader
        title="Packaging Execution & Kitchen Pack-Out"
        subtitle="The operational bridge between kitchen cooking and logistics. Requisition shift packaging materials in bulk from Central Store, pack active orders, and reconcile returns & wastage at end-of-day."
        actions={
          hasPermission('perm_packout') ? (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleOpenReturnModal}
                leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                className="h-10 px-3.5 text-xs font-medium"
              >
                EOD Return &amp; Wastage
              </Button>
              <button
                type="button"
                onClick={() => setIsRequisitionModalOpen(true)}
                className="h-10 px-4 text-xs font-semibold bg-[#c0201f] text-white hover:bg-[#a81b1a] border-0 shadow-2xs cursor-pointer flex items-center gap-2 rounded-xl transition-all"
              >
                <ArrowRightLeft className="w-4 h-4 text-white" />
                <span>Requisition from Central</span>
              </button>
            </div>
          ) : undefined
        }
      />

      {/* KPI Stat Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <MetricCard
          title="Orders to Pack"
          value={readyOrders.length}
          description={`Paid orders awaiting pack-out${isDateFiltered ? ` • ${periodLabel}` : ''}`}
          icon={<Package className="w-4 h-4 text-primary" />}
          isActive={activeTab === 'ready'}
          onClick={() => setActiveTab('ready')}
        />
        <MetricCard
          title="Materials Used Today"
          value={`${totalDailyMaterials} units`}
          description="Bowls, polybags, foil deducted"
          icon={<ShoppingBag className="w-4 h-4 text-emerald-500" />}
          isActive={activeTab === 'daily'}
          onClick={() => setActiveTab('daily')}
        />
        <MetricCard
          title="Packed Orders"
          value={historyTotalCount}
          description={`Handed over to dispatch queue${isDateFiltered ? ` • ${periodLabel}` : ''}`}
          icon={<CheckCircle2 className="w-4 h-4 text-blue-500" />}
          isActive={activeTab === 'history'}
          onClick={() => {
            setActiveTab('history')
            setHistoryPage(1)
          }}
        />
      </div>

      {/* Filter Tabs & Calm SLA Filter */}
      <div className="py-1 flex flex-wrap items-center justify-between gap-2 max-w-full overflow-x-auto [scrollbar-width:none]">
        <KumoTabs
          activeTab={activeTab}
          onChange={(val) => {
            setActiveTab(val as any)
            if (val === 'history') {
              setHistoryPage(1)
              if (!hasLoadedHistoryRef.current) {
                setIsHistoryLoading(true)
              }
            }
          }}
          tabs={[
            { id: 'ready', label: 'Orders to Pack', badge: readyOrders.length },
            { id: 'daily', label: 'Materials Used' },
            { id: 'history', label: 'Packed Orders', badge: historyTotalCount },
          ]}
        />
        {activeTab === 'ready' && overdueReadyOrders.length > 0 && (
          <Tooltip content="Filter to orders waiting 30 minutes or more">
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
                  ({overdueReadyOrders.length})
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
          if (res.samePageHint === 'clear_date_filter') {
            setDateRange({ start: null, end: null, presetKey: 'all' })
          } else {
            const q = activeSearchQuery
            if (activeTab === 'ready') {
              setHistorySearch(q)
              setActiveTab('history')
              setHistoryPage(1)
            } else {
              setReadySearch(q)
              setActiveTab('ready')
            }
          }
        }}
      />

      {/* Active Tab Table */}
      <div className="space-y-3">
        {activeTab === 'ready' && readyOrders.length > 0 && prepDemand.items.length > 0 && (
          <div className="rounded-lg border border-kumo-line bg-kumo-base shadow-2xs overflow-hidden">
            <div className="px-3.5 py-2 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setIsPrepTallyExpanded(prev => !prev)}
                className="flex-1 min-w-0 flex items-center gap-2 text-left text-xs cursor-pointer group"
              >
                <span className="font-semibold text-kumo-subtle uppercase tracking-wider text-[10.5px] shrink-0">
                  Prep tally
                </span>
                <span className="text-kumo-subtle shrink-0">·</span>
                <span className="truncate text-kumo-default font-medium">
                  {prepDemand.items.slice(0, 3).map(i => `${i.totalQty}× ${i.name}`).join(' · ')}
                  {prepDemand.items.length > 3 ? ` · +${prepDemand.items.length - 3} more` : ''}
                </span>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="hidden sm:inline text-[11px] text-kumo-subtle font-sans tabular-nums mr-1">
                  {prepDemand.totalUnits} units ({doorDeliveryReadyCount} delivery, {pickupReadyCount} pickup)
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyPrepDemand()}
                  className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-medium text-kumo-subtle hover:text-kumo-strong hover:bg-kumo-tint transition-colors cursor-pointer"
                >
                  {copiedPrepList ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-emerald-700 dark:text-emerald-400">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setIsPrepTallyExpanded(prev => !prev)}
                  aria-label={isPrepTallyExpanded ? 'Collapse prep tally' : 'Expand prep tally'}
                  className="inline-flex items-center justify-center size-7 rounded-md text-kumo-subtle hover:text-kumo-strong hover:bg-kumo-tint transition-colors cursor-pointer"
                >
                  {isPrepTallyExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {isPrepTallyExpanded && (
              <div className="px-3.5 py-2.5 border-t border-kumo-line/60 bg-kumo-canvas/40 flex flex-wrap gap-1.5">
                {prepDemand.items.map(item => (
                  <span
                    key={item.name}
                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-kumo-line bg-kumo-base text-xs text-kumo-default"
                  >
                    <span className="font-mono font-semibold text-kumo-strong tabular-nums">{item.totalQty}×</span>
                    <span>{item.name}</span>
                    <span className="text-[10.5px] text-kumo-subtle">({item.orderCount})</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'ready' && (
          <DataTable
            tableId="packaging_ready_orders"
            data={displayedReadyOrders}
            keyExtractor={(o) => getCanonicalOrderRef(o)}
            columns={readyColumns}
            isLoading={(!hasHydratedOrders && readyOrders.length === 0) || isSearchingReady}
            searchable={true}
            searchQuery={readySearch}
            searchPlaceholder="Search order ref or customer..."
            onSearchChange={setReadySearch}
            dateRange={dateRange}
            externalDateFilter={true}
            onDateRangeChange={(range) => {
              setDateRange(range)
              setHistoryPage(1)
            }}
            dateField={(o) => o.scheduled_delivery_date || o.created_at}
            title="Order Ready for Pack"
            exportFilename="smokey-orders-ready-to-pack"
            onRowClick={(o) => handleOpenDetails(o)}
            emptyMessage={
              isDateFiltered
                ? `No orders to pack found for ${periodLabel}.`
                : 'Fresh orders awaiting packing will appear here in real time as payments are verified.'
            }
          />
        )}

        {activeTab === 'daily' && (
          <DataTable
            tableId="packaging_daily_materials"
            data={packagingMaterialsDaily}
            columns={dailyColumns}
            searchable={false}
            title="Material Item"
            exportFilename="smokey-daily-packaging-consumed"
          />
        )}

        {activeTab === 'history' && (
          <div>
            <DataTable
              tableId="packaging_history_orders"
              data={historyOrders}
              keyExtractor={(o) => getCanonicalOrderRef(o)}
              columns={historyColumns}
              searchable={true}
              searchQuery={historySearch}
              searchPlaceholder="Search packaged audit..."
              title="Packaged Order"
              exportFilename="smokey-packaging-history"
              onRowClick={(o) => handleOpenDetails(o)}
              dateRange={dateRange}
              externalDateFilter={true}
              onDateRangeChange={(range) => {
                setDateRange(range)
                setHistoryPage(1)
              }}
              onSearchChange={(q) => {
                setHistorySearch(q)
                setHistoryPage(1)
              }}
              serverTotalCount={historyTotalCount}
              currentPage={historyPage}
              onPageChange={setHistoryPage}
              isLoading={isHistoryLoading || !hasLoadedHistory}
              itemsPerPageOptions={[10, 25, 50, 100]}
              emptyMessage={
                isDateFiltered
                  ? `No packaged orders found for ${periodLabel}.`
                  : 'Packaged orders handed over to dispatch will appear here.'
              }
            />
          </div>
        )}
      </div>

      {/* 2. REQUISITION MODAL: Single vs Multiple materials via KumoTabs */}
      <Dialog
        isOpen={isRequisitionModalOpen}
        onClose={() => setIsRequisitionModalOpen(false)}
        title="Requisition Packaging from Central Store"
        description="Request packaging supplies from Central Store warehouse directly to the Packaging Bench."
        maxWidth="lg"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="secondary" size="md" type="button" onClick={() => setIsRequisitionModalOpen(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              size="md"
              type="button"
              onClick={() => {
                const itemsToIssue = requisitionMode === 'single'
                  ? [{ productId: requisitionProductId, quantity: requisitionQty }]
                  : multipleRequisitionItems.filter(it => it.quantity > 0)
                
                if (itemsToIssue.length === 0) return
                const ok = issuePackagingFromCentral(
                  itemsToIssue,
                  'Packaging Execution Bench',
                  requisitionNotes
                )
                if (ok) setIsRequisitionModalOpen(false)
              }}
            >
              Confirm Requisition
            </Button>
          </div>
        }
      >
        <div className="space-y-4 font-sans text-xs">
          {/* Mode Switcher: Single vs Multiple */}
          <div className="pb-1">
            <KumoTabs
              size="sm"
              activeTab={requisitionMode}
              onChange={(val) => setRequisitionMode(val as 'single' | 'multiple')}
              tabs={[
                { id: 'single', label: 'Single Material' },
                { id: 'multiple', label: `Multiple Materials (${multipleRequisitionItems.length})` },
              ]}
            />
          </div>

          {requisitionMode === 'single' ? (
            <div className="space-y-3">
              <Select
                label="Packaging Material Needed"
                value={requisitionProductId}
                onChange={(e) => {
                  const pid = Number(e.target.value)
                  setRequisitionProductId(pid)
                  const p = packagingProducts.find(x => x.id === pid)
                  if (p) setRequisitionQty(Math.min(30, p.central_stock_qty ?? p.stock_qty))
                }}
                options={packagingProducts.map(p => ({
                  value: p.id,
                  label: `${p.name} [${p.sku}] — Central Store: ${p.central_stock_qty ?? p.stock_qty} ${p.unit} (Bench: ${p.bench_stock_qty ?? 0})`
                }))}
              />

              <Input
                label="Quantity Needed"
                type="number"
                min="1"
                value={requisitionQty}
                onChange={(e) => setRequisitionQty(Number(e.target.value))}
              />

              <div className="p-3 bg-kumo-surface border border-kumo-line rounded-lg text-xs space-y-1 font-sans">
                <div className="flex justify-between">
                  <span className="text-kumo-subtle">Central Store Stock Available:</span>
                  <span className="font-mono font-semibold text-kumo-strong">
                    {packagingProducts.find(p => p.id === requisitionProductId)?.central_stock_qty ?? 0} units
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-kumo-subtle">Bench Stock After Requisition:</span>
                  <span className="font-mono font-semibold text-emerald-700">
                    {(packagingProducts.find(p => p.id === requisitionProductId)?.bench_stock_qty ?? 0) + requisitionQty} units
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-kumo-strong uppercase tracking-wider">
                  Requested Materials List
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() => {
                    setMultipleRequisitionItems(prev => [
                      ...prev,
                      { productId: packagingProducts[0]?.id || 93, quantity: 20 }
                    ])
                  }}
                >
                  Add Material
                </Button>
              </div>

              <div className="space-y-2">
                {multipleRequisitionItems.map((item, idx) => {
                  return (
                    <div key={idx} className="flex items-center gap-2 p-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                      <div className="flex-1 min-w-0">
                        <Select
                          value={item.productId}
                          onChange={(e) => {
                            const newId = Number(e.target.value)
                            setMultipleRequisitionItems(prev => prev.map((it, i) => i === idx ? { ...it, productId: newId } : it))
                          }}
                          options={packagingProducts.map(p => ({
                            value: p.id,
                            label: `${p.name} (Central: ${p.central_stock_qty ?? p.stock_qty} | Bench: ${p.bench_stock_qty ?? 0})`
                          }))}
                          buttonClassName="h-9 text-xs font-normal rounded-lg"
                        />
                      </div>
                      <div className="w-24 shrink-0">
                        <Input
                          type="number"
                          min="1"
                          value={item.quantity}
                          onChange={(e) => {
                            const val = Number(e.target.value)
                            setMultipleRequisitionItems(prev => prev.map((it, i) => i === idx ? { ...it, quantity: val } : it))
                          }}
                        />
                      </div>
                      <div className="w-8 flex justify-center shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setMultipleRequisitionItems(prev => prev.filter((_, i) => i !== idx))
                          }}
                          className="p-1.5 text-zinc-400 hover:text-red-500 rounded-lg transition-colors cursor-pointer"
                          title="Remove material"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          <Input
            label="Requester"
            value="Packaging Shift Crew"
            readOnly
          />

          <Input
            label="Reason / Shift Requisition Note"
            value={requisitionNotes}
            onChange={(e) => setRequisitionNotes(e.target.value)}
          />
        </div>
      </Dialog>

      {/* 3. END OF DAY RETURN & WASTAGE MODAL */}
      <Dialog
        isOpen={isReturnModalOpen}
        onClose={() => setIsReturnModalOpen(false)}
        title="End of Day Packaging Return & Wastage"
        description="Return unused packaging materials from the packing bench back to Central Store and account for any damaged or wasted units."
        maxWidth="lg"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="secondary" size="md" type="button" onClick={() => setIsReturnModalOpen(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              size="md"
              type="button"
              onClick={() => {
                const itemsToProcess = returnItems.filter(it => (it.returnQty > 0 || it.damagedQty > 0))
                returnPackagingToCentral(itemsToProcess, returnNotes, returnVerifiedBy || currentAccount?.name || 'Shift Supervisor')
                setIsReturnModalOpen(false)
              }}
            >
              Confirm Return &amp; Reconciliation
            </Button>
          </div>
        }
      >
        <div className="space-y-4 font-sans text-xs">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 shadow-2xs">
            <div className="p-3 bg-zinc-50 dark:bg-zinc-800/40 grid grid-cols-12 gap-2 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
              <span className="col-span-5">Material (Bench Stock)</span>
              <span className="col-span-3">Return to Central</span>
              <span className="col-span-4">Damaged / Wasted</span>
            </div>

            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-72 overflow-y-auto">
              {returnItems.map((item, idx) => {
                const prod = packagingProducts.find(p => p.id === item.productId)
                const benchQty = prod?.bench_stock_qty ?? 0
                return (
                  <div key={item.productId} className="p-3 grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-5 min-w-0">
                      <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate text-xs">{prod?.name || 'Material'}</div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5 mt-0.5">
                        <span className="font-mono">{prod?.sku}</span>
                        <span>•</span>
                        <span className="font-semibold text-zinc-700 dark:text-zinc-300">Bench: {benchQty} {prod?.unit || 'units'}</span>
                      </div>
                    </div>
                    <div className="col-span-3">
                      <Input
                        type="number"
                        min="0"
                        max={benchQty}
                        value={item.returnQty}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value))
                          setReturnItems(prev => prev.map((it, i) => i === idx ? { ...it, returnQty: val } : it))
                        }}
                        placeholder="0"
                      />
                    </div>
                    <div className="col-span-4">
                      <Input
                        type="number"
                        min="0"
                        value={item.damagedQty}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value))
                          setReturnItems(prev => prev.map((it, i) => i === idx ? { ...it, damagedQty: val } : it))
                        }}
                        placeholder="0"
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Reconciliation Supervisor / Verified By"
              value={returnVerifiedBy}
              onChange={(e) => setReturnVerifiedBy(e.target.value)}
              placeholder="Shift Supervisor"
            />
            <Input
              label="Return &amp; Reconciliation Notes"
              value={returnNotes}
              onChange={(e) => setReturnNotes(e.target.value)}
              placeholder="e.g. End of evening shift surplus return"
            />
          </div>
        </div>
      </Dialog>

      {/* Modal 2: Assign Manual / Web Order for Packing */}
      <Dialog
        isOpen={isManualOrderModalOpen}
        onClose={() => setIsManualOrderModalOpen(false)}
        title="Assign Order for Kitchen Packaging"
        description="Queue a phone, WhatsApp, or website order for packaging material allocation and pack-out."
        maxWidth="lg"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="secondary" size="md" type="button" onClick={() => setIsManualOrderModalOpen(false)}>
              Close
            </Button>
            <Button variant="primary" size="md" type="submit" form="assign-manual-order-form">
              Queue for Packing
            </Button>
          </div>
        }
      >
        <form id="assign-manual-order-form" onSubmit={handleConfirmManualOrder} className="space-y-4 font-sans">
          <Input
            label="Customer Full Name"
            placeholder="e.g. Chief Adeyemi Ogunlesi"
            value={manualOrderForm.customer_name}
            onChange={(e) => setManualOrderForm(prev => ({ ...prev, customer_name: e.target.value }))}
            required
            autoFocus
          />

          <Input
            label="Phone Number"
            placeholder="0803..."
            value={manualOrderForm.phone}
            onChange={(e) => setManualOrderForm(prev => ({ ...prev, phone: e.target.value }))}
            required
          />

          <Select
            label="Payment Status"
            value={manualOrderForm.payment_status}
            onChange={(e) => setManualOrderForm(prev => ({ ...prev, payment_status: e.target.value as any }))}
            options={[
              { value: 'paid', label: 'PAID (Verified Online / Transfer)' },
              { value: 'pending', label: 'PENDING (Pay on Delivery)' },
            ]}
          />

          <Input
            label="Delivery Address / Mode"
            placeholder="e.g. 14 Admiralty Way, Lekki Phase 1 (or 'Store Pickup Counter')"
            value={manualOrderForm.address}
            onChange={(e) => setManualOrderForm(prev => ({ ...prev, address: e.target.value }))}
            required
            helperText="Include 'Pickup' in the address to automatically route to Store Pickup Counter upon completion."
          />

          <Input
            label="Food Items Ordered (Summary)"
            placeholder="e.g. 1x Full Smokey Guineafowl, 2x Jollof Rice Bowls"
            value={manualOrderForm.items_summary}
            onChange={(e) => setManualOrderForm(prev => ({ ...prev, items_summary: e.target.value }))}
            required
          />

          <Input
            label="Order Total Amount (₦)"
            type="number"
            min="500"
            value={manualOrderForm.total_amount}
            onChange={(e) => setManualOrderForm(prev => ({ ...prev, total_amount: Number(e.target.value) }))}
            required
          />

          <Input
            label="Delivery Fee (₦)"
            type="number"
            min="0"
            value={manualOrderForm.delivery_fee}
            onChange={(e) => setManualOrderForm(prev => ({ ...prev, delivery_fee: Number(e.target.value) }))}
            required
          />
        </form>
      </Dialog>

      {/* Packaging Order Details Modal — Desaturated Grey Layout with Clean Aligned Rows */}
      {selectedDetailsOrder && (
        <Dialog
          isOpen={isDetailsModalOpen}
          onClose={() => setIsDetailsModalOpen(false)}
          title={`Order Pack Details: ${selectedDetailsOrder.order_ref}`}
          description="Customer delivery destination, ordered food items, and consumable material packaging."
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
              <div className="flex items-center gap-2">
                {(selectedDetailsOrder.order_status === 'ready_for_fulfillment' || selectedDetailsOrder.order_status === 'in_packaging') && (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => {
                      const o = selectedDetailsOrder
                      setIsDetailsModalOpen(false)
                      startPackagingOrder(o.id, [], true)
                    }}
                    leftIcon={isStorePickupOrder(selectedDetailsOrder) ? <ShoppingBag className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
                  >
                    {isStorePickupOrder(selectedDetailsOrder) ? 'Pack to Pickup' : 'Pack & Dispatch'}
                  </Button>
                )}
                {selectedDetailsOrder.order_status === 'packaged' && (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => setIsDetailsModalOpen(false)}
                  >
                    Done
                  </Button>
                )}
              </div>
            </div>
          }
        >
          <div className="space-y-4 font-sans text-xs">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 shadow-2xs">
              {/* Section 1: Order & Customer Details */}
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                    Order Information & Destination
                  </span>
                </div>

                <div className="space-y-2.5 pt-1">
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Order Reference</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-mono font-semibold">{selectedDetailsOrder.order_ref}</span>
                  </div>
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Customer Name</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-semibold">{selectedDetailsOrder.customer_name}</span>
                  </div>
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Delivery Destination</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-medium">{selectedDetailsOrder.address || 'Lagos Central Delivery'}</span>
                  </div>
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Order Status</span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-zinc-100 text-zinc-800 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700 capitalize">
                      {selectedDetailsOrder.order_status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="flex items-start text-[13px]">
                    <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Items to Box</span>
                    <span className="text-zinc-900 dark:text-zinc-100 font-medium">{selectedDetailsOrder.items_summary}</span>
                  </div>
                </div>
              </div>

              {/* Section 2: Consumables & Packaging Pick */}
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                    Packaging Materials Allocation
                  </span>
                </div>

                <div className="space-y-2 pt-1">
                  {selectedDetailsOrder.packaging_materials_picked && selectedDetailsOrder.packaging_materials_picked.length > 0 ? (
                    <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                      {selectedDetailsOrder.packaging_materials_picked.map((mat, idx) => (
                        <div key={idx} className="py-2 first:pt-0 last:pb-0 flex items-center justify-between text-[13px]">
                          <span className="font-medium text-zinc-900 dark:text-zinc-100">{mat.packaging_name}</span>
                          <span className="font-mono font-semibold text-xs px-2 py-0.5 rounded bg-zinc-100 text-zinc-800 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700">
                            × {mat.quantity}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 italic">
                      Standard branded bags and foil containers will be selected upon picking.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}
export default PackagingExecutionPage
