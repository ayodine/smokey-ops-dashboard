import { supabase } from '@/lib/supabase'
import { isStorePickupOrder } from '@/lib/orderCanonical'
import { resolveQueryIsoBounds } from '@/lib/dateFilterUtils'
import type {
  AuthoritativeOrder,
  OrderCursor,
  PaginatedResult,
  LogisticsQueueFilters,
  WebsiteOrdersFilters,
  PackagingQueueFilters,
  WebsiteOrdersKPISummary,
  ServerPaginatedResult,
  OrderTrafficSourceFilter
} from './OrderTypes'

const ORDER_SELECT_COLUMNS = [
  'id',
  'customer_id',
  'store_id',
  'customer_name',
  'customer_phone',
  'customer_email',
  'delivery_address',
  'delivery_zone',
  'total',
  'delivery_fee',
  'base_delivery_fee',
  'status',
  'payment_method',
  'payment_channel',
  'paid_at',
  'paystack_ref',
  'notes',
  'channel',
  'traffic_source',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'ad_click_id',
  'created_at',
  'updated_at',
  'deleted_at',
  'scheduled_delivery_date',
  'delivery_status',
  'delivery_rescheduled_at',
  'delivery_rescheduled_by',
  'rider_name',
  'rider_id',
  'rider_type',
  'third_party_provider',
  'booked_fee',
  'fee_evidence_path',
  'fee_verify_status',
  'external_rider_status',
  'external_rider_transferred_at',
  'external_rider_transferred_by',
  'external_rider_transfer_reason',
  'external_rider_name',
  'external_rider_phone',
  'external_rider_company',
  'external_rider_handover_staff',
  'external_rider_collected_at',
  'external_rider_payout_amount',
  'external_rider_payout_method',
  'external_rider_payout_status',
  'external_rider_payout_ref',
  'external_rider_payout_proof_path',
  'external_rider_paid_at',
  'external_rider_paid_by',
  'packaging_status',
  'packaged_at',
  'packaged_by',
  'pickup_at',
  'delivered_at',
  'order_items(id, order_id, product_id, name, qty, price, is_preorder, preorder_release_date)'
].join(',')

const DAILY_SALES_ORDER_COLUMNS = [
  'id',
  'created_at',
  'paid_at',
  'status',
  'channel',
  'traffic_source',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'ad_click_id',
  'total',
  'delivery_fee',
  'payment_method',
  'notes',
  'order_items(id, order_id, product_id, name, qty, price)'
].join(',')

const WEBSITE_ORDERS_SORT_COLUMN_MAP: Record<string, string> = {
  created_at: 'created_at',
  order_ref: 'id',
  customer: 'customer_name',
  traffic_source: 'traffic_source',
  address: 'delivery_address',
  amount: 'total',
  payment: 'paid_at',
  status: 'delivery_status',
  rider: 'rider_name',
}

