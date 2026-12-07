import React, { useCallback, useEffect, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Award,
  Crown,
  Download,
  Mail,
  MailWarning,
  MessageSquare,
  Search,
  ShoppingBag,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react'
import { PageHeader } from '@/components/ui/PageHeader'
import { MetricCard } from '@/components/ui/MetricCard'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Dialog } from '@/components/ui/Dialog'
import { KumoTabs } from '@/components/ui/KumoTabs'
import { DateRangePicker, type DateRange } from '@/components/ui/DateRangePicker'
import { supabase } from '@/lib/supabase'
import { cn, formatNaira } from '@/lib/utils'
import { useSmokeyOps } from '@/context/SmokeyOpsContext'
import {
  CUSTOMER_TIER_TIMEFRAMES,
  buildCustomersCsv,
  computePercentChange,
  formatWhatsAppPhone,
  getMtdDatePeriods,
  getTierBadgeStyle,
  type CustomerGroupTier,
  type CustomerGroupTimeframe,
} from '@/lib/customerCampaigns'
import {
  CustomerProfileModal,
  type CustomerDirectoryRow,
} from './components/CustomerProfileModal'
import { CustomerCampaignsTab } from './components/CustomerCampaignsTab'

interface CustomersKpisResponse {
  totalCustomers: number
  totalSpent: number
  totalOrders: number
  newCustomers: number
  returningCustomers: number
  noEmailCount: number
}

interface GroupCountsResponse {
  vip_count: number
  standard_count: number
  regular_count: number
}

type SortKey = 'name' | 'email' | 'phone' | 'orders' | 'totalSpent' | 'lastOrder'

const PAGE_SIZE = 20

