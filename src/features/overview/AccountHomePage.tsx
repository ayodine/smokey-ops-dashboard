import React, { useState, useMemo, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSmokeyOps } from '@/context/SmokeyOpsContext'
import { supabase } from '@/lib/supabase'
import { PageHeader } from '@/components/ui/PageHeader'
import { Button } from '@/components/ui/Button'
import { formatNaira } from '@/lib/utils'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/reui/alert'
import {
  ShieldCheckIcon,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  RotateCcw,
} from 'lucide-react'
import { useNowTick } from '@/components/ui/OrderAgeBadge'
import { computeOrderSla } from '@/lib/orderSla'
import { CloudflareNavigationHub } from './CloudflareNavigationHub'
import { CloudflareAnalyticsSection } from './CloudflareAnalyticsSection'
import { OrderWorkflowCanvasOverlay } from './OrderWorkflowCanvasOverlay'

type OverviewSectionId = 'operation_overview' | 'order_tracking_diagram' | 'analytics'

const DEFAULT_OVERVIEW_ORDER: OverviewSectionId[] = [
  'operation_overview',
  'order_tracking_diagram',
  'analytics',
]

const SECTION_LABELS: Record<OverviewSectionId, string> = {
  operation_overview: 'Operation Overview',
  order_tracking_diagram: 'Order Tracking Diagram',
  analytics: 'Analytics',
}

function normalizeSectionOrder(raw: unknown): OverviewSectionId[] {
  if (!Array.isArray(raw)) return DEFAULT_OVERVIEW_ORDER
  const valid = raw.filter((id): id is OverviewSectionId =>
    DEFAULT_OVERVIEW_ORDER.includes(id as OverviewSectionId)
  )
  const deduped = Array.from(new Set(valid))
  DEFAULT_OVERVIEW_ORDER.forEach((id) => {
    if (!deduped.includes(id)) deduped.push(id)
  })
  return deduped
}

function getOverviewPrefStorageKey(emailKey: string) {
  return `smokey_ops_overview_order:${emailKey}`
}

function readStoredOverviewOrder(emailKey: string): OverviewSectionId[] {
  try {
    const raw = localStorage.getItem(getOverviewPrefStorageKey(emailKey))
    if (!raw) return DEFAULT_OVERVIEW_ORDER
    return normalizeSectionOrder(JSON.parse(raw))
  } catch {
    return DEFAULT_OVERVIEW_ORDER
  }
}