function applyTrafficSourceFilter<TQuery extends { or: (filters: string) => TQuery }>(
  query: TQuery,
  trafficSource?: OrderTrafficSourceFilter
): TQuery {
  if (!trafficSource || trafficSource === 'all') return query

  // Precedence mirrors parseOrderAttribution(): traffic_source -> utm_source -> [Source:] -> [via ...]
  switch (trafficSource) {
    case 'instagram':
      return query.or(
        'traffic_source.ilike.%instagram%,and(traffic_source.is.null,utm_source.in.(instagram,ig)),and(traffic_source.is.null,utm_source.is.null,notes.ilike.%[Source: Instagram%)'
      )
    case 'instagram_ad':
      return query.or(
        'traffic_source.ilike.%instagram ad%,and(traffic_source.is.null,utm_source.in.(instagram,ig),utm_medium.ilike.%paid%),and(traffic_source.is.null,utm_source.is.null,notes.ilike.%[Source: Instagram Ad%)'
      )
    case 'instagram_link':
      return query.or(
        'traffic_source.ilike.%instagram link%,and(traffic_source.ilike.%instagram%,traffic_source.not.ilike.%ad%),and(traffic_source.is.null,utm_source.is.null,notes.ilike.%[Source: Instagram Link%)'
      )
    case 'facebook':
      return query.or(
        'traffic_source.ilike.%facebook%,and(traffic_source.is.null,utm_source.in.(facebook,fb)),and(traffic_source.is.null,utm_source.is.null,notes.ilike.%[Source: Facebook%)'
      )
    case 'facebook_ad':
      return query.or(
        'traffic_source.ilike.%facebook ad%,and(traffic_source.is.null,utm_source.in.(facebook,fb),utm_medium.ilike.%paid%),and(traffic_source.is.null,utm_source.is.null,notes.ilike.%[Source: Facebook Ad%)'
      )
    case 'facebook_organic':
      return query.or(
        'and(traffic_source.ilike.%facebook%,traffic_source.not.ilike.%ad%),and(traffic_source.is.null,utm_source.is.null,notes.ilike.%[Source: Facebook |%),and(traffic_source.is.null,utm_source.is.null,notes.ilike.%[Source: Facebook]%)'
      )
    case 'whatsapp':
      return query.or(
        'traffic_source.ilike.%whatsapp%,and(traffic_source.is.null,utm_source.in.(whatsapp,wa)),and(traffic_source.is.null,utm_source.is.null,notes.ilike.%[Source: WhatsApp%),and(traffic_source.is.null,utm_source.is.null,notes.not.ilike.%[Source:%,notes.ilike.%[via WhatsApp%)'
      )
    case 'google':
      return query.or(
        'traffic_source.ilike.%google%,and(traffic_source.is.null,utm_source.ilike.%google%),and(traffic_source.is.null,utm_source.is.null,notes.ilike.%[Source: Google%)'
      )
    case 'snapchat_ad':
      return query.or(
        'traffic_source.ilike.%snap%,and(traffic_source.is.null,utm_source.ilike.%snap%),and(traffic_source.is.null,utm_source.is.null,notes.ilike.%[Source: Snap%)'
      )
    case 'walkin_pos':
      return query.or('traffic_source.ilike.%walk-in pos%,channel.ilike.%pos%,notes.ilike.%[via Walk-in POS]%')
    case 'direct':
      return query.or(
        'traffic_source.in.(Direct,"Website Storefront",storefront,website),and(traffic_source.is.null,utm_source.is.null,notes.is.null),and(traffic_source.is.null,utm_source.is.null,notes.not.ilike.%[Source:%,notes.not.ilike.%[via Walk-in POS]%,notes.not.ilike.%[via WhatsApp%)'
      )
    default:
      return query
  }
}

/**
 * OrderQueries
 * Screen-specific server-side queries with selective field projection and keyset/cursor pagination.
 */
