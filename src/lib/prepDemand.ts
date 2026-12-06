export interface PrepDemandItem {
  name: string
  totalQty: number
  orderCount: number
}

export interface PrepDemandSummary {
  items: PrepDemandItem[]
  totalUnits: number
  totalOrders: number
}

export interface PrepOrderLike {
  items?: Array<{
    product_name?: string
    name?: string
    quantity?: number
    qty?: number
  }>
  items_summary?: string
}

function parseSummarySegments(summary: string): Array<{ name: string; qty: number }> {
  if (!summary || !summary.trim()) return []
  const segments = summary
    .split(/[,+\n]+/)
    .map(s => s.trim())
    .filter(Boolean)

  const parsed: Array<{ name: string; qty: number }> = []
  for (const seg of segments) {
    // Pattern 1: "2x Smoked Guinea Fowl" or "2 × Smoked Guinea Fowl"
    const prefixMatch = seg.match(/^(\d+)\s*[x×]\s+(.+)$/i)
    if (prefixMatch) {
      const qty = Number(prefixMatch[1])
      const name = prefixMatch[2].trim()
      if (qty > 0 && name) parsed.push({ name, qty })
      continue
    }
    // Pattern 2: "Smoked Guinea Fowl x2" or "Smoked Guinea Fowl x 2"
    const suffixMatch = seg.match(/^(.+?)\s*[x×]\s*(\d+)$/i)
    if (suffixMatch) {
      const name = suffixMatch[1].trim()
      const qty = Number(suffixMatch[2])
      if (qty > 0 && name) parsed.push({ name, qty })
      continue
    }
    // Pattern 3: bare dish name
    parsed.push({ name: seg, qty: 1 })
  }
  return parsed
}

/**
 * Aggregates meal unit counts across all pending Orders to Pack so kitchen/pack-out teams
 * know total quantities required per SKU without summing rows manually.
 */
export function aggregatePendingMealDemand(orders: PrepOrderLike[]): PrepDemandSummary {
  const bucket = new Map<string, { name: string; totalQty: number; orderIndices: Set<number> }>()
  let totalUnits = 0

  orders.forEach((order, orderIdx) => {
    const structured = Array.isArray(order.items) && order.items.length > 0
      ? order.items
          .map(it => ({
            name: String(it.product_name || it.name || '').trim(),
            qty: Math.max(0, Number(it.quantity ?? it.qty ?? 1) || 0),
          }))
          .filter(it => it.name && it.qty > 0)
      : parseSummarySegments(String(order.items_summary || ''))

    for (const entry of structured) {
      const key = entry.name.replace(/\s+/g, ' ').trim().toLowerCase()
      if (!key) continue
      const existing = bucket.get(key)
      if (existing) {
        existing.totalQty += entry.qty
        existing.orderIndices.add(orderIdx)
      } else {
        bucket.set(key, {
          name: entry.name.replace(/\s+/g, ' ').trim(),
          totalQty: entry.qty,
          orderIndices: new Set([orderIdx]),
        })
      }
      totalUnits += entry.qty
    }
  })

  const items: PrepDemandItem[] = Array.from(bucket.values())
    .map(v => ({
      name: v.name,
      totalQty: v.totalQty,
      orderCount: v.orderIndices.size,
    }))
    .sort((a, b) => {
      if (b.totalQty !== a.totalQty) return b.totalQty - a.totalQty
      return a.name.localeCompare(b.name)
    })

  return {
    items,
    totalUnits,
    totalOrders: orders.length,
  }
}

/**
 * Formats aggregated meal demand as a clean checklist for kitchen / WhatsApp sharing.
 */
export function formatPrepDemandForClipboard(
  summary: PrepDemandSummary,
  extra?: { pickupCount?: number; deliveryCount?: number }
): string {
  const header = `Smokey Hut Kitchen Pack-Out Tally (${summary.totalOrders} orders • ${summary.totalUnits} units)`
  const splitParts: string[] = []
  if (typeof extra?.deliveryCount === 'number' && extra.deliveryCount > 0) {
    splitParts.push(`${extra.deliveryCount} Door Delivery`)
  }
  if (typeof extra?.pickupCount === 'number' && extra.pickupCount > 0) {
    splitParts.push(`${extra.pickupCount} Store Pickup`)
  }
  const splitLine = splitParts.length > 0 ? `Split: ${splitParts.join(' | ')}` : ''
  const lines = summary.items.map(item => `• ${item.totalQty}x ${item.name} (${item.orderCount} orders)`)

  return [header, splitLine, '', ...lines].filter((line, idx, arr) => {
    if (line !== '') return true
    return idx > 0 && arr[idx - 1] !== ''
  }).join('\n')
}
