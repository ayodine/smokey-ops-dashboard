import { DailySalesItem } from '@/lib/smokeyData'
import { matchOrderItemToSalesProduct } from '@/lib/productVariants'
import { parseOrderAttribution } from '@/lib/cartAttribution'
import { getCanonicalOrderRef } from '@/lib/orderCanonical'
import { toBusinessDateYMD, toSortableTimestamp } from '@/lib/dateFilterUtils'

const POS_TOTAL_ITEM_MAP: Array<[number, string]> = [
  [12500, '1x Full Smokey Guineafowl'],
  [25000, '2x Full Smokey Guineafowl'],
  [37500, '3x Full Smokey Guineafowl'],
  [50000, '4x Full Smokey Guineafowl'],
  [18000, '1x Full Grill Rabbit'],
  [13000, '1x Travel standard Dry Guineafowl'],
  [12000, '1x Full Smokey Chicken (chopped)'],
  [17000, '1x KING SIZE SMOKEY GUINEAFOWL + GIZZARD'],
  [34000, '2x KING SIZE SMOKEY GUINEAFOWL + GIZZARD'],
  [22500, '1x THE DOUBLE DELIGHT'],
  [33500, '1x EMBER TRIO'],
  [6000, '1x Smokey Beef Jerky (kilishi) 125g'],
  [2000, '1x Undiluted Palmwine (50cl)'],
]

const PLACEHOLDER_ITEM_NAMES = new Set(['walk-in order', 'standard order'])

function parseItemsFromOrderFallback(order: any): Array<{ name: string; qty: number; price: number }> {
  const rawSummary = typeof order?.items_summary === 'string' ? order.items_summary.trim() : ''
  let summaryText =
    rawSummary && rawSummary !== 'Assorted Smokey Delicacies' && rawSummary !== 'Walk-in Order' && rawSummary !== 'Standard Order'
      ? rawSummary
      : ''

  if (!summaryText && typeof order?.notes === 'string') {
    const match = order.notes.match(/Items:\s*([^|\]\n]+)/i)
    if (match && match[1]) {
      summaryText = match[1].trim()
    }
  }

  const total = Number(order?.total ?? order?.total_amount) || 0
  const deliveryFee = Number(order?.delivery_fee) || 0
  const mealsSubtotal = Math.max(0, total - deliveryFee)

  if (!summaryText) {
    const isPos =
      order?.traffic_source === 'Walk-in POS' ||
      (typeof order?.notes === 'string' && order.notes.includes('[via Walk-in POS]')) ||
      order?.payment_method === 'pos'
    if (isPos && total > 0) {
      const matched = POS_TOTAL_ITEM_MAP.find(([amount]) => amount === total)
      summaryText = matched ? matched[1] : `1x Walk-in POS Selection (₦${total.toLocaleString()})`
    } else if (isPos) {
      summaryText = '1x Walk-in POS Item'
    } else {
      return []
    }
  }

  const segments = summaryText.split(' + ').map((s: string) => s.trim()).filter(Boolean)
  return segments.map((part: string) => {
    const m = part.match(/^(\d+)\s*x\s*(.+)$/i)
    const qty = m ? Number(m[1]) || 1 : 1
    const name = m ? m[2].trim() : part
    const unitPrice = segments.length === 1 && mealsSubtotal > 0 ? mealsSubtotal / qty : 0
    return { name, qty, price: unitPrice }
  })
}

function resolveLineItemsForAggregation(order: any): any[] {
  const candidates = Array.isArray(order?.order_items) && order.order_items.length > 0
    ? order.order_items
    : Array.isArray(order?.raw_items) && order.raw_items.length > 0
      ? order.raw_items
      : null

  if (
    candidates &&
    !candidates.every((i: any) => PLACEHOLDER_ITEM_NAMES.has(String(i?.name || '').trim().toLowerCase()))
  ) {
    return candidates
  }

  return parseItemsFromOrderFallback(order)
}

interface DailySalesBucket {
  item: DailySalesItem
  orderRefs: Set<string>
  channelCounts: Map<string, number>
}

/**
 * Aggregates paid orders by (business sale_date, matched product variant) with exact
 * distinct ticket counts, channel distribution counts, and chronological date sorting.
 */