export class OrderQueries {
  /**
   * Screen Query: Logistics Dispatch Board
   * Retrieves active or historical logistics deliveries.
   */
  static async getLogisticsQueue(
    filters?: LogisticsQueueFilters,
    cursor?: OrderCursor,
    limit = 50
  ): Promise<PaginatedResult<AuthoritativeOrder>> {
    try {
      let query = supabase
        .from('orders')
        .select(ORDER_SELECT_COLUMNS)
        .is('deleted_at', null)
        .neq('status', 'cancelled')
        .neq('status', 'refunded')
        .neq('status', 'pending_payment')

      // 1. Exclude Store Pickup & External Third Party orders from Dispatch Board queries (preserving NULL columns)
      query = query
        .or('delivery_zone.is.null,delivery_zone.not.ilike.%pickup%')
        .or('delivery_address.is.null,delivery_address.not.ilike.%pickup%')
        .or('delivery_address.is.null,delivery_address.not.ilike.%counter%')
        .or('delivery_status.is.null,delivery_status.not.in.("Ready for Pickup",ready_for_pickup,Collected,collected,"External Rider Pickup")')
        .or('rider_type.is.null,rider_type.neq.external_third_party')

      // 2. Status/Tab Filter
      if (filters?.tab === 'delivered') {
        query = query.eq('delivery_status', 'Delivered')
      } else if (filters?.tab === 'in_transit') {
        query = query.in('delivery_status', ['In Transit', 'in_transit', 'out_for_delivery'])
      } else if (filters?.tab === 'assigned') {
        query = query
          .in('delivery_status', ['Assigned', 'assigned'])
          .not('rider_name', 'is', null)
          .neq('rider_name', 'Unassigned')
      } else if (filters?.tab === 'unassigned') {
        query = query
          .neq('delivery_status', 'Delivered')
          .or('delivery_status.in.("Ready for Dispatch",pending,assigned),rider_name.is.null,rider_name.eq.Unassigned')
      } else {
        // Default / Search mode on Dispatch Board: only show orders that are packaged or already in dispatch/delivery
        query = query.or('packaging_status.in.(packaged,dispatched),delivery_status.in.("Ready for Dispatch",Assigned,assigned,"In Transit",in_transit,out_for_delivery,Delivered,delivered)')
      }

      // 2. Search filter
      const q = filters?.search?.trim()
      if (q) {
        query = query.or(
          `customer_name.ilike.%${q}%,customer_phone.ilike.%${q}%,delivery_address.ilike.%${q}%,id.ilike.%${q}%,notes.ilike.%${q}%,rider_name.ilike.%${q}%`
        )
      }

      // 3. Date range filter (local timezone converted to UTC ISO)
      const { fromIso, toIso } = resolveQueryIsoBounds(filters?.dateRange)
      if (fromIso) {
        query = query.gte('created_at', fromIso)
      }
      if (toIso) {
        query = query.lte('created_at', toIso)
      }

      // 4. Keyset Cursor: (created_at, id) < (cursor.createdAt, cursor.id)
      if (cursor?.createdAt && cursor?.id) {
        query = query.or(
          `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`
        )
      }

      // 5. Stable keyset ordering
      query = query
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(limit + 1)

      const { data, error } = await query
      if (error) {
        console.error('[OrderQueries.getLogisticsQueue] Query error:', error.message)
        return { items: [], nextCursor: null, hasMore: false }
      }

      const rawItems = (data || []) as unknown as AuthoritativeOrder[]
      const hasMore = rawItems.length > limit
      const sliced = hasMore ? rawItems.slice(0, limit) : rawItems
      const items = sliced.filter(o => !isStorePickupOrder(o) && o.rider_type !== 'external_third_party')
      const lastItem = sliced[sliced.length - 1]
      const nextCursor: OrderCursor | null = hasMore && lastItem ? {
        createdAt: lastItem.created_at,
        id: lastItem.id
      } : null

      return { items, nextCursor, hasMore }
    } catch (err) {
      console.error('[OrderQueries.getLogisticsQueue] Exception:', err)
      return { items: [], nextCursor: null, hasMore: false }
    }
  }

  /**
   * Screen Query: Packaging Execution Queue
   * Retrieves orders awaiting packaging or in packaging.
   */
  static async getPackagingQueue(
    filters?: PackagingQueueFilters,
    cursor?: OrderCursor,
    limit = 50
  ): Promise<PaginatedResult<AuthoritativeOrder>> {
    try {
      let query = supabase
        .from('orders')
        .select(ORDER_SELECT_COLUMNS)
        .is('deleted_at', null)
        .neq('status', 'cancelled')
        .neq('status', 'refunded')
        .neq('status', 'pending_payment')

      if (filters?.tab === 'history') {
        query = query.in('packaging_status', ['packaged', 'dispatched'])
      } else if (filters?.tab !== 'all') {
        query = query
          .neq('status', 'delivered')
          .is('packaged_at', null)
          .in('packaging_status', ['ready_for_fulfillment', 'in_packaging'])
      }

      const q = filters?.search?.trim()
      if (q) {
        query = query.or(
          `customer_name.ilike.%${q}%,customer_phone.ilike.%${q}%,delivery_address.ilike.%${q}%,id.ilike.%${q}%,notes.ilike.%${q}%`
        )
      }

      if (cursor?.createdAt && cursor?.id) {
        query = query.or(
          `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`
        )
      }

      query = query
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(limit + 1)

      const { data, error } = await query
      if (error) {
        console.error('[OrderQueries.getPackagingQueue] Query error:', error.message)
        return { items: [], nextCursor: null, hasMore: false }
      }

      const rawItems = (data || []) as unknown as AuthoritativeOrder[]
      const hasMore = rawItems.length > limit
      const items = hasMore ? rawItems.slice(0, limit) : rawItems
      const lastItem = items[items.length - 1]
      const nextCursor: OrderCursor | null = hasMore && lastItem ? {
        createdAt: lastItem.created_at,
        id: lastItem.id
      } : null

      return { items, nextCursor, hasMore }
    } catch (err) {
      console.error('[OrderQueries.getPackagingQueue] Exception:', err)
      return { items: [], nextCursor: null, hasMore: false }
    }
  }