export const AccountHomePage: React.FC = () => {
  const navigate = useNavigate()
  const {
    rawProducts,
    inventoryLots,
    packagingQueue,
    logisticsDeliveries,
    storePickups,
    externalThirdPartyOrders,
    scheduledOrders,
    activeAccountEmail,
    hasPermission,
    isRouteAllowed,
  } = useSmokeyOps()
  const nowMs = useNowTick(30_000)
  const [toastMessage, setToastMessage] = useState<string | null>(null)

  const emailKey = (activeAccountEmail || 'default').trim().toLowerCase()
  const [sectionOrder, setSectionOrder] = useState<OverviewSectionId[]>(() =>
    readStoredOverviewOrder(emailKey)
  )

  useEffect(() => {
    let active = true
    setSectionOrder(readStoredOverviewOrder(emailKey))

    supabase
      .from('dashboard_user_preferences')
      .select('overview_section_order')
      .eq('user_email', emailKey)
      .maybeSingle()
      .then(({ data }) => {
        if (!active || !data?.overview_section_order) return
        const normalized = normalizeSectionOrder(data.overview_section_order)
        setSectionOrder(normalized)
        try {
          localStorage.setItem(getOverviewPrefStorageKey(emailKey), JSON.stringify(normalized))
        } catch {
          // Ignore storage errors
        }
      })

    return () => {
      active = false
    }
  }, [emailKey])

  const persistSectionOrder = useCallback(
    (nextOrder: OverviewSectionId[]) => {
      setSectionOrder(nextOrder)
      try {
        localStorage.setItem(getOverviewPrefStorageKey(emailKey), JSON.stringify(nextOrder))
      } catch {
        // Ignore storage errors
      }
      supabase
        .from('dashboard_user_preferences')
        .upsert(
          {
            user_email: emailKey,
            overview_section_order: nextOrder,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_email' }
        )
        .then(({ error }) => {
          if (error) {
            console.warn('[AccountHomePage] Could not save overview layout preference:', error.message)
          }
        })
    },
    [emailKey]
  )

  const canViewKpis = hasPermission('perm_overview_kpis')
  const canViewLinks = hasPermission('perm_overview_links')
  const canViewFlowDiagram = hasPermission('perm_overview_flow_diagram')
  const canViewAnalytics = hasPermission('perm_overview_analytics')
  const canNavigateToRaw = canViewLinks && isRouteAllowed('/inventory/raw')

  // Operational KPI calculations computed from raw products and inventory lots
  const {
    totalValuation,
    totalItemCount,
    lowStockCount,
    expiringCount,
    outOfStockCount,
  } = useMemo(() => {
    let valuation = 0
    let low = 0
    let expiring = 0
    let out = 0

    rawProducts.forEach((raw) => {
      valuation += (raw.stock_qty || 0) * (raw.unit_cost || 0)
      if (raw.stock_qty === 0) {
        out += 1
      } else if (raw.stock_qty <= raw.reorder_level) {
        low += 1
      }

      const matchingLot = inventoryLots.find(lot => lot.product_id === raw.id || lot.sku === raw.sku)
      if (raw.is_perishable || raw.expiry_date || matchingLot) {
        const days = matchingLot?.days_to_expiry ?? 14
        if (days <= 7) {
          expiring += 1
        }
      }
    })

    return {
      totalValuation: valuation,
      totalItemCount: rawProducts.length,
      lowStockCount: low,
      expiringCount: expiring,
      outOfStockCount: out,
    }
  }, [rawProducts, inventoryLots])

  const queueCells = useMemo(() => {
    const pendingPackCount = packagingQueue.filter(q => q.order_status !== 'packaged').length
    const awaitingRiderCount = logisticsDeliveries.filter(d => d.status === 'pending').length
    const readyPickupCount = storePickups.filter(p => p.order_status === 'ready_for_pickup').length
    const external3pWaitingCount = externalThirdPartyOrders.filter(o => o.external_rider_status !== 'collected').length
    const dueScheduledCount = scheduledOrders.filter(o => o.order_status === 'payment_confirmed' && o.can_start_schedule).length
    const overduePackagingCount = packagingQueue.filter(
      q => q.order_status !== 'packaged' && computeOrderSla(q.created_at, 'packaging', nowMs)?.isOverdue
    ).length
    const overdueDispatchCount = logisticsDeliveries.filter(
      d => d.status === 'pending' && computeOrderSla(d.packaged_at || d.created_at, 'dispatch_unassigned', nowMs)?.isOverdue
    ).length

    return [
      {
        id: 'pack',
        label: 'Orders to Pack',
        count: pendingPackCount,
        overdue: overduePackagingCount,
        href: '/production/packaging',
      },
      {
        id: 'dispatch',
        label: 'Awaiting Rider',
        count: awaitingRiderCount,
        overdue: overdueDispatchCount,
        href: '/logistics/board',
      },
      {
        id: 'pickup',
        label: 'Ready at Pickup',
        count: readyPickupCount,
        overdue: 0,
        href: '/logistics/pickup',
      },
      {
        id: 'ext3p',
        label: 'External 3P Waiting',
        count: external3pWaitingCount,
        overdue: 0,
        href: '/logistics/external-third-party',
      },
      {
        id: 'scheduled',
        label: 'Scheduled Due',
        count: dueScheduledCount,
        overdue: 0,
        href: '/logistics/schedule',
      },
    ].filter(cell => isRouteAllowed(cell.href))
  }, [packagingQueue, logisticsDeliveries, storePickups, externalThirdPartyOrders, scheduledOrders, nowMs, isRouteAllowed])

  const visibleSections = useMemo(() => {
    const enabled = new Set<OverviewSectionId>()
    if (canViewKpis || canViewLinks || queueCells.length > 0) enabled.add('operation_overview')
    if (canViewFlowDiagram) enabled.add('order_tracking_diagram')
    if (canViewAnalytics) enabled.add('analytics')
    return sectionOrder.filter((id) => enabled.has(id))
  }, [sectionOrder, canViewKpis, canViewLinks, queueCells.length, canViewFlowDiagram, canViewAnalytics])

  const isCustomOrder = sectionOrder.some((id, idx) => id !== DEFAULT_OVERVIEW_ORDER[idx])

  const moveVisibleSection = (sectionId: OverviewSectionId, direction: -1 | 1) => {
    const visIdx = visibleSections.indexOf(sectionId)
    const targetVisIdx = visIdx + direction
    if (visIdx < 0 || targetVisIdx < 0 || targetVisIdx >= visibleSections.length) return

    const swapTargetId = visibleSections[targetVisIdx]
    const nextOrder = [...sectionOrder]
    const fullIdxA = nextOrder.indexOf(sectionId)
    const fullIdxB = nextOrder.indexOf(swapTargetId)
    if (fullIdxA < 0 || fullIdxB < 0) return

    nextOrder[fullIdxA] = swapTargetId
    nextOrder[fullIdxB] = sectionId
    persistSectionOrder(nextOrder)
  }

  const renderSectionReorderBar = (sectionId: OverviewSectionId, visIdx: number) => {
    if (visibleSections.length <= 1) return null
    return (
      <div className="flex items-center justify-between gap-2 mb-3">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-kumo-subtle">
          {SECTION_LABELS[sectionId]}
        </span>
        <div className="inline-flex items-center gap-1">
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={visIdx === 0}
            onClick={() => moveVisibleSection(sectionId, -1)}
            aria-label={`Move ${SECTION_LABELS[sectionId]} up`}
            title={`Move ${SECTION_LABELS[sectionId]} up`}
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={visIdx === visibleSections.length - 1}
            onClick={() => moveVisibleSection(sectionId, 1)}
            aria-label={`Move ${SECTION_LABELS[sectionId]} down`}
            title={`Move ${SECTION_LABELS[sectionId]} down`}
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-8 pb-16 font-sans">
      {toastMessage && (
        <div className="animate-in fade-in slide-in-from-top duration-200">
          <Alert variant="default" className="border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-950/20">
            <ShieldCheckIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <AlertTitle>Notification</AlertTitle>
            <AlertDescription>{toastMessage}</AlertDescription>
            <AlertAction>
              <button
                type="button"
                onClick={() => setToastMessage(null)}
                className="text-xs font-medium text-emerald-700 hover:underline"
              >
                Dismiss
              </button>
            </AlertAction>
          </Alert>
        </div>
      )}

      <PageHeader
        title="Operation Overview"
        subtitle={`${totalItemCount} stock items · ${lowStockCount} running low · ${expiringCount} expiring within 7 days`}
        actions={
          isCustomOrder ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => persistSectionOrder(DEFAULT_OVERVIEW_ORDER)}
              leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
            >
              Reset Layout
            </Button>
          ) : undefined
        }
      />

      {visibleSections.map((sectionId, visIdx) => {
        if (sectionId === 'operation_overview') {
          return (
            <section key={sectionId} className="space-y-6">
              {renderSectionReorderBar(sectionId, visIdx)}

              {queueCells.length > 0 && (
                <div className="rounded-xl border border-kumo-line bg-kumo-base shadow-2xs overflow-hidden">
                  <div className="flex flex-wrap sm:flex-nowrap divide-y sm:divide-y-0 sm:divide-x divide-kumo-line">
                    {queueCells.map((cell) => (
                      <button
                        key={cell.id}
                        type="button"
                        onClick={() => navigate(cell.href)}
                        className="flex-1 min-w-[140px] px-4 py-3 text-left hover:bg-kumo-tint/60 transition-colors cursor-pointer group flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="text-[11px] font-medium text-kumo-subtle truncate">
                            {cell.label}
                          </div>
                          <div className="flex items-baseline gap-2">
                            <span className="text-lg font-bold tracking-tight text-kumo-strong font-display tabular-nums">
                              {cell.count}
                            </span>
                            {cell.overdue > 0 ? (
                              <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-red-600 dark:text-red-400 tabular-nums">
                                <span className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0" />
                                <span>{cell.overdue} overdue</span>
                              </span>
                            ) : cell.count > 0 ? (
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500/80 shrink-0 self-center" />
                            ) : null}
                          </div>
                        </div>
                        <ArrowRight className="w-3.5 h-3.5 text-kumo-subtle opacity-0 group-hover:opacity-70 transition-opacity shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {canViewKpis && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div
                    onClick={() => canNavigateToRaw && navigate('/inventory/raw')}
                    className={`p-4 rounded-xl border border-kumo-line bg-kumo-base shadow-2xs space-y-3 transition-colors ${canNavigateToRaw ? 'cursor-pointer hover:border-[#d4d4d8]' : ''}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold tracking-wider text-kumo-subtle uppercase">
                        Total stock value
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2.5">
                      <span className="text-2xl sm:text-3xl font-bold tracking-[-0.012em] text-kumo-strong font-display">
                        {formatNaira(totalValuation)}
                      </span>
                      <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        {totalItemCount} items
                      </span>
                    </div>
                  </div>

                  <div
                    onClick={() => canNavigateToRaw && navigate('/inventory/raw')}
                    className={`p-4 rounded-xl border border-kumo-line bg-kumo-base shadow-2xs space-y-3 transition-colors ${canNavigateToRaw ? 'cursor-pointer hover:border-[#d4d4d8]' : ''}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold tracking-wider text-kumo-subtle uppercase">
                        Running low
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2.5">
                      <span className="text-2xl sm:text-3xl font-bold tracking-[-0.012em] text-kumo-strong font-display">
                        {lowStockCount}
                      </span>
                      <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        needs reorder
                      </span>
                    </div>
                  </div>

                  <div
                    onClick={() => canNavigateToRaw && navigate('/inventory/raw')}
                    className={`p-4 rounded-xl border border-kumo-line bg-kumo-base shadow-2xs space-y-3 transition-colors ${canNavigateToRaw ? 'cursor-pointer hover:border-[#d4d4d8]' : ''}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold tracking-wider text-kumo-subtle uppercase">
                        Expiring soon
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2.5">
                      <span className="text-2xl sm:text-3xl font-bold tracking-[-0.012em] text-kumo-strong font-display">
                        {expiringCount}
                      </span>
                      <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        within 7 days
                      </span>
                    </div>
                  </div>

                  <div
                    onClick={() => canNavigateToRaw && navigate('/inventory/raw')}
                    className={`p-4 rounded-xl border border-kumo-line bg-kumo-base shadow-2xs space-y-3 transition-colors ${canNavigateToRaw ? 'cursor-pointer hover:border-[#d4d4d8]' : ''}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold tracking-wider text-kumo-subtle uppercase">
                        Out of stock
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2.5">
                      <span className="text-2xl sm:text-3xl font-bold tracking-[-0.012em] text-kumo-strong font-display">
                        {outOfStockCount}
                      </span>
                      <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        needs supplier order
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {canViewLinks && <CloudflareNavigationHub />}
            </section>
          )
        }

        if (sectionId === 'order_tracking_diagram') {
          return (
            <section key={sectionId}>
              {renderSectionReorderBar(sectionId, visIdx)}
              <OrderWorkflowCanvasOverlay />
            </section>
          )
        }

        return (
          <section key={sectionId}>
            {renderSectionReorderBar(sectionId, visIdx)}
            <CloudflareAnalyticsSection />
          </section>
        )
      })}

      {!canViewKpis && !canViewLinks && !canViewFlowDiagram && !canViewAnalytics && (
        <div className="p-10 rounded-xl border border-kumo-line bg-kumo-base text-center space-y-2">
          <p className="text-sm font-semibold text-kumo-strong">No Home Overview Sections Enabled</p>
          <p className="text-xs text-kumo-subtle">
            Your account has access to the Home Overview page, but all individual overview widgets (KPI Cards, Quick Navigation Links, Live Order Flow Diagram, and Operational Analytics) are currently toggled off in your role policy.
          </p>
        </div>
      )}
    </div>
  )
}

export default AccountHomePage