export function aggregateDailySalesByDate(
  orders: any[] = [],
  liveSalesProducts: any[] = []
): DailySalesItem[] {
  const buckets = new Map<string, DailySalesBucket>()

  for (const order of orders) {
    if (!order) continue

    const rawStatus = String(order.status || '').toLowerCase()
    const payStatus = String(order.payment_status || '').toLowerCase()
    if (
      payStatus === 'refunded' ||
      payStatus === 'pending' ||
      rawStatus === 'cancelled' ||
      rawStatus === 'refunded' ||
      rawStatus === 'pending_payment'
    ) {
      continue
    }
    if (!order.paid_at && payStatus !== 'paid' && rawStatus !== 'processing' && rawStatus !== 'delivered' && rawStatus !== 'paid') {
      continue
    }

    const saleDate = toBusinessDateYMD(order.created_at || order.paid_at || order.scheduled_delivery_date)
    if (!saleDate) continue
    const saleTimestamp = toSortableTimestamp(saleDate)

    const items = resolveLineItemsForAggregation(order)
    if (!items.length) continue

    const orderRef = getCanonicalOrderRef(order) || String(order.id || Math.random())
    const channelLabel = parseOrderAttribution(order).badgeText || order.channel || 'Website Storefront'
    const orderTotal = Number(order.total ?? order.total_amount ?? 0)
    const deliveryFee = Number(order.delivery_fee ?? 0)

    for (const item of items) {
      const name = String(item?.name || '').trim()
      if (!name && !item?.product_id && !item?.variant_id) continue

      const qty = Math.max(0, Number(item?.qty ?? item?.quantity ?? 1) || 0)
      if (qty <= 0) continue

      const matchedProd = matchOrderItemToSalesProduct(item, liveSalesProducts)
      const explicitUnitPrice = Number(item?.price ?? item?.unit_price ?? 0) || 0
      const resolvedUnitPrice =
        explicitUnitPrice > 0
          ? explicitUnitPrice
          : items.length === 1 && orderTotal > 0
            ? Math.max(0, orderTotal - deliveryFee) / qty
            : Number(matchedProd?.selling_price || 0)
      const lineValue = qty * resolvedUnitPrice

      const productKey = matchedProd ? `id:${matchedProd.id}` : `name:${name.toLowerCase()}`
      const bucketKey = `${saleDate}::${productKey}`

      let bucket = buckets.get(bucketKey)
      if (!bucket) {
        bucket = {
          item: {
            id: bucketKey,
            sale_date: saleDate,
            sale_timestamp: saleTimestamp,
            product_id: matchedProd?.id || Number(item?.variant_id || item?.product_id || 0),
            product_name: matchedProd?.name || name,
            sku: matchedProd?.sku || `SMK-${String(matchedProd?.id || 1).padStart(4, '0')}`,
            unit: matchedProd?.unit || 'unit',
            qty_sold: qty,
            sale_count: 1,
            order_count: 1,
            total_value: lineValue,
            channel_breakdown: channelLabel,
          },
          orderRefs: new Set([orderRef]),
          channelCounts: new Map([[channelLabel, 1]]),
        }
        buckets.set(bucketKey, bucket)
      } else {
        bucket.item.qty_sold += qty
        bucket.item.sale_count += 1
        bucket.item.total_value += lineValue
        if (!bucket.orderRefs.has(orderRef)) {
          bucket.orderRefs.add(orderRef)
          bucket.channelCounts.set(channelLabel, (bucket.channelCounts.get(channelLabel) || 0) + 1)
        }
        bucket.item.order_count = bucket.orderRefs.size
      }
    }
  }

  const results: DailySalesItem[] = []
  for (const bucket of buckets.values()) {
    const breakdownParts = Array.from(bucket.channelCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([label, count]) => `${label} (${count})`)

    bucket.item.channel_breakdown = breakdownParts.join(' · ')
    results.push(bucket.item)
  }

  return results.sort((a, b) => {
    if (b.sale_timestamp !== a.sale_timestamp) {
      return b.sale_timestamp - a.sale_timestamp
    }
    return b.total_value - a.total_value
  })
}