  /**
   * Screen Query: Website Orders / Sales
   * Server-side filtering and keyset pagination.
   */
  static async getWebsiteOrders(
    filters?: WebsiteOrdersFilters,
    cursor?: OrderCursor,
    limit = 50
  ): Promise<PaginatedResult<AuthoritativeOrder>> {
    try {
      let query = supabase
        .from('orders')
        .select(ORDER_SELECT_COLUMNS)
        .is('deleted_at', null)
        .neq('status', 'cancelled')
        .neq('status', 'refunded')
        .neq('status', 'pending_payment')

      // STRICT USER INVARIANT: Only confirmed orders with paid_at or paid status are visible
      query = query.or('paid_at.not.is.null,status.in.(processing,delivered)')

      // 1. Tab filtering
      if (filters?.tab === 'walkin_pos') {
        query = query.or('traffic_source.ilike.%walk-in pos%,channel.ilike.%walk%,channel.ilike.%pos%,notes.ilike.%[via Walk-in POS]%')
      } else if (filters?.tab === 'intake') {
        query = query.in('packaging_status', ['ready_for_fulfillment'])
      } else if (filters?.tab === 'packaging') {
        query = query.in('packaging_status', ['in_packaging'])
      } else if (filters?.tab === 'transit') {
        query = query.or('delivery_status.ilike.%transit%,delivery_status.ilike.%out_for_delivery%')
      } else if (filters?.tab === 'delivered') {
        query = query.ilike('delivery_status', '%deliver%')
      }

      // 2. Traffic source filtering
      if (filters?.trafficSource && filters.trafficSource !== 'all') {
        query = applyTrafficSourceFilter(query, filters.trafficSource)
      }

      // 3. Search
      const q = filters?.search?.trim()
      if (q) {
        query = query.or(
          `customer_name.ilike.%${q}%,customer_phone.ilike.%${q}%,delivery_address.ilike.%${q}%,id.ilike.%${q}%,notes.ilike.%${q}%,rider_name.ilike.%${q}%`
        )
      }

      // 4. Date range (local timezone converted to UTC ISO)
      const { fromIso, toIso } = resolveQueryIsoBounds(filters?.dateRange)
      if (fromIso) {
        query = query.gte('created_at', fromIso)
      }
      if (toIso) {
        query = query.lte('created_at', toIso)
      }

      // 4. Cursor
      if (cursor?.createdAt && cursor?.id) {
        query = query.or(
          `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`
        )
      }

      query = query
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(limit + 1)

      const { data, error } = await query
      if (error) {
        console.error('[OrderQueries.getWebsiteOrders] Query error:', error.message)
        return { items: [], nextCursor: null, hasMore: false }
      }

      const rawItems = (data || []) as unknown as AuthoritativeOrder[]
      const hasMore = rawItems.length > limit
      const items = hasMore ? rawItems.slice(0, limit) : rawItems
      const lastItem = items[items.length - 1]
      const nextCursor: OrderCursor | null = hasMore && lastItem ? {
        createdAt: lastItem.created_at,
        id: lastItem.id
      } : null

      return { items, nextCursor, hasMore }
    } catch (err) {
      console.error('[OrderQueries.getWebsiteOrders] Exception:', err)
      return { items: [], nextCursor: null, hasMore: false }
    }
  }

