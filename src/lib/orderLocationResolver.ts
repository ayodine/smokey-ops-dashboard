import { getCanonicalOrderRef, isStorePickupOrder } from './orderCanonical.ts'
import type { AuthoritativeOrder } from '../services/orders/OrderTypes.ts'

export type OrderPageId =
  | 'dispatch_board'
  | 'store_pickup'
  | 'external_third_party'
  | 'third_party'
  | 'delivery_schedule'
  | 'packaging'
  | 'orders'

export const ORDER_REF_SEARCH_RE = /^(SHD[-\s]?)?\d{4,}$/i

export function looksLikeOrderRefQuery(query: string): boolean {
  return ORDER_REF_SEARCH_RE.test(query.trim())
}

export interface OrderLocationResolution {
  orderRef: string
  targetPage: OrderPageId
  targetRoute: string
  stageBadge: string
  stageTone: 'info' | 'warning' | 'danger' | 'neutral'
  title: string
  description: string
  ctaLabel: string
  isSamePage: boolean
  samePageHint?: 'switch_tab_assigned' | 'switch_tab_unassigned' | 'switch_tab_all' | 'clear_date_filter'
  isUnpackaged?: boolean
}

const buildTargetRoute = (basePath: string, orderRef: string): string =>
  `${basePath}?q=${encodeURIComponent(orderRef)}`

const applySamePageResolution = (
  base: OrderLocationResolution,
  currentPage: OrderPageId,
  options?: { isDateFiltered?: boolean; currentTab?: string; samePageHint?: OrderLocationResolution['samePageHint'] }
): OrderLocationResolution => {
  if (base.targetPage !== currentPage) return base

  if (options?.samePageHint) {
    const ctaMap: Record<NonNullable<OrderLocationResolution['samePageHint']>, string> = {
      switch_tab_assigned: 'Switch to Assigned Trips',
      switch_tab_unassigned: 'Switch to Unassigned',
      switch_tab_all: 'Show All Records',
      clear_date_filter: 'Show All Dates',
    }
    return {
      ...base,
      isSamePage: true,
      samePageHint: options.samePageHint,
      ctaLabel: ctaMap[options.samePageHint],
    }
  }

  if (options?.isDateFiltered) {
    return {
      ...base,
      isSamePage: true,
      samePageHint: 'clear_date_filter',
      title: `Order ${base.orderRef} is hidden by your Date Filter`,
      description: 'Reset the date filter to All Records to view this order on this page.',
      ctaLabel: 'Show All Dates',
    }
  }

  return {
    ...base,
    isSamePage: true,
    samePageHint: 'switch_tab_all',
    title: `Order ${base.orderRef} is in another tab on this page`,
    description: 'Switch to the All view or clear active status filters to display this order.',
    ctaLabel: 'Show All Records',
  }
}

/**
 * Resolves any authoritative order to the exact dashboard page & tab where it is managed,
 * returning both a clean deep link (`?q=SHD-XXXXX`) and same-page hints when applicable.
 */