export const CustomersPage: React.FC = () => {
  const { hasPermission, showToast } = useSmokeyOps()

  const canManage = hasPermission('perm_customers_manage')
  const canDelete = hasPermission('perm_customers_delete')

  const [activeTab, setActiveTab] = useState<'directory' | 'tiers' | 'campaigns'>('directory')
  const [dateRange, setDateRange] = useState<DateRange>({ start: null, end: null, presetKey: 'all' })

  const [kpis, setKpis] = useState<CustomersKpisResponse>({
    totalCustomers: 0,
    totalSpent: 0,
    totalOrders: 0,
    newCustomers: 0,
    returningCustomers: 0,
    noEmailCount: 0,
  })
  const [mtdCompare, setMtdCompare] = useState<{
    totalCustomers: ReturnType<typeof computePercentChange>
    totalSpent: ReturnType<typeof computePercentChange>
    totalOrders: ReturnType<typeof computePercentChange>
    newCustomers: ReturnType<typeof computePercentChange>
  } | null>(null)

  const [tierTimeframe, setTierTimeframe] = useState<CustomerGroupTimeframe>('all_time')
  const [groupFilter, setGroupFilter] = useState<'all' | CustomerGroupTier>('all')
  const [groupCounts, setGroupCounts] = useState<GroupCountsResponse>({
    vip_count: 0,
    standard_count: 0,
    regular_count: 0,
  })

  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('lastOrder')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [page, setPage] = useState(0)

  const [customers, setCustomers] = useState<CustomerDirectoryRow[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [loadingDirectory, setLoadingDirectory] = useState(false)
  const [exportingCsv, setExportingCsv] = useState(false)

  const [selectedCustomer, setSelectedCustomer] = useState<{
    row: CustomerDirectoryRow
    initialTab: 'orders' | 'email'
  } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<CustomerDirectoryRow | null>(null)
  const [deletingCustomer, setDeletingCustomer] = useState(false)
  const [campaignPresetAudience, setCampaignPresetAudience] = useState<string>('all')

  // Debounce search query
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim())
      setPage(0)
    }, 280)
    return () => window.clearTimeout(timer)
  }, [search])

  const loadKpisAndGroups = useCallback(
    async (range: DateRange, timeframe: CustomerGroupTimeframe) => {
      try {
        const startIso = range.start ? range.start.toISOString() : null
        const endIso = range.end ? range.end.toISOString() : null

        const [kpiRes, groupRes] = await Promise.all([
          supabase.rpc('get_customers_kpis', { p_start: startIso, p_end: endIso }),
          supabase.rpc('get_customer_group_counts', { p_group_timeframe: timeframe }),
        ])

        if (kpiRes.error) throw kpiRes.error
        if (kpiRes.data) {
          setKpis(kpiRes.data as CustomersKpisResponse)
        }

        if (groupRes.error) throw groupRes.error
        const groupRows = (groupRes.data as GroupCountsResponse[]) || []
        if (groupRows[0]) {
          setGroupCounts({
            vip_count: Number(groupRows[0].vip_count || 0),
            standard_count: Number(groupRows[0].standard_count || 0),
            regular_count: Number(groupRows[0].regular_count || 0),
          })
        }

        if (!startIso && !endIso) {
          const mtd = getMtdDatePeriods()
          const [currMtdRes, prevMtdRes] = await Promise.all([
            supabase.rpc('get_customers_kpis', {
              p_start: mtd.currentStartIso,
              p_end: mtd.currentEndIso,
            }),
            supabase.rpc('get_customers_kpis', {
              p_start: mtd.previousStartIso,
              p_end: mtd.previousEndIso,
            }),
          ])
          if (!currMtdRes.error && !prevMtdRes.error && currMtdRes.data && prevMtdRes.data) {
            const c = currMtdRes.data as CustomersKpisResponse
            const p = prevMtdRes.data as CustomersKpisResponse
            setMtdCompare({
              totalCustomers: computePercentChange(c.totalCustomers, p.totalCustomers),
              totalSpent: computePercentChange(c.totalSpent, p.totalSpent),
              totalOrders: computePercentChange(c.totalOrders, p.totalOrders),
              newCustomers: computePercentChange(c.newCustomers, p.newCustomers),
            })
          }
        } else {
          setMtdCompare(null)
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load customer KPIs'
        showToast(msg, 'error', 'Customers KPIs')
      }
    },
    [showToast],
  )

  const loadDirectory = useCallback(async () => {
    setLoadingDirectory(true)
    try {
      const startIso = dateRange.start ? dateRange.start.toISOString() : null
      const endIso = dateRange.end ? dateRange.end.toISOString() : null

      const { data, error } = await supabase.rpc('get_customers_directory', {
        p_start: startIso,
        p_end: endIso,
        p_search: debouncedSearch || null,
        p_sort_key: sortKey,
        p_sort_dir: sortDir,
        p_limit: PAGE_SIZE,
        p_offset: page * PAGE_SIZE,
        p_group_timeframe: tierTimeframe,
        p_group_filter: groupFilter,
      })

      if (error) throw error
      const rows = (data as CustomerDirectoryRow[]) || []
      setCustomers(rows)
      setTotalCount(rows.length > 0 ? Number(rows[0].cnt || rows.length) : 0)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load customer directory'
      showToast(msg, 'error', 'Customer Directory')
    } finally {
      setLoadingDirectory(false)
    }
  }, [dateRange, debouncedSearch, groupFilter, page, showToast, sortDir, sortKey, tierTimeframe])

  useEffect(() => {
    let active = true
    const run = async () => {
      await Promise.resolve()
      if (!active) return
      await loadKpisAndGroups(dateRange, tierTimeframe)
    }
    void run()
    return () => {
      active = false
    }
  }, [dateRange, loadKpisAndGroups, tierTimeframe])

  useEffect(() => {
    let active = true
    const run = async () => {
      await Promise.resolve()
      if (!active) return
      await loadDirectory()
    }
    void run()
    return () => {
      active = false
    }
  }, [loadDirectory])

  const handleSort = (key: SortKey) => {
    setPage(0)
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDir(key === 'name' || key === 'email' || key === 'phone' ? 'asc' : 'desc')
    }
  }

  const handleExportCsv = async () => {
    setExportingCsv(true)
    try {
      const startIso = dateRange.start ? dateRange.start.toISOString() : null
      const endIso = dateRange.end ? dateRange.end.toISOString() : null
      const allRows: CustomerDirectoryRow[] = []
      let offset = 0
      const batchLimit = 1000

      while (true) {
        const { data, error } = await supabase.rpc('get_customers_directory', {
          p_start: startIso,
          p_end: endIso,
          p_search: debouncedSearch || null,
          p_sort_key: sortKey,
          p_sort_dir: sortDir,
          p_limit: batchLimit,
          p_offset: offset,
          p_group_timeframe: tierTimeframe,
          p_group_filter: groupFilter,
        })
        if (error) throw error
        const chunk = (data as CustomerDirectoryRow[]) || []
        allRows.push(...chunk)
        if (chunk.length < batchLimit) break
        offset += batchLimit
      }

      const csv = buildCustomersCsv(
        allRows.map((r) => ({
          name: r.agg_name,
          email: r.agg_email,
          phone: r.agg_phone,
          orders: r.agg_orders,
          totalSpent: r.agg_total_spent,
          lastOrder: r.agg_last_order,
          customerGroup: r.customer_group,
        })),
      )

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `smokeyhut-customers-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)

      showToast(`Exported ${allRows.length.toLocaleString()} customers to CSV.`, 'success', 'Export Complete')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to export CSV'
      showToast(msg, 'error', 'CSV Export Error')
    } finally {
      setExportingCsv(false)
    }
  }

  const handleConfirmDeleteCustomer = async () => {
    if (!deleteTarget || !canDelete) return
    setDeletingCustomer(true)
    try {
      const nowIso = new Date().toISOString()
      const cleanPhone = (deleteTarget.agg_phone || '').trim()
      const cleanEmail = (deleteTarget.agg_email || '').trim()
      const cleanName = (deleteTarget.agg_name || '').trim()

      let query = supabase.from('orders').update({ deleted_at: nowIso }).is('deleted_at', null)
      if (cleanPhone) {
        query = query.eq('customer_phone', cleanPhone)
      } else if (cleanEmail) {
        query = query.eq('customer_email', cleanEmail)
      } else if (cleanName) {
        query = query.eq('customer_name', cleanName)
      } else {
        throw new Error('Missing customer identifier for soft delete')
      }

      const { error } = await query
      if (error) throw error

      showToast(
        `Soft-deleted order history for ${deleteTarget.agg_name || deleteTarget.agg_id}.`,
        'success',
        'Customer Removed',
      )
      setDeleteTarget(null)
      await Promise.all([loadDirectory(), loadKpisAndGroups(dateRange, tierTimeframe)])
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to remove customer records'
      showToast(msg, 'error', 'Delete Failed')
    } finally {
      setDeletingCustomer(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const totalTierPopulation =
    groupCounts.vip_count + groupCounts.standard_count + groupCounts.regular_count

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown className="w-3 h-3 opacity-40" />
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-[#c0201f]" />
    ) : (
      <ArrowDown className="w-3 h-3 text-[#c0201f]" />
    )
  }

  const activeTimeframeMeta =
    CUSTOMER_TIER_TIMEFRAMES.find((t) => t.id === tierTimeframe) || CUSTOMER_TIER_TIMEFRAMES[0]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers & Campaigns"
        subtitle="Customer loyalty directory, automated spending tiers, and targeted email outreach."
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <DateRangePicker
              value={dateRange}
              onChange={(next) => {
                setDateRange(next)
                setPage(0)
              }}
            />
            <Button
              variant="secondary"
              size="md"
              isLoading={exportingCsv}
              leftIcon={<Download className="w-4 h-4" />}
              onClick={() => void handleExportCsv()}
            >
              Export CSV
            </Button>
          </div>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <MetricCard
          title="Total Customers"
          value={(kpis.totalCustomers || 0).toLocaleString()}
          delta={
            mtdCompare
              ? { ...mtdCompare.totalCustomers, period: 'vs last month' }
              : { value: `${kpis.returningCustomers || 0} returning`, isNeutral: true }
          }
          icon={<Users className="w-4 h-4" />}
          sparklineType="wave"
        />
        <MetricCard
          title="Lifetime Revenue"
          value={formatNaira(kpis.totalSpent || 0)}
          delta={
            mtdCompare
              ? { ...mtdCompare.totalSpent, period: 'vs last month' }
              : undefined
          }
          icon={<TrendingUp className="w-4 h-4" />}
          variant="success"
        />
        <MetricCard
          title="Total Orders"
          value={(kpis.totalOrders || 0).toLocaleString()}
          delta={
            mtdCompare
              ? { ...mtdCompare.totalOrders, period: 'vs last month' }
              : undefined
          }
          icon={<ShoppingBag className="w-4 h-4" />}
          sparklineType="spikes"
        />
        <MetricCard
          title="New Customers"
          value={(kpis.newCustomers || 0).toLocaleString()}
          delta={
            mtdCompare
              ? { ...mtdCompare.newCustomers, period: 'vs last month' }
              : { value: `${kpis.returningCustomers || 0} returning`, isNeutral: true }
          }
          icon={<UserPlus className="w-4 h-4" />}
        />
        <MetricCard
          title="No Email Recorded"
          value={(kpis.noEmailCount || 0).toLocaleString()}
          subtext="Missing email address"
          icon={<MailWarning className="w-4 h-4" />}
          variant={kpis.noEmailCount > 0 ? 'warning' : 'default'}
          sparklineType="flat"
        />
      </div>

      {/* Section Switcher */}
      <KumoTabs
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as 'directory' | 'tiers' | 'campaigns')}
        tabs={[
          { id: 'directory', label: 'Customer Directory', badge: totalCount.toLocaleString() },
          { id: 'tiers', label: 'Customer Tiers', badge: totalTierPopulation.toLocaleString() },
          { id: 'campaigns', label: 'Email Campaigns' },
        ]}
      />

      {activeTab === 'directory' && (
        <div className="space-y-4">
          {/* Toolbar */}
          <div className="rounded-xl border border-kumo-line bg-kumo-base p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="w-full lg:max-w-sm">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer name, email, or phone…"
                leftIcon={<Search className="w-4 h-4" />}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: 'All Tiers' },
                  { id: 'vip', label: `VIP (${groupCounts.vip_count})` },
                  { id: 'standard', label: `Standard (${groupCounts.standard_count})` },
                  { id: 'regular', label: `Regular (${groupCounts.regular_count})` },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => {
                    setGroupFilter(pill.id)
                    setPage(0)
                  }}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors border',
                    groupFilter === pill.id
                      ? 'bg-[#c0201f] text-white border-[#c0201f]'
                      : 'bg-kumo-canvas text-kumo-subtle border-kumo-line hover:text-kumo-default',
                  )}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          {/* Customer Directory Table */}
          <div className="rounded-xl border border-kumo-line bg-kumo-base overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-kumo-canvas border-b border-kumo-line text-[11px] uppercase tracking-wider text-kumo-subtle">
                  <tr>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort('name')}
                        className="inline-flex items-center gap-1 hover:text-kumo-default font-semibold"
                      >
                        Customer {renderSortIcon('name')}
                      </button>
                    </th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort('email')}
                        className="inline-flex items-center gap-1 hover:text-kumo-default font-semibold"
                      >
                        Email {renderSortIcon('email')}
                      </button>
                    </th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort('phone')}
                        className="inline-flex items-center gap-1 hover:text-kumo-default font-semibold"
                      >
                        Phone {renderSortIcon('phone')}
                      </button>
                    </th>
                    <th className="px-4 py-3">Tier</th>
                    <th className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('orders')}
                        className="inline-flex items-center gap-1 hover:text-kumo-default font-semibold"
                      >
                        Orders {renderSortIcon('orders')}
                      </button>
                    </th>
                    <th className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('totalSpent')}
                        className="inline-flex items-center gap-1 hover:text-kumo-default font-semibold"
                      >
                        Total Spent {renderSortIcon('totalSpent')}
                      </button>
                    </th>
                    <th className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('lastOrder')}
                        className="inline-flex items-center gap-1 hover:text-kumo-default font-semibold"
                      >
                        Last Order {renderSortIcon('lastOrder')}
                      </button>
                    </th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-kumo-line">
                  {loadingDirectory && customers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-12 text-center text-kumo-subtle">
                        Loading customer directory…
                      </td>
                    </tr>
                  ) : customers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-12 text-center text-kumo-subtle">
                        No customers match the active filters.
                      </td>
                    </tr>
                  ) : (
                    customers.map((row) => {
                      const tier = getTierBadgeStyle(row.customer_group)
                      const waPhone = formatWhatsAppPhone(row.agg_phone)
                      return (
                        <tr
                          key={row.agg_id}
                          onClick={() => setSelectedCustomer({ row, initialTab: 'orders' })}
                          className="hover:bg-kumo-canvas/70 cursor-pointer transition-colors"
                        >
                          <td className="px-4 py-3 font-semibold text-kumo-default">
                            {row.agg_name || 'Guest Customer'}
                          </td>
                          <td className="px-4 py-3 text-kumo-subtle">
                            {row.agg_email || <span className="italic opacity-60">No email</span>}
                          </td>
                          <td className="px-4 py-3 font-mono text-kumo-subtle">
                            {row.agg_phone || '—'}
                          </td>
                          <td className="px-4 py-3">
                            <span className={cn('px-2 py-0.5 rounded-full text-[10px] font-bold uppercase', tier.className)}>
                              {tier.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-kumo-default">
                            {row.agg_orders}
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-kumo-default">
                            {formatNaira(row.agg_total_spent || 0)}
                          </td>
                          <td className="px-4 py-3 text-right text-kumo-subtle">
                            {row.agg_last_order
                              ? new Date(row.agg_last_order).toLocaleDateString('en-NG', {
                                  day: 'numeric',
                                  month: 'short',
                                  year: 'numeric',
                                })
                              : '—'}
                          </td>
                          <td
                            className="px-4 py-3 text-right space-x-1 whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {waPhone && (
                              <a
                                href={`https://wa.me/${waPhone}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Message on WhatsApp"
                                className="inline-flex items-center justify-center h-7 w-7 rounded-md text-emerald-600 hover:bg-emerald-500/10"
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                              </a>
                            )}
                            <button
                              type="button"
                              title="Send Direct Email"
                              onClick={() => setSelectedCustomer({ row, initialTab: 'email' })}
                              className="inline-flex items-center justify-center h-7 w-7 rounded-md text-kumo-subtle hover:text-kumo-default hover:bg-kumo-fill"
                            >
                              <Mail className="w-3.5 h-3.5" />
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                title="Soft-delete customer order history"
                                onClick={() => setDeleteTarget(row)}
                                className="inline-flex items-center justify-center h-7 w-7 rounded-md text-red-500 hover:bg-red-500/10"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="px-4 py-3 border-t border-kumo-line bg-kumo-canvas flex items-center justify-between text-xs text-kumo-subtle">
              <span>
                Page {page + 1} of {totalPages} · {totalCount.toLocaleString()} total customer
                {totalCount === 1 ? '' : 's'}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  disabled={page === 0 || loadingDirectory}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  disabled={page + 1 >= totalPages || loadingDirectory}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'tiers' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-kumo-line bg-kumo-base p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-kumo-default">Tier Classification Window</h2>
              <p className="text-xs text-kumo-subtle">
                Switch evaluation horizon to inspect VIP, Standard, and Regular cohorts.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {CUSTOMER_TIER_TIMEFRAMES.map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => {
                    setTierTimeframe(tf.id)
                    setPage(0)
                  }}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors',
                    tierTimeframe === tf.id
                      ? 'bg-[#c0201f] text-white border-[#c0201f]'
                      : 'bg-kumo-canvas text-kumo-subtle border-kumo-line hover:text-kumo-default',
                  )}
                >
                  {tf.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              {
                id: 'vip' as const,
                title: 'VIP Tier',
                count: groupCounts.vip_count,
                rule: activeTimeframeMeta.vipRule,
                icon: Crown,
                accent: 'border-[#c0201f]/30 bg-[#c0201f]/5',
                iconClass: 'text-[#c0201f]',
              },
              {
                id: 'standard' as const,
                title: 'Standard Tier',
                count: groupCounts.standard_count,
                rule: activeTimeframeMeta.standardRule,
                icon: Award,
                accent: 'border-blue-500/30 bg-blue-500/5',
                iconClass: 'text-blue-600 dark:text-blue-400',
              },
              {
                id: 'regular' as const,
                title: 'Regular Tier',
                count: groupCounts.regular_count,
                rule: activeTimeframeMeta.regularRule,
                icon: Users,
                accent: 'border-kumo-line bg-kumo-canvas',
                iconClass: 'text-kumo-subtle',
              },
            ].map((card) => {
              const Icon = card.icon
              const sharePct =
                totalTierPopulation > 0 ? Math.round((card.count / totalTierPopulation) * 100) : 0
              return (
                <div
                  key={card.id}
                  className={cn('rounded-xl border p-5 space-y-4 bg-kumo-base', card.accent)}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Icon className={cn('w-5 h-5', card.iconClass)} />
                      <h3 className="text-sm font-bold text-kumo-default">{card.title}</h3>
                    </div>
                    <span className="text-xs font-bold text-kumo-subtle">{sharePct}% share</span>
                  </div>

                  <div>
                    <div className="text-3xl font-extrabold text-kumo-default">
                      {card.count.toLocaleString()}
                    </div>
                    <p className="text-xs text-kumo-subtle mt-1">{card.rule}</p>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-kumo-line">
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() => {
                        setGroupFilter(card.id)
                        setPage(0)
                        setActiveTab('directory')
                      }}
                    >
                      View in Directory
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      size="xs"
                      leftIcon={<Mail className="w-3 h-3" />}
                      onClick={() => {
                        setCampaignPresetAudience(card.id)
                        setActiveTab('campaigns')
                      }}
                    >
                      Campaign Tier
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {activeTab === 'campaigns' && (
        <CustomerCampaignsTab
          key={campaignPresetAudience}
          canManage={canManage}
          initialAudience={campaignPresetAudience}
        />
      )}

      {/* Profile & Direct Email Modal */}
      <CustomerProfileModal
        customer={selectedCustomer?.row || null}
        initialTab={selectedCustomer?.initialTab || 'orders'}
        canManage={canManage}
        onClose={() => setSelectedCustomer(null)}
        onEmailUpdated={(customerId, nextEmail) => {
          setCustomers((prev) =>
            prev.map((c) => (c.agg_id === customerId ? { ...c, agg_email: nextEmail } : c)),
          )
        }}
      />

      {/* Delete Customer Orders Confirmation */}
      <Dialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Remove Customer From Directory?"
        description="This soft-deletes matching orders for this customer so they no longer appear in active directory metrics."
        maxWidth="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              isLoading={deletingCustomer}
              onClick={() => void handleConfirmDeleteCustomer()}
            >
              Remove Customer
            </Button>
          </div>
        }
      >
        {deleteTarget && (
          <div className="rounded-lg border border-red-500/25 bg-red-500/5 p-3 text-xs text-kumo-default space-y-1">
            <div>
              <strong>Customer:</strong> {deleteTarget.agg_name || 'Guest Customer'}
            </div>
            {deleteTarget.agg_email && (
              <div>
                <strong>Email:</strong> {deleteTarget.agg_email}
              </div>
            )}
            {deleteTarget.agg_phone && (
              <div>
                <strong>Phone:</strong> {deleteTarget.agg_phone}
              </div>
            )}
          </div>
        )}
      </Dialog>
    </div>
  )
}