  /**
   * Authoritative KPI Aggregates for Website Orders Page
   */
  static async getWebsiteOrdersKPIs(dateRange?: { from?: string; to?: string; fromIso?: string; toIso?: string }): Promise<WebsiteOrdersKPISummary> {
    try {
      const { fromIso, toIso } = resolveQueryIsoBounds(dateRange)
      const p_from = fromIso ?? null
      const p_to = toIso ?? null

      const { data, error } = await supabase.rpc('get_website_orders_kpis', {
        p_from,
        p_to
      })

      if (!error && data && typeof data === 'object') {
        return {
          total_orders: Number(data.total_orders) || 0,
          total_revenue: Number(data.total_revenue) || 0,
          walkin_count: Number(data.walkin_count) || 0,
          intake_count: Number(data.intake_count) || 0,
          packaging_count: Number(data.packaging_count) || 0,
          transit_count: Number(data.transit_count) || 0,
          delivered_count: Number(data.delivered_count) || 0
        }
      }

      // Resilient fallback using existing get_orders_status_counts and get_overview_kpis RPCs
      const [overviewRes, statusRes] = await Promise.all([
        supabase.rpc('get_overview_kpis', { p_start: p_from }),
        supabase.rpc('get_orders_status_counts', { p_start: p_from, p_end: p_to })
      ])

      const totalOrders = Number(statusRes.data?.all) || Number(overviewRes.data?.order_count) || 0
      const totalRevenue = Number(overviewRes.data?.revenue) || 0
      const deliveredCount = Number(statusRes.data?.delivered) || 0
      const processingCount = Number(statusRes.data?.processing) || 0

      return {
        total_orders: totalOrders,
        total_revenue: totalRevenue,
        walkin_count: 0,
        intake_count: processingCount,
        packaging_count: 0,
        transit_count: Number(statusRes.data?.shipped) || 0,
        delivered_count: deliveredCount
      }
    } catch (err) {
      console.warn('[OrderQueries.getWebsiteOrdersKPIs] Fallback to zero metrics:', err)
      return {
        total_orders: 0,
        total_revenue: 0,
        walkin_count: 0,
        intake_count: 0,
        packaging_count: 0,
        transit_count: 0,
        delivered_count: 0
      }
    }
  }

  /**
   * Server-Side Paginated Query for Website Orders Page
   * Supports unlimited pages with exact counts ({ count: 'exact' })
   */
  static async getWebsiteOrdersPage(params: {
    tab?: string
    search?: string
    trafficSource?: OrderTrafficSourceFilter
    dateRange?: { from?: string; to?: string; fromIso?: string; toIso?: string }
    sortBy?: string
    sortDirection?: 'asc' | 'desc'
    page?: number
    limit?: number
  }): Promise<ServerPaginatedResult<AuthoritativeOrder>> {
    const page = Math.max(1, params.page || 1)
    const limit = Math.max(1, params.limit || 50)
    const fromIdx = (page - 1) * limit
    const toIdx = fromIdx + limit - 1

    try {
      let query = supabase
        .from('orders')
        .select(ORDER_SELECT_COLUMNS, { count: 'exact' })
        .is('deleted_at', null)
        .neq('status', 'cancelled')
        .neq('status', 'refunded')
        .neq('status', 'pending_payment')

      // STRICT USER INVARIANT: Only confirmed orders with paid_at or paid status are visible
      query = query.or('paid_at.not.is.null,status.in.(processing,delivered)')

      // 1. Tab filtering
      if (params.tab === 'walkin_pos') {
        query = query.or('traffic_source.ilike.%walk-in pos%,channel.ilike.%walk%,channel.ilike.%pos%,notes.ilike.%[via Walk-in POS]%')
      } else if (params.tab === 'intake') {
        query = query.in('packaging_status', ['ready_for_fulfillment'])
      } else if (params.tab === 'packaging') {
        query = query.in('packaging_status', ['in_packaging'])
      } else if (params.tab === 'transit') {
        query = query.or('delivery_status.ilike.%transit%,delivery_status.ilike.%out_for_delivery%')
      } else if (params.tab === 'delivered') {
        query = query.ilike('delivery_status', '%deliver%')
      }

      // 2. Traffic Source filtering
      if (params.trafficSource && params.trafficSource !== 'all') {
        query = applyTrafficSourceFilter(query, params.trafficSource)
      }

      // 3. Search
      const q = params.search?.trim().replace(/[,()]/g, '')
      if (q) {
        query = query.or(
          `customer_name.ilike.%${q}%,customer_phone.ilike.%${q}%,delivery_address.ilike.%${q}%,id.ilike.%${q}%,notes.ilike.%${q}%,rider_name.ilike.%${q}%`
        )
      }

      // 4. Date range (local timezone converted to UTC ISO)
      const { fromIso, toIso } = resolveQueryIsoBounds(params.dateRange)
      if (fromIso) {
        query = query.gte('created_at', fromIso)
      }
      if (toIso) {
        query = query.lte('created_at', toIso)
      }

      // 5. Authoritative full-DB ordering + stable range
      const ascending = params.sortDirection === 'asc'
      const dbSortCol = (params.sortBy && WEBSITE_ORDERS_SORT_COLUMN_MAP[params.sortBy]) || 'created_at'
      query = query.order(dbSortCol, { ascending, nullsFirst: false })
      if (dbSortCol !== 'id') {
        query = query.order('id', { ascending })
      }
      query = query.range(fromIdx, toIdx)

      const { data, count, error } = await query
      if (error) {
        console.error('[OrderQueries.getWebsiteOrdersPage] Query error:', error.message)
        return { items: [], totalCount: 0, page, totalPages: 1 }
      }

      const items = (data || []) as unknown as AuthoritativeOrder[]
      const totalCount = count !== null && count !== undefined ? count : items.length
      const totalPages = Math.max(1, Math.ceil(totalCount / limit))

      return { items, totalCount, page, totalPages }
    } catch (err) {
      console.error('[OrderQueries.getWebsiteOrdersPage] Exception:', err)
      return { items: [], totalCount: 0, page, totalPages: 1 }
    }
  }