export function resolveOrderDestination(
  order: AuthoritativeOrder,
  currentPage: OrderPageId,
  options?: { isDateFiltered?: boolean; currentTab?: string }
): OrderLocationResolution {
  const orderRef = getCanonicalOrderRef(order) || String(order.id || '').trim()
  const normStatus = String(order.status || '').trim().toLowerCase()
  const normPkg = String(order.packaging_status || '').trim().toLowerCase()
  const normDeliv = String(order.delivery_status || '').trim().toLowerCase()
  const normRiderType = String(order.rider_type || '').trim().toLowerCase()

  const isPackagedOrDone = Boolean(
    order.packaged_at ||
      normPkg === 'packaged' ||
      normPkg === 'dispatched' ||
      normStatus === 'delivered' ||
      normDeliv === 'delivered' ||
      normDeliv === 'collected' ||
      normDeliv === 'ready_for_pickup' ||
      order.delivered_at
  )

  // 1. Cancelled / Refunded / Unpaid
  if (normStatus === 'cancelled' || normStatus === 'refunded' || normStatus === 'pending_payment') {
    const labelMap: Record<string, { badge: string; verb: string }> = {
      cancelled: { badge: 'Cancelled', verb: 'was cancelled' },
      refunded: { badge: 'Refunded', verb: 'was refunded' },
      pending_payment: { badge: 'Pending Payment', verb: 'has not completed payment' },
    }
    const info = labelMap[normStatus] || { badge: 'Inactive', verb: 'is not active in fulfillment' }
    return applySamePageResolution(
      {
        orderRef,
        targetPage: 'orders',
        targetRoute: buildTargetRoute('/sales/orders', orderRef),
        stageBadge: info.badge,
        stageTone: 'danger',
        title: `Order ${orderRef} ${info.verb}`,
        description: 'Review payment status, cancellation audit details, and customer history in Orders.',
        ctaLabel: 'View in Orders',
        isSamePage: false,
      },
      currentPage,
      options
    )
  }

  // 2. External Third Party (Customer's Own Rider)
  if (normRiderType === 'external_third_party') {
    return applySamePageResolution(
      {
        orderRef,
        targetPage: 'external_third_party',
        targetRoute: buildTargetRoute('/logistics/external-third-party', orderRef),
        stageBadge: 'External 3P',
        stageTone: 'warning',
        title: `Order ${orderRef} is in External Third Party`,
        description:
          order.external_rider_status === 'collected'
            ? 'Customer rider collected this order and fee payout is recorded in External 3P.'
            : 'Customer is sending their own rider; manage handover & fee payout in External 3P.',
        ctaLabel: 'Open External 3P',
        isSamePage: false,
      },
      currentPage,
      options
    )
  }

  // 3. Store Pickup Counter
  if (isStorePickupOrder(order)) {
    if (isPackagedOrDone) {
      return applySamePageResolution(
        {
          orderRef,
          targetPage: 'store_pickup',
          targetRoute: buildTargetRoute('/logistics/pickup', orderRef),
          stageBadge: 'Store Pickup',
          stageTone: 'info',
          title: `Order ${orderRef} is at Store Pickup Counter`,
          description:
            normStatus === 'delivered' || normDeliv === 'collected' || normDeliv === 'delivered'
              ? 'This walk-in / store pickup order has already been handed over at the counter.'
              : 'Meals are packed and waiting for customer collection at the Store Pickup Counter.',
          ctaLabel: 'Open Store Pickup Counter',
          isSamePage: false,
        },
        currentPage,
        options
      )
    }

    return applySamePageResolution(
      {
        orderRef,
        targetPage: 'packaging',
        targetRoute: buildTargetRoute('/production/packaging', orderRef),
        stageBadge: 'Packaging Queue',
        stageTone: 'warning',
        title: `Order ${orderRef} is awaiting Packaging`,
        description: 'Store Pickup order is paid and queued in Kitchen Packaging before counter handover.',
        ctaLabel: 'Open Packaging Queue',
        isSamePage: false,
        isUnpackaged: true,
      },
      currentPage,
      options
    )
  }

  // 4. Scheduled Pre-Order (not yet released to packaging)
  const isScheduledSlot =
    Boolean(order.scheduled_delivery_date) &&
    !isPackagedOrDone &&
    normDeliv !== 'in packaging queue' &&
    normDeliv !== 'in_packaging_queue' &&
    normPkg !== 'in_packaging'

  if (isScheduledSlot) {
    return applySamePageResolution(
      {
        orderRef,
        targetPage: 'delivery_schedule',
        targetRoute: buildTargetRoute('/logistics/schedule', orderRef),
        stageBadge: 'Scheduled Pre-Order',
        stageTone: 'info',
        title: `Order ${orderRef} is in Delivery Schedule`,
        description: `Scheduled for ${String(order.scheduled_delivery_date).slice(0, 10)}. Release it to packaging from Delivery Schedule.`,
        ctaLabel: 'Open Delivery Schedule',
        isSamePage: false,
      },
      currentPage,
      options
    )
  }

  // 5. Unpackaged Door Delivery -> Packaging Queue
  if (!isPackagedOrDone) {
    return applySamePageResolution(
      {
        orderRef,
        targetPage: 'packaging',
        targetRoute: buildTargetRoute('/production/packaging', orderRef),
        stageBadge: 'Packaging Queue',
        stageTone: 'warning',
        title: `Order ${orderRef} is awaiting Packaging`,
        description: 'This order is paid and still in Kitchen Packaging before moving to Dispatch.',
        ctaLabel: 'Open Packaging Queue',
        isSamePage: false,
        isUnpackaged: true,
      },
      currentPage,
      options
    )
  }

  // 6. Third-Party Courier Delivery (Uber, Bolt, Gokada, etc.)
  const isThirdPartyCourier =
    normRiderType === 'third_party' ||
    Boolean(order.third_party_provider && String(order.third_party_provider).trim()) ||
    (order.booked_fee !== null && order.booked_fee !== undefined)

  if (isThirdPartyCourier && currentPage !== 'dispatch_board') {
    return applySamePageResolution(
      {
        orderRef,
        targetPage: 'third_party',
        targetRoute: buildTargetRoute('/logistics/third-party', orderRef),
        stageBadge: 'Third Party Delivery',
        stageTone: 'info',
        title: `Order ${orderRef} is in Third Party Delivery`,
        description: `Dispatched via ${order.third_party_provider || order.rider_name || '3PL courier'}; audit invoice and waybill in Third Party Delivery.`,
        ctaLabel: 'Open Third Party Delivery',
        isSamePage: false,
      },
      currentPage,
      options
    )
  }

  // 7. Packaged / Active / Delivered Door Delivery -> Dispatch Board
  const hasAssignedCourier = Boolean(
    (order.rider_name && String(order.rider_name).trim() && String(order.rider_name).toLowerCase() !== 'unassigned') ||
      order.rider_id ||
      isThirdPartyCourier
  )
  const isDeliveredOrAssigned =
    normStatus === 'delivered' ||
    normDeliv === 'delivered' ||
    normDeliv === 'in_transit' ||
    normDeliv === 'assigned' ||
    Boolean(order.delivered_at || order.pickup_at) ||
    hasAssignedCourier

  const stageBadge =
    normStatus === 'delivered' || normDeliv === 'delivered'
      ? 'Delivered'
      : normDeliv === 'in_transit' || Boolean(order.pickup_at)
        ? 'In Transit'
        : isDeliveredOrAssigned
          ? 'Assigned Trip'
          : 'Awaiting Rider'

  const baseBoard: OrderLocationResolution = {
    orderRef,
    targetPage: 'dispatch_board',
    targetRoute: buildTargetRoute('/logistics/board', orderRef),
    stageBadge,
    stageTone: 'info',
    title: `Order ${orderRef} is on the Dispatch Board`,
    description: isDeliveredOrAssigned
      ? `Found in Assigned Trips (${order.third_party_provider || order.rider_name || 'Rider assigned'}).`
      : 'Order is packed and ready for rider assignment in the Unassigned queue.',
    ctaLabel: 'Open Dispatch Board',
    isSamePage: false,
  }

  if (currentPage === 'dispatch_board') {
    if (options?.isDateFiltered) {
      return applySamePageResolution(baseBoard, currentPage, { isDateFiltered: true })
    }
    if (isDeliveredOrAssigned && options?.currentTab === 'unassigned') {
      return applySamePageResolution(
        {
          ...baseBoard,
          title: `Order ${orderRef} is in Assigned Trips`,
          description: `Already assigned to ${order.third_party_provider || order.rider_name || 'a courier'} under the Assigned Trips tab.`,
        },
        currentPage,
        { samePageHint: 'switch_tab_assigned' }
      )
    }
    if (!isDeliveredOrAssigned && options?.currentTab === 'assigned') {
      return applySamePageResolution(
        {
          ...baseBoard,
          title: `Order ${orderRef} is in the Unassigned queue`,
          description: 'Packed and awaiting rider assignment under the Unassigned tab.',
        },
        currentPage,
        { samePageHint: 'switch_tab_unassigned' }
      )
    }
  }

  return applySamePageResolution(baseBoard, currentPage, options)
}
