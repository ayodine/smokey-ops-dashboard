import React, { useState, useMemo, useEffect, useCallback } from 'react'
import { useSmokeyOps, isRenderableEvidenceUrl, isRootSuperAdmin } from '@/context/SmokeyOpsContext'
import { ExternalThirdPartyOrder } from '@/lib/smokeyData'
import { getCanonicalOrderRef } from '@/lib/orderCanonical'
import {
  getTodayLagosDate,
  resolveHistoricalOrderDateYMD,
  validateBackfillDeliveryInput,
} from '@/lib/backfillDelivery'
import {
  filterEligibleBulkExternal3PHandoverOrders,
  resolveBulkExternal3PHandoverPayout,
} from '@/lib/externalThirdPartyBulk'
import { HistoricalBackfillSection } from './components/HistoricalBackfillSection'
import { formatDateRangeLabel } from '@/lib/dateFilterUtils'
import { MetricCard } from '@/components/ui/MetricCard'
import { DataTable, ColumnDef } from '@/components/ui/DataTable'
import { OrderLocationBanner } from '@/components/ui/OrderLocationBanner'
import { StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { TableActionButton } from '@/components/ui/TableActionButton'
import { PageHeader } from '@/components/ui/PageHeader'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { FileUpload } from '@/components/ui/FileUpload'
import { KumoTabs } from '@/components/ui/Tabs'
import { type DateRange, isWithinDateRange } from '@/components/ui/DateRangePicker'
import { formatNaira, formatDate, cleanOrderNotes, cn } from '@/lib/utils'
import { openImageSafe, downloadImage } from '@/lib/imageUtils'
import { OrderAgeBadge, useNowTick } from '@/components/ui/OrderAgeBadge'
import { CopyableText } from '@/components/ui/CopyableText'
import { buildExternal3pReadyMessage, buildWhatsAppUrl } from '@/lib/whatsappTemplates'
import {
  countMatchingOrderSearchRows,
  useOrderSearchRedirect,
  useSyncedOrderSearchParam,
} from '@/hooks/useOrderSearchRedirect'
import {
  UserCheck,
  Clock,
  CheckCircle2,
  Wallet,
  Phone,
  Eye,
  RotateCcw,
  Banknote,
  ExternalLink,
  ZoomIn,
  ZoomOut,
  X,
  AlertTriangle,
  Receipt,
  RefreshCw,
  MessageCircle
} from 'lucide-react'

const getExternalThirdPartyAuditDate = (o: ExternalThirdPartyOrder): string =>
  o.external_rider_paid_at || o.external_rider_collected_at || o.external_rider_transferred_at || o.created_at

export const ExternalThirdPartyPage: React.FC = () => {
  const {
    externalThirdPartyOrders,
    refreshExternalThirdPartyOrders,
    completeExternalThirdPartyHandover,
    backfillExternalThirdPartyHandover,
    revertExternalThirdPartyTransfer,
    showToast,
    hasPermission,
    currentAccount,
  } = useSmokeyOps()
  const isSuperAdmin = isRootSuperAdmin(currentAccount)

  const canManage =
    hasPermission('perm_external_3pl_manage') ||
    hasPermission('perm_queue_assign') ||
    hasPermission('perm_3pl')
  const nowMs = useNowTick(30_000)

  const [activeTab, setActiveTab] = useState<'awaiting' | 'collected' | 'all'>('awaiting')
  const [dateRange, setDateRange] = useState<DateRange>({ start: null, end: null, presetKey: 'all' })
  const [searchQuery, setSearchQuery] = useSyncedOrderSearchParam()
  const [isRefreshing, setIsRefreshing] = useState(false)

  // Handover & Payout Modal State
  const [handoverTarget, setHandoverTarget] = useState<ExternalThirdPartyOrder | null>(null)
  const [riderName, setRiderName] = useState('')
  const [riderPhone, setRiderPhone] = useState('')
  const [riderCompany, setRiderCompany] = useState('')
  const [payoutAmount, setPayoutAmount] = useState<string>('0')
  const [payoutMethod, setPayoutMethod] = useState<'cash' | 'bank_transfer' | 'none'>('cash')
  const [payoutRef, setPayoutRef] = useState('')
  const [payoutProof, setPayoutProof] = useState<string | null>(null)
  const [handoverStaff, setHandoverStaff] = useState('')
  const [handoverNotes, setHandoverNotes] = useState('')
  const [handoverError, setHandoverError] = useState('')
  const [handoverBackfillEnabled, setHandoverBackfillEnabled] = useState(false)
  const [handoverBackfillDate, setHandoverBackfillDate] = useState(() => getTodayLagosDate())
  const [handoverBackfillTime, setHandoverBackfillTime] = useState('18:00')
  const [isSubmittingHandover, setIsSubmittingHandover] = useState(false)

  // Bulk Handover & Payout Modal State (Shared Customer Rider Details)
  const [bulkHandoverTargets, setBulkHandoverTargets] = useState<ExternalThirdPartyOrder[]>([])
  const [bulkRiderName, setBulkRiderName] = useState('')
  const [bulkRiderPhone, setBulkRiderPhone] = useState('')
  const [bulkRiderCompany, setBulkRiderCompany] = useState('')
  const [bulkHandoverStaff, setBulkHandoverStaff] = useState('')
  const [bulkPayoutMethod, setBulkPayoutMethod] = useState<'cash' | 'bank_transfer'>('cash')
  const [bulkPayoutRef, setBulkPayoutRef] = useState('')
  const [bulkPayoutProof, setBulkPayoutProof] = useState<string | null>(null)
  const [bulkHandoverNotes, setBulkHandoverNotes] = useState('')
  const [bulkPayoutOverrides, setBulkPayoutOverrides] = useState<Record<string, string>>({})
  const [bulkBackfillEnabled, setBulkBackfillEnabled] = useState(false)
  const [bulkBackfillDate, setBulkBackfillDate] = useState(() => getTodayLagosDate())
  const [bulkBackfillTime, setBulkBackfillTime] = useState('18:00')
  const [bulkHandoverError, setBulkHandoverError] = useState('')
  const [isSubmittingBulkHandover, setIsSubmittingBulkHandover] = useState(false)
  const [bulkHandoverProgress, setBulkHandoverProgress] = useState<{ done: number; total: number } | null>(null)

  // Details & Lightbox Modal State
  const [detailsTarget, setDetailsTarget] = useState<ExternalThirdPartyOrder | null>(null)
  const [isLightboxOpen, setIsLightboxOpen] = useState(false)
  const [isImageZoomed, setIsImageZoomed] = useState(false)

  // Revert Modal State
  const [revertTarget, setRevertTarget] = useState<ExternalThirdPartyOrder | null>(null)
  const [revertReason, setRevertReason] = useState('')
  const [isSubmittingRevert, setIsSubmittingRevert] = useState(false)

  useEffect(() => {
    refreshExternalThirdPartyOrders()
  }, [refreshExternalThirdPartyOrders])

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true)
    try {
      await refreshExternalThirdPartyOrders()
    } finally {
      setIsRefreshing(false)
    }
  }, [refreshExternalThirdPartyOrders])

  useEffect(() => {
    if (!detailsTarget) {
      setIsLightboxOpen(false)
      setIsImageZoomed(false)
    }
  }, [detailsTarget])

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

  const periodLabel = useMemo(() => formatDateRangeLabel(dateRange), [dateRange])
  const isDateFiltered = periodLabel !== 'All Records'

  const dateFilteredOrders = useMemo(() => {
    if (!dateRange || (dateRange.presetKey === 'all' && !dateRange.start && !dateRange.end)) {
      return externalThirdPartyOrders
    }
    return externalThirdPartyOrders.filter(o =>
      isWithinDateRange(getExternalThirdPartyAuditDate(o), dateRange)
    )
  }, [externalThirdPartyOrders, dateRange])

  const awaitingOrders = useMemo(
    () => dateFilteredOrders.filter(o => o.external_rider_status !== 'collected'),
    [dateFilteredOrders]
  )
  const collectedOrders = useMemo(
    () => dateFilteredOrders.filter(o => o.external_rider_status === 'collected'),
    [dateFilteredOrders]
  )

  const displayedOrders = useMemo(() => {
    if (activeTab === 'awaiting') return awaitingOrders
    if (activeTab === 'collected') return collectedOrders
    return dateFilteredOrders
  }, [activeTab, awaitingOrders, collectedOrders, dateFilteredOrders])

  const visibleMatchCount = useMemo(
    () => countMatchingOrderSearchRows(displayedOrders, searchQuery),
    [displayedOrders, searchQuery]
  )

  const {
    resolution: orderRedirectResolution,
    dismiss: dismissOrderRedirect,
  } = useOrderSearchRedirect({
    currentPage: 'external_third_party',
    searchQuery,
    visibleMatchCount,
    isDateFiltered,
    currentTab: activeTab,
    enabled: !isRefreshing,
  })

  const pendingPayoutTotal = useMemo(
    () => awaitingOrders.reduce((sum, o) => sum + Math.max(0, Number(o.customer_delivery_fee) || 0), 0),
    [awaitingOrders]
  )
  const paidOutTotal = useMemo(
    () => collectedOrders.reduce((sum, o) => sum + Math.max(0, Number(o.external_rider_payout_amount) || 0), 0),
    [collectedOrders]
  )
  const cashPaidTotal = useMemo(
    () => collectedOrders
      .filter(o => o.external_rider_payout_method === 'cash')
      .reduce((sum, o) => sum + Math.max(0, Number(o.external_rider_payout_amount) || 0), 0),
    [collectedOrders]
  )
  const transferPaidTotal = useMemo(
    () => collectedOrders
      .filter(o => o.external_rider_payout_method === 'bank_transfer')
      .reduce((sum, o) => sum + Math.max(0, Number(o.external_rider_payout_amount) || 0), 0),
    [collectedOrders]
  )

  const handleOpenHandover = (order: ExternalThirdPartyOrder) => {
    const defaultFee = Math.max(0, Number(order.customer_delivery_fee) || 0)
    setHandoverTarget(order)
    setRiderName('')
    setRiderPhone('')
    setRiderCompany('')
    setPayoutAmount(String(defaultFee))
    setPayoutMethod(defaultFee > 0 ? 'cash' : 'none')
    setPayoutRef('')
    setPayoutProof(null)
    setHandoverStaff(currentAccount?.name || '')
    setHandoverNotes('')
    setHandoverBackfillEnabled(false)
    setHandoverBackfillDate(
      resolveHistoricalOrderDateYMD({
        external_rider_transferred_at: order.external_rider_transferred_at,
        created_at: order.created_at,
      })
    )
    setHandoverBackfillTime('18:00')
    setHandoverError('')
  }

  const handleConfirmHandover = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!handoverTarget) return

    const cleanName = riderName.trim()
    const cleanPhone = riderPhone.trim()
    const cleanStaff = handoverStaff.trim()
    const numericPayout = Number(payoutAmount)
    const maxAllowed = Math.max(0, Number(handoverTarget.customer_delivery_fee) || 0)

    if (!cleanName) {
      setHandoverError("Enter the customer's rider full name.")
      return
    }
    if (!cleanPhone) {
      setHandoverError("Enter the customer's rider phone number.")
      return
    }
    if (!cleanStaff) {
      setHandoverError('Enter the Smokey Hut handover staff name.')
      return
    }
    if (!Number.isFinite(numericPayout) || numericPayout < 0) {
      setHandoverError('Payout amount must be 0 or greater.')
      return
    }
    if (numericPayout > maxAllowed) {
      setHandoverError(`Payout cannot exceed the customer paid delivery fee (${formatNaira(maxAllowed)}).`)
      return
    }
    if (numericPayout > 0 && payoutMethod !== 'cash' && payoutMethod !== 'bank_transfer') {
      setHandoverError('Select Cash or Bank Transfer as the payout method.')
      return
    }

    if (isSuperAdmin && handoverBackfillEnabled) {
      const validation = validateBackfillDeliveryInput({
        deliveryDate: handoverBackfillDate,
        deliveryTime: handoverBackfillTime,
        dispatchMode: 'external_third_party',
      })
      if (!validation.valid) {
        setHandoverError(validation.error)
        return
      }

      setHandoverError('')
      setIsSubmittingHandover(true)
      const ok = await backfillExternalThirdPartyHandover(getCanonicalOrderRef(handoverTarget), {
        backfillDate: validation.deliveryDate,
        backfillTime: validation.deliveryTime,
        riderName: cleanName,
        riderPhone: cleanPhone,
        handoverStaff: cleanStaff,
        payoutAmount: numericPayout,
        payoutMethod: numericPayout === 0 ? 'none' : payoutMethod,
        riderCompany: riderCompany.trim() || undefined,
        payoutRef: payoutRef.trim() || undefined,
        payoutProofPath: payoutProof,
        notes: handoverNotes.trim() || undefined,
      })
      setIsSubmittingHandover(false)

      if (ok) {
        setHandoverTarget(null)
      }
      return
    }

    setHandoverError('')
    setIsSubmittingHandover(true)
    const ok = await completeExternalThirdPartyHandover(getCanonicalOrderRef(handoverTarget), {
      riderName: cleanName,
      riderPhone: cleanPhone,
      handoverStaff: cleanStaff,
      payoutAmount: numericPayout,
      payoutMethod: numericPayout === 0 ? 'none' : payoutMethod,
      riderCompany: riderCompany.trim() || undefined,
      payoutRef: payoutRef.trim() || undefined,
      payoutProofPath: payoutProof,
      notes: handoverNotes.trim() || undefined,
    })
    setIsSubmittingHandover(false)

    if (ok) {
      setHandoverTarget(null)
    }
  }

  const bulkHasAnyPaidOrder = useMemo(
    () => bulkHandoverTargets.some(o => Math.max(0, Number(o.customer_delivery_fee) || 0) > 0),
    [bulkHandoverTargets]
  )

  const bulkTotalPayout = useMemo(() => {
    return bulkHandoverTargets.reduce((sum, o) => {
      const ref = getCanonicalOrderRef(o)
      const maxAllowed = Math.max(0, Number(o.customer_delivery_fee) || 0)
      if (maxAllowed === 0) return sum
      const raw = bulkPayoutOverrides[ref]
      const val = raw === undefined ? maxAllowed : Number(raw)
      return sum + (Number.isFinite(val) && val >= 0 ? val : 0)
    }, 0)
  }, [bulkHandoverTargets, bulkPayoutOverrides])

  const handleOpenBulkHandover = (items: ExternalThirdPartyOrder[]) => {
    const eligible = filterEligibleBulkExternal3PHandoverOrders(items || [])
    if (eligible.length === 0) {
      showToast('All selected orders have already been handed over and paid out.', 'info')
      return
    }
    const defaults: Record<string, string> = {}
    for (const o of eligible) {
      defaults[getCanonicalOrderRef(o)] = String(Math.max(0, Number(o.customer_delivery_fee) || 0))
    }
    const first = eligible[0]
    setBulkPayoutOverrides(defaults)
    setBulkRiderName('')
    setBulkRiderPhone('')
    setBulkRiderCompany('')
    setBulkHandoverStaff(currentAccount?.name || '')
    setBulkPayoutMethod('cash')
    setBulkPayoutRef('')
    setBulkPayoutProof(null)
    setBulkHandoverNotes('')
    setBulkBackfillEnabled(false)
    setBulkBackfillDate(
      resolveHistoricalOrderDateYMD({
        external_rider_transferred_at: first.external_rider_transferred_at,
        created_at: first.created_at,
      })
    )
    setBulkBackfillTime('18:00')
    setBulkHandoverError('')
    setBulkHandoverProgress(null)
    setIsSubmittingBulkHandover(false)
    setBulkHandoverTargets(eligible)
  }

  const handleConfirmBulkHandover = async (e: React.FormEvent) => {
    e.preventDefault()
    if (bulkHandoverTargets.length === 0) return

    const cleanName = bulkRiderName.trim()
    const cleanPhone = bulkRiderPhone.trim()
    const cleanStaff = bulkHandoverStaff.trim()

    if (!cleanName) {
      setBulkHandoverError("Enter the customer's rider full name (applies to all selected orders).")
      return
    }
    if (!cleanPhone) {
      setBulkHandoverError("Enter the customer's rider phone number.")
      return
    }
    if (!cleanStaff) {
      setBulkHandoverError('Enter the Smokey Hut handover staff name.')
      return
    }

    const resolvedItems: Array<{
      order: ExternalThirdPartyOrder
      ref: string
      payoutAmount: number
      payoutMethod: 'cash' | 'bank_transfer' | 'none'
    }> = []

    for (const order of bulkHandoverTargets) {
      const ref = getCanonicalOrderRef(order)
      const rawVal = bulkPayoutOverrides[ref]
      const numericOverride = rawVal === undefined || rawVal === '' ? 0 : Number(rawVal)
      const check = resolveBulkExternal3PHandoverPayout(
        order.customer_delivery_fee,
        numericOverride,
        bulkPayoutMethod
      )
      if (!check.valid) {
        setBulkHandoverError(`${ref}: ${check.error}`)
        return
      }
      resolvedItems.push({
        order,
        ref,
        payoutAmount: check.payoutAmount,
        payoutMethod: check.payoutMethod,
      })
    }

    const useBackfill = isSuperAdmin && bulkBackfillEnabled
    let validatedDate = bulkBackfillDate
    let validatedTime = bulkBackfillTime

    if (useBackfill) {
      const validation = validateBackfillDeliveryInput({
        deliveryDate: bulkBackfillDate,
        deliveryTime: bulkBackfillTime,
        dispatchMode: 'external_third_party',
      })
      if (!validation.valid) {
        setBulkHandoverError(validation.error)
        return
      }
      validatedDate = validation.deliveryDate
      validatedTime = validation.deliveryTime
    }

    setBulkHandoverError('')
    setIsSubmittingBulkHandover(true)
    setBulkHandoverProgress({ done: 0, total: resolvedItems.length })

    let successCount = 0
    let disbursedTotal = 0
    const failedRefs: string[] = []

    for (let i = 0; i < resolvedItems.length; i += 1) {
      const item = resolvedItems[i]
      const ok = useBackfill
        ? await backfillExternalThirdPartyHandover(
            item.ref,
            {
              backfillDate: validatedDate,
              backfillTime: validatedTime,
              riderName: cleanName,
              riderPhone: cleanPhone,
              handoverStaff: cleanStaff,
              payoutAmount: item.payoutAmount,
              payoutMethod: item.payoutMethod,
              riderCompany: bulkRiderCompany.trim() || undefined,
              payoutRef: bulkPayoutRef.trim() || undefined,
              payoutProofPath: bulkPayoutProof,
              notes: bulkHandoverNotes.trim() || undefined,
            },
            { silent: true }
          )
        : await completeExternalThirdPartyHandover(
            item.ref,
            {
              riderName: cleanName,
              riderPhone: cleanPhone,
              handoverStaff: cleanStaff,
              payoutAmount: item.payoutAmount,
              payoutMethod: item.payoutMethod,
              riderCompany: bulkRiderCompany.trim() || undefined,
              payoutRef: bulkPayoutRef.trim() || undefined,
              payoutProofPath: bulkPayoutProof,
              notes: bulkHandoverNotes.trim() || undefined,
            },
            { silent: true }
          )

      if (ok) {
        successCount += 1
        disbursedTotal += item.payoutAmount
      } else {
        failedRefs.push(item.ref)
      }
      setBulkHandoverProgress({ done: i + 1, total: resolvedItems.length })
    }

    setIsSubmittingBulkHandover(false)
    setBulkHandoverProgress(null)
    setBulkHandoverTargets([])
    refreshExternalThirdPartyOrders()

    if (failedRefs.length === 0) {
      showToast(
        useBackfill
          ? `Backfilled handover for ${successCount} order(s) with rider ${cleanName} • Total Payout ${formatNaira(disbursedTotal)} (${validatedDate} ${validatedTime} WAT).`
          : `Handed over ${successCount} order(s) to ${cleanName} • Total Payout ${formatNaira(disbursedTotal)}.`,
        'success',
        'Bulk Handover & Payout Completed'
      )
    } else {
      showToast(
        `Handed over ${successCount} of ${resolvedItems.length} order(s) (${formatNaira(disbursedTotal)}). Failed: ${failedRefs.join(', ')}.`,
        successCount > 0 ? 'info' : 'error',
        'Bulk Handover & Payout'
      )
    }
  }

  const handleConfirmRevert = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!revertTarget) return
    setIsSubmittingRevert(true)
    const ok = await revertExternalThirdPartyTransfer(
      getCanonicalOrderRef(revertTarget),
      revertReason.trim() || undefined
    )
    setIsSubmittingRevert(false)
    if (ok) {
      setRevertTarget(null)
      setRevertReason('')
    }
  }

  const columns: ColumnDef<ExternalThirdPartyOrder>[] = [
    {
      key: 'order_ref',
      header: 'Order Ref',
      accessor: (o) => (
        <div className="space-y-1">
          <CopyableText value={o.order_ref} label="Order Ref" className="font-semibold text-xs text-kumo-strong font-sans" />
          {o.external_rider_status !== 'collected' && (
            <div>
              <OrderAgeBadge
                timestamp={o.external_rider_transferred_at || o.created_at}
                queue="external_3p"
                nowMs={nowMs}
              />
            </div>
          )}
          <span className="text-[11px] text-kumo-subtle block font-sans truncate max-w-[160px]" title={o.items_summary}>
            {o.items_summary}
          </span>
        </div>
      ),
      sortValue: (o) => o.order_ref,
    },
    {
      key: 'customer_name',
      header: 'Customer & Zone',
      accessor: (o) => (
        <div className="max-w-[220px]">
          <div className="font-semibold text-xs text-kumo-strong font-sans truncate">{o.customer_name}</div>
          <div className="text-[11px] text-kumo-subtle flex items-center gap-1 font-sans mt-0.5">
            <Phone className="w-3 h-3 shrink-0" />
            <span>{o.phone}</span>
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5" title={o.address}>
            {o.delivery_zone ? `${o.delivery_zone} • ` : ''}{o.address}
          </div>
        </div>
      ),
      sortValue: (o) => o.customer_name,
    },
    {
      key: 'rider',
      header: "Customer's Rider",
      accessor: (o) => {
        if (o.external_rider_status === 'collected') {
          return (
            <div className="space-y-0.5">
              <div className="font-semibold text-xs text-kumo-strong font-sans">
                {o.external_rider_name || 'Collected Rider'}
              </div>
              {o.external_rider_phone && (
                <div className="text-[11px] text-kumo-subtle font-mono">{o.external_rider_phone}</div>
              )}
              {o.external_rider_handover_staff && (
                <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">
                  By {o.external_rider_handover_staff}
                </div>
              )}
            </div>
          )
        }
        return (
          <div className="space-y-0.5">
            <span className="text-xs font-medium text-amber-700 dark:text-amber-400">Awaiting Customer Rider</span>
            {o.external_rider_transferred_by && (
              <div className="text-[10.5px] text-kumo-subtle">
                Transferred by {o.external_rider_transferred_by}
              </div>
            )}
          </div>
        )
      },
      sortValue: (o) => o.external_rider_name || 'Awaiting',
    },
    {
      key: 'payout',
      header: 'Delivery Fee & Payout',
      accessor: (o) => {
        const isPaid = o.external_rider_status === 'collected'
        const amount = isPaid ? o.external_rider_payout_amount : o.customer_delivery_fee
        const methodLabel =
          o.external_rider_payout_method === 'bank_transfer'
            ? 'Bank Transfer'
            : o.external_rider_payout_method === 'cash'
              ? 'Cash'
              : o.external_rider_payout_method === 'none'
                ? 'None (₦0)'
                : null
        return (
          <div className="space-y-0.5">
            <div className="font-semibold text-xs font-mono text-kumo-strong">{formatNaira(amount)}</div>
            <div className="text-[11px] text-kumo-subtle font-sans">
              Paid by Cust: <span className="font-mono">{formatNaira(o.customer_delivery_fee)}</span>
            </div>
            {isPaid && methodLabel && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
                <Banknote className="w-2.5 h-2.5" />
                {methodLabel}
              </span>
            )}
          </div>
        )
      },
      sortValue: (o) => (o.external_rider_status === 'collected' ? o.external_rider_payout_amount : o.customer_delivery_fee),
    },
    {
      key: 'status',
      header: 'Status',
      accessor: (o) => (
        <StatusBadge
          status={o.external_rider_status === 'collected' ? 'active' : 'pending'}
          label={
            o.external_rider_status === 'collected'
              ? (o.external_rider_payout_amount > 0 ? 'Collected & Paid Out' : 'Collected (₦0 Payout)')
              : 'Awaiting Collection'
          }
        />
      ),
      sortValue: (o) => o.external_rider_status,
    },
    {
      key: 'actions',
      header: 'Action',
      defaultWidth: 260,
      accessor: (o) => {
        const waUrl =
          o.external_rider_status !== 'collected'
            ? buildWhatsAppUrl(
                o.phone,
                buildExternal3pReadyMessage({ customerName: o.customer_name, orderRef: o.order_ref })
              )
            : null
        return (
          <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-1.5 shrink-0">
            {o.external_rider_status !== 'collected' && canManage ? (
              <>
                <TableActionButton
                  variant="primary"
                  icon={<UserCheck />}
                  iconStrokeWidth={2}
                  onClick={() => handleOpenHandover(o)}
                >
                  Hand Over & Pay
                </TableActionButton>
                {waUrl && (
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Send WhatsApp ready-for-rider notice"
                    className="inline-flex items-center justify-center h-[30px] w-[30px] rounded-lg border border-kumo-line bg-kumo-surface hover:bg-kumo-control text-kumo-subtle hover:text-emerald-600 dark:hover:text-emerald-400 shadow-2xs transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                  </a>
                )}
                <TableActionButton
                  variant="outline"
                  icon={<RotateCcw />}
                  iconStrokeWidth={2}
                  onClick={() => {
                    setRevertTarget(o)
                    setRevertReason('')
                  }}
                  title="Return order to Logistics Dispatch Board"
                >
                  Return
                </TableActionButton>
              </>
            ) : (
              <TableActionButton
                variant="secondary"
                icon={<Eye />}
                iconStrokeWidth={2}
                onClick={() => setDetailsTarget(o)}
              >
                Audit Details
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
        title="External Third Party"
        subtitle="Manage orders where customers arrange their own dispatch rider and receive their paid delivery fee at counter handover."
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

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <MetricCard
          title="Awaiting Rider Collection"
          value={awaitingOrders.length}
          description={isDateFiltered ? `Waiting customer rider • ${periodLabel}` : 'Packed orders waiting customer rider'}
          icon={<Clock className="w-4 h-4 text-zinc-500" />}
          isActive={activeTab === 'awaiting'}
          onClick={() => setActiveTab('awaiting')}
        />
        <MetricCard
          title="Collected & Paid Out"
          value={collectedOrders.length}
          description={isDateFiltered ? `Handed over • ${periodLabel}` : 'Handed over to customer riders'}
          icon={<CheckCircle2 className="w-4 h-4 text-zinc-500" />}
          isActive={activeTab === 'collected'}
          onClick={() => setActiveTab('collected')}
        />
        <MetricCard
          title="Pending Rider Payouts"
          value={formatNaira(pendingPayoutTotal)}
          description={isDateFiltered ? `To disburse • ${periodLabel}` : 'Customer delivery fees to disburse'}
          icon={<Wallet className="w-4 h-4 text-zinc-500" />}
        />
        <MetricCard
          title="Total Paid Out"
          value={formatNaira(paidOutTotal)}
          description={`Cash ${formatNaira(cashPaidTotal)} · Transfer ${formatNaira(transferPaidTotal)}${isDateFiltered ? ` • ${periodLabel}` : ''}`}
          icon={<Receipt className="w-4 h-4 text-zinc-500" />}
        />
      </div>

      {/* Tabs */}
      <div className="py-1 max-w-full overflow-x-auto [scrollbar-width:none]">
        <KumoTabs
          activeTab={activeTab}
          onChange={(val: string) => setActiveTab(val as any)}
          tabs={[
            { id: 'awaiting', label: 'Awaiting Collection', badge: awaitingOrders.length },
            { id: 'collected', label: 'Collected & Paid Out', badge: collectedOrders.length },
            { id: 'all', label: 'All Transfers', badge: dateFilteredOrders.length },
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
        tableId="external_third_party_orders"
        data={displayedOrders}
        keyExtractor={(o) => getCanonicalOrderRef(o)}
        columns={columns}
        searchable={true}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search order ref, customer, phone, or rider..."
        title="External Third Party Order"
        exportFilename={`smokey-external-third-party-${activeTab}`}
        dateRange={dateRange}
        onDateRangeChange={setDateRange}
        externalDateFilter={true}
        dateField={getExternalThirdPartyAuditDate}
        enableRowSelection={canManage}
        bulkActions={
          canManage
            ? [
                {
                  label: 'Bulk Hand Over & Pay Out',
                  icon: <CheckCircle2 className="w-3.5 h-3.5" />,
                  variant: 'primary',
                  onClick: handleOpenBulkHandover,
                },
              ]
            : undefined
        }
        isLoading={isRefreshing && externalThirdPartyOrders.length === 0}
        onRowClick={(o) => setDetailsTarget(o)}
        emptyMessage={
          isDateFiltered
            ? `No external third-party transfers found for ${periodLabel}.`
            : activeTab === 'awaiting'
              ? 'No orders currently awaiting customer-arranged riders.'
              : 'External third-party transfers and delivery fee payouts will appear here.'
        }
      />

      {/* Hand Over & Pay Out Modal */}
      {handoverTarget && (
        <Dialog
          isOpen={true}
          onClose={() => !isSubmittingHandover && setHandoverTarget(null)}
          title={`Hand Over & Pay Out: ${handoverTarget.order_ref}`}
          description="Verify the customer's dispatch rider at the counter and disburse the customer's paid delivery fee."
          maxWidth="xl"
          footer={
            <div className="flex items-center justify-between w-full">
              <Button
                variant="secondary"
                size="md"
                type="button"
                onClick={() => setHandoverTarget(null)}
                disabled={isSubmittingHandover}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="md"
                type="submit"
                form="external-3p-handover-form"
                disabled={isSubmittingHandover}
              >
                {isSubmittingHandover ? 'Recording Payout...' : 'Confirm Handover & Pay Out'}
              </Button>
            </div>
          }
        >
          <form id="external-3p-handover-form" onSubmit={handleConfirmHandover} className="space-y-4">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 text-xs">
              <div className="p-3 flex justify-between items-center">
                <span className="text-zinc-500 dark:text-zinc-400">Customer</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {handoverTarget.customer_name} ({handoverTarget.phone})
                </span>
              </div>
              <div className="p-3 flex justify-between items-center">
                <span className="text-zinc-500 dark:text-zinc-400">Delivery Zone</span>
                <span className="font-medium text-zinc-900 dark:text-zinc-100">
                  {handoverTarget.delivery_zone || 'Unspecified'}
                </span>
              </div>
              <div className="p-3 flex justify-between items-center">
                <span className="text-zinc-500 dark:text-zinc-400">Customer Paid Delivery Fee</span>
                <span className="font-bold font-mono text-sm text-emerald-700 dark:text-emerald-400">
                  {Number(handoverTarget.customer_delivery_fee) > 0
                    ? formatNaira(handoverTarget.customer_delivery_fee)
                    : '₦0 (Free Delivery Promo — ₦0 Payout)'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Input
                label="Customer's Rider Name"
                value={riderName}
                onChange={(e) => setRiderName(e.target.value)}
                placeholder="e.g. Musa Ibrahim"
                required
              />
              <Input
                label="Customer's Rider Phone"
                value={riderPhone}
                onChange={(e) => setRiderPhone(e.target.value)}
                placeholder="e.g. 08031234567"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Input
                label="Rider Company / Plate No. (Optional)"
                value={riderCompany}
                onChange={(e) => setRiderCompany(e.target.value)}
                placeholder="e.g. Bolt / Plate KSF-123AA"
              />
              <Input
                label="Handover Staff Name"
                value={handoverStaff}
                onChange={(e) => setHandoverStaff(e.target.value)}
                placeholder="Staff handing over order"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Input
                label="Payout Amount to Rider (₦)"
                type="number"
                min={0}
                max={handoverTarget.customer_delivery_fee}
                value={payoutAmount}
                onChange={(e) => {
                  const val = e.target.value
                  setPayoutAmount(val)
                  const n = Number(val)
                  if (Number.isFinite(n) && n === 0) {
                    setPayoutMethod('none')
                  } else if (payoutMethod === 'none') {
                    setPayoutMethod('cash')
                  }
                }}
                helperText={`Max allowed: ${formatNaira(handoverTarget.customer_delivery_fee)} (exact fee paid by customer)`}
                required
              />
              <Select
                label="Payout Method"
                value={payoutMethod}
                onChange={(e) => setPayoutMethod(e.target.value as any)}
                onValueChange={(val) => setPayoutMethod(val as any)}
                options={
                  Number(payoutAmount) === 0
                    ? [{ value: 'none', label: 'No Payout (₦0)' }]
                    : [
                        { value: 'cash', label: 'Cash at Counter' },
                        { value: 'bank_transfer', label: 'Bank Transfer' },
                      ]
                }
              />
            </div>

            {payoutMethod === 'bank_transfer' && Number(payoutAmount) > 0 && (
              <Input
                label="Transfer Reference / Receipt No. (Optional)"
                value={payoutRef}
                onChange={(e) => setPayoutRef(e.target.value)}
                placeholder="e.g. NIP-20261201-9988"
              />
            )}

            <Input
              label="Handover Notes (Optional)"
              value={handoverNotes}
              onChange={(e) => setHandoverNotes(e.target.value)}
              placeholder="e.g. Customer verified rider via call before collection"
            />

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-kumo-strong block">
                Payout Receipt / Rider Sign-Off Photo (Optional)
              </label>
              <FileUpload
                value={payoutProof || ''}
                onChange={(newUrl) => setPayoutProof(newUrl || null)}
                title="Upload transfer receipt or signed cash voucher"
                description="PNG, JPG, or WEBP up to 5MB"
                browseLabel="Browse image"
                draggingLabel="Drop receipt image"
                fileReadyText="Receipt attached"
                accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                showBorderBeam={false}
                showFileList={true}
              />
            </div>

            {isSuperAdmin && (
              <HistoricalBackfillSection
                enabled={handoverBackfillEnabled}
                onEnabledChange={(checked) => {
                  setHandoverBackfillEnabled(checked)
                  setHandoverError('')
                }}
                date={handoverBackfillDate}
                time={handoverBackfillTime}
                onDateChange={setHandoverBackfillDate}
                onTimeChange={setHandoverBackfillTime}
                variant="external_handover"
              />
            )}

            {handoverError && (
              <div className="flex items-center gap-1.5 text-xs text-[#c0201f] font-medium p-2.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{handoverError}</span>
              </div>
            )}
          </form>
        </Dialog>
      )}

      {/* Details & Audit Modal */}
      {detailsTarget && (
        <Dialog
          isOpen={true}
          onClose={() => setDetailsTarget(null)}
          title={`External Third Party: ${detailsTarget.order_ref}`}
          description="Transfer history, customer rider verification, and delivery fee payout audit trail."
          maxWidth="2xl"
          footer={
            <div className="flex items-center justify-between w-full">
              <Button variant="secondary" size="md" onClick={() => setDetailsTarget(null)}>
                Close
              </Button>
              {detailsTarget.external_rider_status !== 'collected' && canManage && (
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="md"
                    onClick={() => {
                      const target = detailsTarget
                      setDetailsTarget(null)
                      setRevertTarget(target)
                      setRevertReason('')
                    }}
                  >
                    Return to Dispatch Board
                  </Button>
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => {
                      const target = detailsTarget
                      setDetailsTarget(null)
                      handleOpenHandover(target)
                    }}
                  >
                    Hand Over & Pay Out
                  </Button>
                </div>
              )}
            </div>
          }
        >
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 text-[13px]">
            <div className="p-4 space-y-2.5">
              <div className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                Order &amp; Transfer Details
              </div>
              <div className="flex items-start">
                <span className="w-44 shrink-0 text-zinc-500 dark:text-zinc-400">Customer</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {detailsTarget.customer_name} ({detailsTarget.phone})
                </span>
              </div>
              <div className="flex items-start">
                <span className="w-44 shrink-0 text-zinc-500 dark:text-zinc-400">Zone &amp; Address</span>
                <span className="text-zinc-900 dark:text-zinc-100">
                  {detailsTarget.delivery_zone ? `${detailsTarget.delivery_zone} — ` : ''}{detailsTarget.address}
                </span>
              </div>
              <div className="flex items-start">
                <span className="w-44 shrink-0 text-zinc-500 dark:text-zinc-400">Meal Pack</span>
                <span className="text-zinc-900 dark:text-zinc-100">{detailsTarget.items_summary}</span>
              </div>
              <div className="flex items-start">
                <span className="w-44 shrink-0 text-zinc-500 dark:text-zinc-400">Customer Paid Fee</span>
                <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                  {formatNaira(detailsTarget.customer_delivery_fee)}
                </span>
              </div>
              {detailsTarget.external_rider_transferred_by && (
                <div className="flex items-start">
                  <span className="w-44 shrink-0 text-zinc-500 dark:text-zinc-400">Transferred By</span>
                  <span className="text-zinc-900 dark:text-zinc-100">
                    {detailsTarget.external_rider_transferred_by}
                    {detailsTarget.external_rider_transferred_at
                      ? ` · ${formatDate(detailsTarget.external_rider_transferred_at)}`
                      : ''}
                  </span>
                </div>
              )}
              {detailsTarget.external_rider_transfer_reason && (
                <div className="flex items-start">
                  <span className="w-44 shrink-0 text-zinc-500 dark:text-zinc-400">Transfer Reason</span>
                  <span className="text-zinc-900 dark:text-zinc-100">{detailsTarget.external_rider_transfer_reason}</span>
                </div>
              )}
            </div>

            <div className="p-4 space-y-2.5">
              <div className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                Collection &amp; Payout Audit
              </div>
              <div className="flex items-start">
                <span className="w-44 shrink-0 text-zinc-500 dark:text-zinc-400">Status</span>
                <StatusBadge
                  status={detailsTarget.external_rider_status === 'collected' ? 'active' : 'pending'}
                  label={
                    detailsTarget.external_rider_status === 'collected'
                      ? (detailsTarget.external_rider_payout_amount > 0 ? 'Collected & Paid Out' : 'Collected (₦0 Payout)')
                      : 'Awaiting Collection'
                  }
                />
              </div>
              {detailsTarget.external_rider_name && (
                <div className="flex items-start">
                  <span className="w-44 shrink-0 text-zinc-500 dark:text-zinc-400">External Rider</span>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                    {detailsTarget.external_rider_name} ({detailsTarget.external_rider_phone})
                    {detailsTarget.external_rider_company ? ` · ${detailsTarget.external_rider_company}` : ''}
                  </span>
                </div>
              )}
              {detailsTarget.external_rider_handover_staff && (
                <div className="flex items-start">
                  <span className="w-44 shrink-0 text-zinc-500 dark:text-zinc-400">Handover Staff</span>
                  <span className="text-zinc-900 dark:text-zinc-100">
                    {detailsTarget.external_rider_handover_staff}
                    {detailsTarget.external_rider_collected_at
                      ? ` · ${formatDate(detailsTarget.external_rider_collected_at)}`
                      : ''}
                  </span>
                </div>
              )}
              <div className="flex items-start">
                <span className="w-44 shrink-0 text-zinc-500 dark:text-zinc-400">Payout Amount</span>
                <span className="font-mono font-bold text-zinc-900 dark:text-zinc-100">
                  {formatNaira(detailsTarget.external_rider_payout_amount)}
                  {detailsTarget.external_rider_payout_method
                    ? ` (${detailsTarget.external_rider_payout_method === 'bank_transfer' ? 'Bank Transfer' : detailsTarget.external_rider_payout_method === 'cash' ? 'Cash' : 'None'})`
                    : ''}
                </span>
              </div>
              {detailsTarget.external_rider_payout_ref && (
                <div className="flex items-start">
                  <span className="w-44 shrink-0 text-zinc-500 dark:text-zinc-400">Payout Reference</span>
                  <span className="font-mono text-zinc-900 dark:text-zinc-100">{detailsTarget.external_rider_payout_ref}</span>
                </div>
              )}
              {detailsTarget.notes && cleanOrderNotes(detailsTarget.notes) && (
                <div className="flex items-start">
                  <span className="w-44 shrink-0 text-zinc-500 dark:text-zinc-400">Notes</span>
                  <span className="text-zinc-700 dark:text-zinc-300 text-xs whitespace-pre-wrap">
                    {cleanOrderNotes(detailsTarget.notes)}
                  </span>
                </div>
              )}
              {isRenderableEvidenceUrl(detailsTarget.external_rider_payout_proof_path) && (
                <div className="pt-2 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Payout Receipt / Proof</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setIsLightboxOpen(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-zinc-700 bg-white border border-zinc-200 rounded-lg dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View Full Size</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openImageSafe(detailsTarget.external_rider_payout_proof_path!, `Payout-${detailsTarget.order_ref}`)}
                        className="p-1.5 text-zinc-500 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg cursor-pointer"
                        title="Open in new tab"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div
                    onClick={() => setIsLightboxOpen(true)}
                    className="max-w-xs rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-zinc-950 cursor-zoom-in p-1"
                  >
                    <img
                      src={detailsTarget.external_rider_payout_proof_path!}
                      alt={`Payout Proof ${detailsTarget.order_ref}`}
                      className="w-full h-auto max-h-48 object-contain"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </Dialog>
      )}

      {/* Full-Size Receipt Lightbox */}
      {isLightboxOpen && detailsTarget?.external_rider_payout_proof_path && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col">
          <div className="h-14 px-4 sm:px-6 flex items-center justify-between border-b border-white/10 bg-black/40 shrink-0">
            <span className="text-sm font-semibold text-white truncate">
              Payout Receipt · Order {detailsTarget.order_ref}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsImageZoomed(!isImageZoomed)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-200 bg-white/10 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                {isImageZoomed ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{isImageZoomed ? 'Fit Screen' : 'Zoom 100%'}</span>
              </button>
              <button
                type="button"
                onClick={() => downloadImage(detailsTarget.external_rider_payout_proof_path!, `external-payout-${detailsTarget.order_ref}.jpg`)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-200 bg-white/10 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                Download
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsLightboxOpen(false)
                  setIsImageZoomed(false)
                }}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div
            className="flex-1 overflow-auto p-4 flex items-center justify-center"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setIsLightboxOpen(false)
                setIsImageZoomed(false)
              }
            }}
          >
            <img
              src={detailsTarget.external_rider_payout_proof_path}
              alt={`Payout Receipt ${detailsTarget.order_ref}`}
              className={cn(
                'rounded-lg shadow-2xl object-contain',
                isImageZoomed ? 'max-w-none w-auto cursor-zoom-out' : 'max-h-[82vh] max-w-[92vw] cursor-zoom-in'
              )}
              onClick={() => setIsImageZoomed(!isImageZoomed)}
            />
          </div>
        </div>
      )}

      {/* Return to Dispatch Board Modal */}
      {revertTarget && (
        <Dialog
          isOpen={true}
          onClose={() => !isSubmittingRevert && setRevertTarget(null)}
          title={`Return to Dispatch Board: ${revertTarget.order_ref}`}
          description="Customer decided to use Smokey Hut delivery after all? Return this order to Logistics Dispatch Board → Unassigned."
          maxWidth="md"
          footer={
            <div className="flex items-center justify-between w-full">
              <Button variant="secondary" size="md" onClick={() => setRevertTarget(null)} disabled={isSubmittingRevert}>
                Cancel
              </Button>
              <Button variant="primary" size="md" type="submit" form="revert-external-3p-form" disabled={isSubmittingRevert}>
                {isSubmittingRevert ? 'Returning...' : 'Return to Dispatch Board'}
              </Button>
            </div>
          }
        >
          <form id="revert-external-3p-form" onSubmit={handleConfirmRevert} className="space-y-3.5 text-xs">
            <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              Order <strong>{revertTarget.order_ref}</strong> ({revertTarget.customer_name}) will return to{' '}
              <strong>Ready for Dispatch (Unassigned)</strong> so an in-house rider or Smokey 3PL courier can be assigned.
            </div>
            <Input
              label="Reason (Optional)"
              value={revertReason}
              onChange={(e) => setRevertReason(e.target.value)}
              placeholder="e.g. Customer asked Smokey rider to deliver instead"
            />
          </form>
        </Dialog>
      )}

      {/* Bulk Hand Over & Pay Out Modal */}
      {bulkHandoverTargets.length > 0 && (
        <Dialog
          isOpen={true}
          onClose={() => !isSubmittingBulkHandover && setBulkHandoverTargets([])}
          title={`Bulk Hand Over & Pay Out (${bulkHandoverTargets.length} Orders)`}
          description="Enter the customer's rider details once to apply across every selected order in this batch."
          maxWidth="xl"
          footer={
            <div className="flex items-center justify-between w-full">
              <Button
                variant="secondary"
                size="md"
                type="button"
                onClick={() => setBulkHandoverTargets([])}
                disabled={isSubmittingBulkHandover}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="md"
                type="submit"
                form="bulk-external-3p-handover-form"
                disabled={isSubmittingBulkHandover}
              >
                {isSubmittingBulkHandover && bulkHandoverProgress
                  ? `Processing ${bulkHandoverProgress.done} of ${bulkHandoverProgress.total}...`
                  : isSuperAdmin && bulkBackfillEnabled
                    ? `Backfill & Hand Over ${bulkHandoverTargets.length} Orders (${formatNaira(bulkTotalPayout)})`
                    : `Hand Over ${bulkHandoverTargets.length} Orders (${formatNaira(bulkTotalPayout)})`}
              </Button>
            </div>
          }
        >
          <form id="bulk-external-3p-handover-form" onSubmit={handleConfirmBulkHandover} className="space-y-4">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 px-3.5 py-2.5 flex items-center justify-between text-xs">
              <span className="text-kumo-subtle">
                One rider entry applies to all <strong className="text-kumo-strong">{bulkHandoverTargets.length}</strong> orders in this batch
              </span>
              <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                Total Payout: {formatNaira(bulkTotalPayout)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Input
                label="Customer's Rider Name (Applies to All)"
                value={bulkRiderName}
                onChange={(e) => setBulkRiderName(e.target.value)}
                placeholder="e.g. Musa Ibrahim"
                required
              />
              <Input
                label="Customer's Rider Phone"
                value={bulkRiderPhone}
                onChange={(e) => setBulkRiderPhone(e.target.value)}
                placeholder="e.g. 08031234567"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Input
                label="Rider Company / Plate No. (Optional)"
                value={bulkRiderCompany}
                onChange={(e) => setBulkRiderCompany(e.target.value)}
                placeholder="e.g. Bolt / Plate KSF-123AA"
              />
              <Input
                label="Handover Staff Name"
                value={bulkHandoverStaff}
                onChange={(e) => setBulkHandoverStaff(e.target.value)}
                placeholder="Staff handing over orders"
                required
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-kumo-strong">Selected Orders &amp; Payout Amounts</span>
                <span className="text-[11px] text-kumo-subtle font-mono">
                  Total: {formatNaira(bulkTotalPayout)}
                </span>
              </div>
              <div className="max-h-44 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-200/70 dark:divide-zinc-800 text-xs">
                {bulkHandoverTargets.map((o) => {
                  const ref = getCanonicalOrderRef(o)
                  const maxFee = Math.max(0, Number(o.customer_delivery_fee) || 0)
                  const isFree = maxFee === 0
                  return (
                    <div key={ref} className="px-3 py-2 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-kumo-strong truncate">
                          {ref} · {o.customer_name}
                        </div>
                        <div className="text-[11px] text-kumo-subtle">
                          Cust Paid:{' '}
                          <span className="font-mono">
                            {isFree ? '₦0 (Free Delivery Promo)' : formatNaira(maxFee)}
                          </span>
                        </div>
                      </div>
                      <div className="w-28 shrink-0">
                        <input
                          type="number"
                          min={0}
                          max={maxFee}
                          disabled={isFree}
                          aria-label={`Payout amount for ${ref}`}
                          value={isFree ? '0' : (bulkPayoutOverrides[ref] ?? String(maxFee))}
                          onChange={(e) =>
                            setBulkPayoutOverrides((prev) => ({ ...prev, [ref]: e.target.value }))
                          }
                          className="w-full h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono text-right text-zinc-900 dark:text-zinc-100 disabled:opacity-55 disabled:bg-zinc-100 dark:disabled:bg-zinc-800"
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {bulkHasAnyPaidOrder ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <Select
                  label="Payout Method (Paid Orders)"
                  value={bulkPayoutMethod}
                  onChange={(e) => setBulkPayoutMethod(e.target.value as 'cash' | 'bank_transfer')}
                  onValueChange={(val) => setBulkPayoutMethod(val as 'cash' | 'bank_transfer')}
                  options={[
                    { value: 'cash', label: 'Cash at Counter' },
                    { value: 'bank_transfer', label: 'Bank Transfer' },
                  ]}
                />
                {bulkPayoutMethod === 'bank_transfer' && bulkTotalPayout > 0 ? (
                  <Input
                    label="Transfer Reference / Receipt No. (Optional)"
                    value={bulkPayoutRef}
                    onChange={(e) => setBulkPayoutRef(e.target.value)}
                    placeholder="e.g. NIP-20261205-9988"
                  />
                ) : (
                  <Input
                    label="Shared Handover Notes (Optional)"
                    value={bulkHandoverNotes}
                    onChange={(e) => setBulkHandoverNotes(e.target.value)}
                    placeholder="e.g. Customer verified rider via call"
                  />
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-xs text-kumo-subtle">
                All selected orders are <strong className="text-kumo-strong">Free Delivery Promo (₦0)</strong> — handover will be logged with <strong className="font-mono text-kumo-strong">₦0 / None</strong> payout.
              </div>
            )}

            {bulkHasAnyPaidOrder && bulkPayoutMethod === 'bank_transfer' && bulkTotalPayout > 0 && (
              <Input
                label="Shared Handover Notes (Optional)"
                value={bulkHandoverNotes}
                onChange={(e) => setBulkHandoverNotes(e.target.value)}
                placeholder="e.g. Customer verified rider via call"
              />
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-kumo-strong block">
                Shared Payout Receipt / Sign-Off Photo (Optional)
              </label>
              <FileUpload
                value={bulkPayoutProof || ''}
                onChange={(newUrl) => setBulkPayoutProof(newUrl || null)}
                title="Upload transfer receipt or signed cash voucher"
                description="PNG, JPG, or WEBP up to 5MB (applies to batch)"
                browseLabel="Browse image"
                draggingLabel="Drop receipt image"
                fileReadyText="Receipt attached"
                accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                showBorderBeam={false}
                showFileList={true}
              />
            </div>

            {isSuperAdmin && (
              <HistoricalBackfillSection
                enabled={bulkBackfillEnabled}
                onEnabledChange={(checked) => {
                  setBulkBackfillEnabled(checked)
                  setBulkHandoverError('')
                }}
                date={bulkBackfillDate}
                time={bulkBackfillTime}
                onDateChange={setBulkBackfillDate}
                onTimeChange={setBulkBackfillTime}
                variant="external_handover"
              />
            )}

            {bulkHandoverError && (
              <div className="flex items-center gap-1.5 text-xs text-[#c0201f] font-medium p-2.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{bulkHandoverError}</span>
              </div>
            )}
          </form>
        </Dialog>
      )}
    </div>
  )
}

export default ExternalThirdPartyPage