  /**
   * Fetches all paid orders within an optional date window (1,000-row chunks) for Daily Sales breakdown.
   */
  static async getDailySalesOrders(dateRange?: {
    from?: string
    to?: string
    fromIso?: string
    toIso?: string
  }): Promise<AuthoritativeOrder[]> {
    const pageSize = 1000
    const maxRows = 20000
    const { fromIso, toIso } = resolveQueryIsoBounds(dateRange)
    const allItems: AuthoritativeOrder[] = []

    try {
      for (let from = 0; from < maxRows; from += pageSize) {
        const to = from + pageSize - 1
        let query = supabase
          .from('orders')
          .select(DAILY_SALES_ORDER_COLUMNS)
          .is('deleted_at', null)
          .neq('status', 'cancelled')
          .neq('status', 'refunded')
          .neq('status', 'pending_payment')
          .or('paid_at.not.is.null,status.in.(processing,delivered)')

        if (fromIso) {
          query = query.gte('created_at', fromIso)
        }
        if (toIso) {
          query = query.lte('created_at', toIso)
        }

        const { data, error } = await query
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to)

        if (error) {
          console.error('[OrderQueries.getDailySalesOrders] Query error:', error.message)
          break
        }

        const pageItems = (data || []) as unknown as AuthoritativeOrder[]
        allItems.push(...pageItems)
        if (pageItems.length < pageSize) {
          break
        }
      }
      return allItems
    } catch (err) {
      console.error('[OrderQueries.getDailySalesOrders] Exception:', err)
      return allItems
    }
  }

  /**
   * Server-Side Paginated Query for Delivered Logistics Orders
   */
  static async getDeliveredOrdersPage(params: {
    search?: string
    dateRange?: { from?: string; to?: string; fromIso?: string; toIso?: string }
    page?: number
    limit?: number
  }): Promise<ServerPaginatedResult<AuthoritativeOrder>> {
    const page = Math.max(1, params.page || 1)
    const limit = Math.max(1, params.limit || 50)
    const fromIdx = (page - 1) * limit
    const toIdx = fromIdx + limit - 1

    try {
      let query = supabase
        .from('orders')
        .select(ORDER_SELECT_COLUMNS, { count: 'exact' })
        .is('deleted_at', null)
        .neq('status', 'cancelled')
        .neq('status', 'refunded')
        .neq('status', 'pending_payment')
        .ilike('delivery_status', '%deliver%')
        .or('delivery_zone.is.null,delivery_zone.not.ilike.%pickup%')
        .or('delivery_address.is.null,delivery_address.not.ilike.%pickup%')
        .or('delivery_address.is.null,delivery_address.not.ilike.%counter%')

      const q = params.search?.trim().replace(/[,()]/g, '')
      if (q) {
        query = query.or(
          `customer_name.ilike.%${q}%,customer_phone.ilike.%${q}%,delivery_address.ilike.%${q}%,id.ilike.%${q}%,notes.ilike.%${q}%,rider_name.ilike.%${q}%`
        )
      }

      const { fromIso, toIso } = resolveQueryIsoBounds(params.dateRange)
      if (fromIso) {
        query = query.gte('created_at', fromIso)
      }
      if (toIso) {
        query = query.lte('created_at', toIso)
      }

      query = query
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(fromIdx, toIdx)

      const { data, count, error } = await query
      if (error) {
        console.error('[OrderQueries.getDeliveredOrdersPage] Query error:', error.message)
        return { items: [], totalCount: 0, page, totalPages: 1 }
      }

      const rawItems = (data || []) as unknown as AuthoritativeOrder[]
      const items = rawItems.filter(o => !isStorePickupOrder(o) && o.rider_type !== 'external_third_party')
      const totalCount = count !== null && count !== undefined ? count : items.length
      const totalPages = Math.max(1, Math.ceil(totalCount / limit))

      return { items, totalCount, page, totalPages }
    } catch (err) {
      console.error('[OrderQueries.getDeliveredOrdersPage] Exception:', err)
      return { items: [], totalCount: 0, page, totalPages: 1 }
    }
  }

  /**
   * Server-Side Paginated Query for Packaged Kitchen History
   */
  static async getPackagedOrdersPage(params: {
    search?: string
    page?: number
    limit?: number
    dateRange?: { from?: string; to?: string; fromIso?: string; toIso?: string }
  }): Promise<ServerPaginatedResult<AuthoritativeOrder>> {
    const page = Math.max(1, params.page || 1)
    const limit = Math.max(1, params.limit || 50)
    const fromIdx = (page - 1) * limit
    const toIdx = fromIdx + limit - 1

    try {
      let query = supabase
        .from('orders')
        .select(ORDER_SELECT_COLUMNS, { count: 'exact' })
        .is('deleted_at', null)
        .neq('status', 'cancelled')
        .neq('status', 'refunded')
        .neq('status', 'pending_payment')
        .in('packaging_status', ['packaged', 'dispatched'])

      const q = params.search?.trim().replace(/[,()]/g, '')
      if (q) {
        query = query.or(
          `customer_name.ilike.%${q}%,customer_phone.ilike.%${q}%,delivery_address.ilike.%${q}%,id.ilike.%${q}%,notes.ilike.%${q}%`
        )
      }

      const { fromIso, toIso } = resolveQueryIsoBounds(params.dateRange)
      if (fromIso) {
        query = query.gte('created_at', fromIso)
      }
      if (toIso) {
        query = query.lte('created_at', toIso)
      }

      query = query
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(fromIdx, toIdx)

      const { data, count, error } = await query
      if (error) {
        console.error('[OrderQueries.getPackagedOrdersPage] Query error:', error.message)
        return { items: [], totalCount: 0, page, totalPages: 1 }
      }

      const items = (data || []) as unknown as AuthoritativeOrder[]
      const totalCount = count !== null && count !== undefined ? count : items.length
      const totalPages = Math.max(1, Math.ceil(totalCount / limit))

      return { items, totalCount, page, totalPages }
    } catch (err) {
      console.error('[OrderQueries.getPackagedOrdersPage] Exception:', err)
      return { items: [], totalCount: 0, page, totalPages: 1 }
    }
  }

  /**
   * Screen Query: Store Pickup Counter
   * Retrieves orders designated for store pickup.
   */
  static async getStorePickups(
    cursor?: OrderCursor,
    limit = 50
  ): Promise<PaginatedResult<AuthoritativeOrder>> {
    try {
      let query = supabase
        .from('orders')
        .select(ORDER_SELECT_COLUMNS)
        .is('deleted_at', null)
        .neq('status', 'cancelled')
        .neq('status', 'refunded')
        .or('delivery_zone.eq.Store Pickup,delivery_address.ilike.%store pickup%')

      if (cursor?.createdAt && cursor?.id) {
        query = query.or(
          `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`
        )
      }

      query = query
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(limit + 1)

      const { data, error } = await query
      if (error) {
        console.error('[OrderQueries.getStorePickups] Query error:', error.message)
        return { items: [], nextCursor: null, hasMore: false }
      }

      const rawItems = (data || []) as unknown as AuthoritativeOrder[]
      const hasMore = rawItems.length > limit
      const items = hasMore ? rawItems.slice(0, limit) : rawItems
      const lastItem = items[items.length - 1]
      const nextCursor: OrderCursor | null = hasMore && lastItem ? {
        createdAt: lastItem.created_at,
        id: lastItem.id
      } : null

      return { items, nextCursor, hasMore }
    } catch (err) {
      console.error('[OrderQueries.getStorePickups] Exception:', err)
      return { items: [], nextCursor: null, hasMore: false }
    }
  }

  /**
   * Screen Query: Complete Store Pickup Counter History & Audit
   * Fetches all active and completed store pickup orders directly from Postgres
   * in 500-row pages without global 1,000-order queue truncation.
   */
  static async getAllStorePickups(): Promise<AuthoritativeOrder[]> {
    const pageSize = 500
    const maxRows = 5000
    const allItems: AuthoritativeOrder[] = []

    try {
      for (let from = 0; from < maxRows; from += pageSize) {
        const to = from + pageSize - 1
        const { data, error } = await supabase
          .from('orders')
          .select(ORDER_SELECT_COLUMNS)
          .is('deleted_at', null)
          .neq('status', 'pending_payment')
          .neq('status', 'cancelled')
          .neq('status', 'refunded')
          .or('delivery_zone.ilike.%pickup%,delivery_address.ilike.%pickup%,delivery_status.eq.Ready for Pickup,delivery_status.eq.Collected,channel.eq.Walk-in POS')
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to)

        if (error) {
          console.error('[OrderQueries.getAllStorePickups] Query error:', error.message)
          break
        }

        const pageItems = (data || []) as unknown as AuthoritativeOrder[]
        allItems.push(...pageItems)
        if (pageItems.length < pageSize) {
          break
        }
      }
      return allItems
    } catch (err) {
      console.error('[OrderQueries.getAllStorePickups] Exception:', err)
      return allItems
    }
  }

  /**
   * Screen Query: Third Party Delivery & Invoice Audit
   * Fetches all historical and active third-party courier orders directly from Postgres
   * in 500-row pages without fresh-start cutoff or global queue truncation.
   */
  static async getThirdPartyDeliveries(): Promise<AuthoritativeOrder[]> {
    const pageSize = 500
    const maxRows = 5000
    const allItems: AuthoritativeOrder[] = []

    try {
      for (let from = 0; from < maxRows; from += pageSize) {
        const to = from + pageSize - 1
        const { data, error } = await supabase
          .from('orders')
          .select(ORDER_SELECT_COLUMNS)
          .is('deleted_at', null)
          .neq('status', 'cancelled')
          .neq('status', 'refunded')
          .neq('status', 'pending_payment')
          .or('rider_type.eq.third_party,third_party_provider.not.is.null,booked_fee.not.is.null')
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to)

        if (error) {
          console.error('[OrderQueries.getThirdPartyDeliveries] Query error:', error.message)
          break
        }

        const pageItems = ((data || []) as unknown as AuthoritativeOrder[])
          .filter(o => o.rider_type !== 'external_third_party')
        allItems.push(...pageItems)
        if ((data || []).length < pageSize) {
          break
        }
      }
      return allItems
    } catch (err) {
      console.error('[OrderQueries.getThirdPartyDeliveries] Exception:', err)
      return allItems
    }
  }

  /**
   * Screen Query: External Third Party (Customer's Own Rider & Fee Payouts)
   * Fetches all orders transferred to external_third_party directly from Postgres.
   */
  static async getExternalThirdPartyOrders(): Promise<AuthoritativeOrder[]> {
    const pageSize = 500
    const maxRows = 5000
    const allItems: AuthoritativeOrder[] = []

    try {
      for (let from = 0; from < maxRows; from += pageSize) {
        const to = from + pageSize - 1
        const { data, error } = await supabase
          .from('orders')
          .select(ORDER_SELECT_COLUMNS)
          .is('deleted_at', null)
          .neq('status', 'cancelled')
          .neq('status', 'refunded')
          .neq('status', 'pending_payment')
          .eq('rider_type', 'external_third_party')
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to)

        if (error) {
          console.error('[OrderQueries.getExternalThirdPartyOrders] Query error:', error.message)
          break
        }

        const pageItems = (data || []) as unknown as AuthoritativeOrder[]
        allItems.push(...pageItems)
        if (pageItems.length < pageSize) {
          break
        }
      }
      return allItems
    } catch (err) {
      console.error('[OrderQueries.getExternalThirdPartyOrders] Exception:', err)
      return allItems
    }
  }
}
