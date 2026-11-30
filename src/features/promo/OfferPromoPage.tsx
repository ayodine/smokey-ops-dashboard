import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Gift, Plus, RefreshCw, Trash2, Bell, Sparkles, CheckCircle2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useSmokeyOps } from '@/context/SmokeyOpsContext'
import { PageHeader } from '@/components/ui/PageHeader'
import { MetricCard } from '@/components/ui/MetricCard'
import { DataTable, ColumnDef } from '@/components/ui/DataTable'
import { StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { TableActionButton } from '@/components/ui/TableActionButton'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { SingleDatePicker } from '@/components/ui/SingleDatePicker'
import { Toggle } from '@/components/ui/Toggle'
import { formatDate, formatNaira } from '@/lib/utils'

interface PromoOfferRow {
  id: string
  title: string
  description?: string | null
  badge_text?: string | null
  banner_message?: string | null
  offer_type: string
  qualifying_type: string
  qualifying_category_id?: string | null
  min_qualifying_qty: number
  min_order_amount?: number | null
  reward_type: string
  reward_product_id?: number | null
  reward_product_name?: string | null
  reward_qty: number
  reward_discount_value?: number | null
  daily_quota?: number | null
  per_customer_daily_limit?: number | null
  auto_apply: boolean
  promo_code?: string | null
  start_date?: string | null
  end_date?: string | null
  priority?: number
  is_active: boolean
  show_in_notification_modal: boolean
  notification_title?: string | null
  notification_body?: string | null
  notification_link?: string | null
  created_at?: string
}

interface CategoryOption {
  id: string
  label: string
  parent_id?: string | null
}

const EMPTY_OFFER_FORM = {
  title: '',
  description: '',
  badge_text: 'Daily Special',
  banner_message: '',
  offer_type: 'buy_x_get_y_free',
  qualifying_type: 'guinea_fowl_birds',
  qualifying_category_id: '',
  min_qualifying_qty: '3',
  min_order_amount: '',
  reward_type: 'free_product',
  reward_product_id: '',
  reward_product_name: 'Free Guinea Fowl',
  reward_qty: '1',
  reward_discount_value: '',
  daily_quota: '20',
  per_customer_daily_limit: '1',
  auto_apply: true,
  promo_code: '',
  start_date: '',
  end_date: '',
  priority: '10',
  is_active: true,
  show_in_notification_modal: true,
  notification_title: '',
  notification_body: '',
  notification_link: '/menu',
}

export const OfferPromoPage: React.FC = () => {
  const { showToast, liveSalesProducts, hasPermission } = useSmokeyOps()
  const canEditOffers = hasPermission('perm_promo_offers_edit')
  const [offers, setOffers] = useState<PromoOfferRow[]>([])
  const [categories, setCategories] = useState<CategoryOption[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingOffer, setEditingOffer] = useState<PromoOfferRow | null>(null)
  const [form, setForm] = useState(EMPTY_OFFER_FORM)
  const [confirmDeleteOffer, setConfirmDeleteOffer] = useState<PromoOfferRow | null>(null)

  const fetchData = useCallback(async () => {
    setLoading(true)
    const [offersRes, catsRes] = await Promise.all([
      supabase
        .from('promo_offers')
        .select('*')
        .order('priority', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase
        .from('categories')
        .select('id, label, parent_id, sort_order')
        .order('sort_order', { ascending: true })
        .order('label', { ascending: true }),
    ])

    if (offersRes.error) {
      showToast(`Failed to load offers & promos: ${offersRes.error.message}`, 'error')
    } else {
      setOffers(
        (offersRes.data || []).map((row: any) => ({
          ...row,
          id: String(row.id),
          is_active: row.is_active !== false,
          auto_apply: row.auto_apply !== false,
          show_in_notification_modal: row.show_in_notification_modal !== false,
          min_qualifying_qty: Number(row.min_qualifying_qty ?? 1),
          reward_qty: Number(row.reward_qty ?? 1),
        }))
      )
    }

    if (!catsRes.error && Array.isArray(catsRes.data)) {
      setCategories(catsRes.data as CategoryOption[])
    }
    setLoading(false)
  }, [showToast])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  const formatCatPath = useCallback(
    (cat: CategoryOption) => {
      if (!cat.parent_id) return cat.label
      const parent = categories.find(p => p.id === cat.parent_id)
      return parent ? `${parent.label} > ${cat.label}` : cat.label
    },
    [categories]
  )

  const metrics = useMemo(() => {
    const active = offers.filter(o => o.is_active).length
    const inOverlay = offers.filter(o => o.is_active && o.show_in_notification_modal).length
    const autoApplyCount = offers.filter(o => o.is_active && o.auto_apply).length
    return { total: offers.length, active, inOverlay, autoApplyCount }
  }, [offers])

  const openCreateModal = () => {
    setEditingOffer(null)
    setForm(EMPTY_OFFER_FORM)
    setIsModalOpen(true)
  }

  const openEditModal = (offer: PromoOfferRow) => {
    setEditingOffer(offer)
    setForm({
      title: offer.title || '',
      description: offer.description || '',
      badge_text: offer.badge_text || 'Daily Special',
      banner_message: offer.banner_message || '',
      offer_type: offer.offer_type || 'buy_x_get_y_free',
      qualifying_type: offer.qualifying_type || 'guinea_fowl_birds',
      qualifying_category_id: offer.qualifying_category_id || '',
      min_qualifying_qty: offer.min_qualifying_qty != null ? String(offer.min_qualifying_qty) : '3',
      min_order_amount: offer.min_order_amount != null ? String(offer.min_order_amount) : '',
      reward_type: offer.reward_type || 'free_product',
      reward_product_id: offer.reward_product_id != null ? String(offer.reward_product_id) : '',
      reward_product_name: offer.reward_product_name || '',
      reward_qty: offer.reward_qty != null ? String(offer.reward_qty) : '1',
      reward_discount_value: offer.reward_discount_value != null ? String(offer.reward_discount_value) : '',
      daily_quota: offer.daily_quota != null ? String(offer.daily_quota) : '',
      per_customer_daily_limit: offer.per_customer_daily_limit != null ? String(offer.per_customer_daily_limit) : '1',
      auto_apply: Boolean(offer.auto_apply),
      promo_code: offer.promo_code || '',
      start_date: offer.start_date ? String(offer.start_date).slice(0, 10) : '',
      end_date: offer.end_date ? String(offer.end_date).slice(0, 10) : '',
      priority: offer.priority != null ? String(offer.priority) : '10',
      is_active: Boolean(offer.is_active),
      show_in_notification_modal: offer.show_in_notification_modal !== false,
      notification_title: offer.notification_title || '',
      notification_body: offer.notification_body || '',
      notification_link: offer.notification_link || '/menu',
    })
    setIsModalOpen(true)
  }

  const handleSaveOffer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.title.trim()) {
      showToast('Offer title is required', 'info')
      return
    }
    setSaving(true)
    try {
      const payload = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        badge_text: form.badge_text.trim() || null,
        banner_message: form.banner_message.trim() || form.description.trim() || form.title.trim(),
        offer_type: form.offer_type,
        qualifying_type: form.qualifying_type,
        qualifying_category_id: form.qualifying_category_id.trim() || null,
        min_qualifying_qty: Number(form.min_qualifying_qty) || 1,
        min_order_amount: form.min_order_amount.trim() ? Number(form.min_order_amount) : null,
        reward_type: form.reward_type,
        reward_product_id: form.reward_product_id.trim() ? Number(form.reward_product_id) : null,
        reward_product_name: form.reward_product_name.trim() || null,
        reward_qty: Number(form.reward_qty) || 1,
        reward_discount_value: form.reward_discount_value.trim() ? Number(form.reward_discount_value) : null,
        daily_quota: form.daily_quota.trim() ? Number(form.daily_quota) : null,
        per_customer_daily_limit: form.per_customer_daily_limit.trim() ? Number(form.per_customer_daily_limit) : 1,
        auto_apply: Boolean(form.auto_apply),
        promo_code: form.promo_code.trim() ? form.promo_code.trim().toUpperCase() : null,
        start_date: form.start_date || null,
        end_date: form.end_date || null,
        priority: Number(form.priority) || 0,
        is_active: Boolean(form.is_active),
        show_in_notification_modal: Boolean(form.show_in_notification_modal),
        notification_title: form.notification_title.trim() || null,
        notification_body: form.notification_body.trim() || null,
        notification_link: form.notification_link.trim() || '/menu',
        updated_at: new Date().toISOString(),
      }

      const { error } = editingOffer
        ? await supabase.from('promo_offers').update(payload).eq('id', editingOffer.id)
        : await supabase.from('promo_offers').insert([payload])

      if (error) {
        showToast(error.message || 'Could not save Offer & Promo', 'error')
        return
      }

      showToast(editingOffer ? 'Offer & Promo updated' : 'Offer & Promo created', 'success')
      setIsModalOpen(false)
      await fetchData()
    } finally {
      setSaving(false)
    }
  }

  const handleToggleActive = async (offer: PromoOfferRow) => {
    const next = !offer.is_active
    const { error } = await supabase
      .from('promo_offers')
      .update({ is_active: next, updated_at: new Date().toISOString() })
      .eq('id', offer.id)

    if (error) {
      showToast(error.message || 'Failed to update offer status', 'error')
      return
    }
    setOffers(prev => prev.map(o => (o.id === offer.id ? { ...o, is_active: next } : o)))
    showToast(`${offer.title} ${next ? 'activated' : 'paused'}`, 'success')
  }

  const handleToggleNotificationModal = async (offer: PromoOfferRow) => {
    const next = !offer.show_in_notification_modal
    const { error } = await supabase
      .from('promo_offers')
      .update({ show_in_notification_modal: next, updated_at: new Date().toISOString() })
      .eq('id', offer.id)

    if (error) {
      showToast(error.message || 'Failed to update notification overlay setting', 'error')
      return
    }
    setOffers(prev =>
      prev.map(o => (o.id === offer.id ? { ...o, show_in_notification_modal: next } : o))
    )
    showToast(
      next ? `Offer enabled in Notification overlay` : `Offer hidden from Notification overlay`,
      'success'
    )
  }

  const handleDeleteOffer = async () => {
    if (!confirmDeleteOffer) return
    setSaving(true)
    try {
      const { error } = await supabase.from('promo_offers').delete().eq('id', confirmDeleteOffer.id)
      if (error) {
        showToast(error.message || 'Failed to delete offer', 'error')
        return
      }
      showToast(`Deleted "${confirmDeleteOffer.title}"`, 'success')
      setConfirmDeleteOffer(null)
      await fetchData()
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<PromoOfferRow>[] = [
    {
      key: 'title',
      header: 'Offer & Promo',
      accessor: (o) => (
        <div className="flex flex-col gap-0.5 font-sans">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-xs text-zinc-900 dark:text-zinc-100">{o.title}</span>
            {o.badge_text && (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                {o.badge_text}
              </span>
            )}
          </div>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-1">
            {o.banner_message || o.description || 'No description'}
          </span>
        </div>
      ),
      sortValue: (o) => o.title,
    },
    {
      key: 'reward',
      header: 'Reward & Trigger',
      accessor: (o) => (
        <div className="flex flex-col gap-0.5 font-sans text-xs">
          <span className="font-medium text-zinc-800 dark:text-zinc-200">
            {o.reward_type === 'free_delivery'
              ? 'Free Delivery'
              : o.reward_type === 'free_product'
              ? `${o.reward_qty}x ${o.reward_product_name || 'Free Product'}`
              : o.reward_type === 'fixed_discount'
              ? `${formatNaira(o.reward_discount_value || 0)} Off`
              : `${o.reward_discount_value || 0}% Off`}
          </span>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            {o.min_order_amount ? `Min order ${formatNaira(o.min_order_amount)}` : `Min ${o.min_qualifying_qty} qualifying item(s)`}
          </span>
        </div>
      ),
      sortValue: (o) => o.reward_type,
    },
    {
      key: 'notification_overlay',
      header: 'Notification Overlay',
      accessor: (o) => (
        <div className="flex flex-col gap-1 font-sans">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              handleToggleNotificationModal(o)
            }}
            className="cursor-pointer border-0 bg-transparent p-0 text-left w-fit"
            title="Click to toggle visibility in PWA Notification modal"
          >
            <StatusBadge
              status={o.show_in_notification_modal ? 'ACTIVE' : 'INACTIVE'}
              customLabel={o.show_in_notification_modal ? 'Shown in Overlay' : 'Hidden'}
            />
          </button>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate max-w-[210px]">
            {o.notification_title || o.title} → {o.notification_link || '/menu'}
          </span>
        </div>
      ),
      sortValue: (o) => (o.show_in_notification_modal ? 1 : 0),
    },
    {
      key: 'schedule',
      header: 'Schedule & Quota',
      accessor: (o) => (
        <div className="flex flex-col gap-0.5 text-xs text-zinc-600 dark:text-zinc-400 font-sans">
          <span>{o.daily_quota ? `${o.daily_quota}/day limit` : 'Unlimited daily'}</span>
          <span className="text-[11px]">
            {o.start_date || o.end_date
              ? `${o.start_date ? formatDate(o.start_date) : 'Now'} – ${o.end_date ? formatDate(o.end_date) : 'Ongoing'}`
              : 'Always active'}
          </span>
        </div>
      ),
      sortValue: (o) => o.daily_quota || 99999,
    },
    {
      key: 'is_active',
      header: 'Status',
      accessor: (o) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            handleToggleActive(o)
          }}
          className="cursor-pointer border-0 bg-transparent p-0"
        >
          <StatusBadge
            status={o.is_active ? 'ACTIVE' : 'INACTIVE'}
            customLabel={o.is_active ? 'Active' : 'Paused'}
          />
        </button>
      ),
      sortValue: (o) => (o.is_active ? 1 : 0),
    },
    ...(canEditOffers
      ? [
          {
            key: 'actions',
            header: 'Actions',
            accessor: (o: PromoOfferRow) => (
              <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                <TableActionButton
                  variant="danger"
                  onClick={() => setConfirmDeleteOffer(o)}
                  leftIcon={<Trash2 className="w-3 h-3" />}
                >
                  Delete
                </TableActionButton>
              </div>
            ),
          } as ColumnDef<PromoOfferRow>,
        ]
      : []),
  ]

  const notificationLinkOptions = useMemo(
    () => [
      { value: '/menu', label: 'Full Menu (/menu)' },
      ...categories.map(c => ({
        value: `/menu?category=${c.id}`,
        label: `${formatCatPath(c)} (/menu?category=${c.id})`,
      })),
    ],
    [categories, formatCatPath]
  )

  return (
    <div className="space-y-6 font-sans">
      <PageHeader
        title="Offer & Promo"
        subtitle="Manage storefront automatic offers, rewards, and customize how active Offer & Promo cards appear inside the Mobile PWA notification bottom overlay."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={fetchData}
              disabled={loading}
              leftIcon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
              className="h-10 px-4 text-sm font-medium shadow-xs"
            >
              Refresh
            </Button>
            {canEditOffers && (
              <Button
                variant="primary"
                size="sm"
                onClick={openCreateModal}
                leftIcon={<Plus className="w-4 h-4" />}
                className="h-10 px-4 text-sm font-medium shadow-xs"
              >
                New Offer &amp; Promo
              </Button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <MetricCard
          title="Total Offers"
          value={metrics.total}
          description="Configured promotions"
          icon={<Gift className="w-4 h-4 text-primary" />}
        />
        <MetricCard
          title="Active Offers"
          value={metrics.active}
          description="Currently running live"
          icon={<CheckCircle2 className="w-4 h-4 text-emerald-500" />}
        />
        <MetricCard
          title="In Notification Overlay"
          value={metrics.inOverlay}
          description="Shown on PWA bell sheet"
          icon={<Bell className="w-4 h-4 text-blue-500" />}
        />
        <MetricCard
          title="Auto-Apply Rules"
          value={metrics.autoApplyCount}
          description="Reward added automatically"
          icon={<Sparkles className="w-4 h-4 text-amber-500" />}
        />
      </div>

      <DataTable
        tableId="offer-promo-list"
        data={offers}
        columns={columns}
        keyExtractor={(o) => o.id}
        searchable
        searchPlaceholder="Search offer title, notification copy or reward..."
        searchFilter={(o, query) => {
          const q = query.toLowerCase().trim()
          return (
            o.title.toLowerCase().includes(q) ||
            (o.notification_title || '').toLowerCase().includes(q) ||
            (o.banner_message || '').toLowerCase().includes(q)
          )
        }}
        title="Offer & Promo"
        exportFilename="smokey-offer-promos"
        isLoading={loading}
        onRowClick={canEditOffers ? (o) => openEditModal(o) : undefined}
      />

      {/* Create / Edit Offer & Promo Modal — strictly one field per line */}
      <Dialog
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingOffer ? `Edit Offer & Promo: ${editingOffer.title}` : 'Create Offer & Promo'}
        description="Configure reward qualification rules and customize how this offer displays in the Notification bottom modal."
        maxWidth="lg"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="secondary" type="button" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="offer-promo-form" isLoading={saving}>
              {editingOffer ? 'Update Offer & Promo' : 'Create Offer & Promo'}
            </Button>
          </div>
        }
      >
        <form id="offer-promo-form" onSubmit={handleSaveOffer} className="space-y-4 text-xs font-sans">
          <Input
            label="Offer Title"
            placeholder="e.g. Weekend Early Bird Reward"
            value={form.title}
            onChange={(e) => setForm(prev => ({ ...prev, title: e.target.value }))}
            required
            autoFocus
          />

          <Input
            label="Badge Label"
            placeholder="e.g. Limited Offer"
            value={form.badge_text}
            onChange={(e) => setForm(prev => ({ ...prev, badge_text: e.target.value }))}
          />

          <Input
            label="Offer Summary / Banner Copy"
            placeholder="e.g. Order 3+ guinea fowls and receive a complimentary add-on."
            value={form.banner_message}
            onChange={(e) => setForm(prev => ({ ...prev, banner_message: e.target.value }))}
          />

          <Select
            label="Offer Type"
            value={form.offer_type}
            onChange={(e) => setForm(prev => ({ ...prev, offer_type: e.target.value }))}
            options={[
              { value: 'buy_x_get_y_free', label: 'Buy X Get Y Free' },
              { value: 'min_spend_free_item', label: 'Minimum Spend Free Reward' },
              { value: 'free_delivery_threshold', label: 'Free Delivery Threshold' },
              { value: 'percent_off', label: 'Percentage Discount' },
            ]}
          />

          <Select
            label="Qualifying Rule Scope"
            value={form.qualifying_type}
            onChange={(e) => setForm(prev => ({ ...prev, qualifying_type: e.target.value }))}
            options={[
              { value: 'guinea_fowl_birds', label: 'Guinea Fowl Birds' },
              { value: 'specific_category', label: 'Specific Storefront Category' },
              { value: 'entire_cart', label: 'Entire Cart' },
            ]}
          />

          {form.qualifying_type === 'specific_category' && (
            <Select
              label="Qualifying Category"
              value={form.qualifying_category_id}
              onChange={(e) => setForm(prev => ({ ...prev, qualifying_category_id: e.target.value }))}
              options={[
                { value: '', label: 'Select category...' },
                ...categories.map(c => ({ value: c.id, label: formatCatPath(c) })),
              ]}
            />
          )}

          <Input
            label="Minimum Qualifying Quantity"
            type="number"
            min="1"
            value={form.min_qualifying_qty}
            onChange={(e) => setForm(prev => ({ ...prev, min_qualifying_qty: e.target.value }))}
          />

          <Input
            label="Minimum Order Amount (₦ Optional)"
            type="number"
            min="0"
            placeholder="Optional minimum subtotal in Naira"
            value={form.min_order_amount}
            onChange={(e) => setForm(prev => ({ ...prev, min_order_amount: e.target.value }))}
          />

          <Select
            label="Reward Type"
            value={form.reward_type}
            onChange={(e) => setForm(prev => ({ ...prev, reward_type: e.target.value }))}
            options={[
              { value: 'free_product', label: 'Free Product Reward' },
              { value: 'free_delivery', label: 'Free Delivery' },
              { value: 'fixed_discount', label: 'Fixed Amount Discount (₦)' },
              { value: 'percent_discount', label: 'Percentage Discount (%)' },
            ]}
          />

          {form.reward_type === 'free_product' && (
            <>
              <Select
                label="Reward Product"
                value={form.reward_product_id}
                onChange={(e) => {
                  const chosen = liveSalesProducts.find(p => String(p.id) === e.target.value)
                  setForm(prev => ({
                    ...prev,
                    reward_product_id: e.target.value,
                    reward_product_name: chosen ? chosen.name : prev.reward_product_name,
                  }))
                }}
                options={[
                  { value: '', label: 'Custom Reward Label Only' },
                  ...liveSalesProducts.map(p => ({ value: String(p.id), label: `${p.name} (${formatNaira(p.selling_price)})` })),
                ]}
              />
              <Input
                label="Reward Display Name"
                placeholder="e.g. Free Guinea Fowl"
                value={form.reward_product_name}
                onChange={(e) => setForm(prev => ({ ...prev, reward_product_name: e.target.value }))}
              />
              <Input
                label="Reward Quantity"
                type="number"
                min="1"
                value={form.reward_qty}
                onChange={(e) => setForm(prev => ({ ...prev, reward_qty: e.target.value }))}
              />
            </>
          )}

          {(form.reward_type === 'fixed_discount' || form.reward_type === 'percent_discount') && (
            <Input
              label={form.reward_type === 'percent_discount' ? 'Discount Percentage (%)' : 'Discount Amount (₦)'}
              type="number"
              min="1"
              value={form.reward_discount_value}
              onChange={(e) => setForm(prev => ({ ...prev, reward_discount_value: e.target.value }))}
            />
          )}

          <Input
            label="Daily Redemption Quota"
            type="number"
            min="1"
            placeholder="Leave blank for unlimited"
            value={form.daily_quota}
            onChange={(e) => setForm(prev => ({ ...prev, daily_quota: e.target.value }))}
          />

          <SingleDatePicker
            label="Start Date (Optional)"
            value={form.start_date}
            onChange={(val) => setForm(prev => ({ ...prev, start_date: val }))}
            placeholder="Select offer start date..."
          />

          <SingleDatePicker
            label="End Date (Optional)"
            value={form.end_date}
            onChange={(val) => setForm(prev => ({ ...prev, end_date: val }))}
            placeholder="Select offer end date..."
          />

          {/* Notification Bottom Modal Overlay Customization — top-level flat fields */}
          <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-4">
            <div className="space-y-0.5">
              <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Notification Bottom Modal Overlay
              </h4>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Customize how this card renders inside the Mobile PWA notification drawer under &ldquo;Offer &amp; Promo&rdquo;.
              </p>
            </div>

            <Toggle
              checked={form.show_in_notification_modal}
              onChange={(checked) => setForm(prev => ({ ...prev, show_in_notification_modal: checked }))}
              label="Show in Notification Bottom Overlay"
              description="Display this offer to shoppers when they open Notifications on the storefront"
            />

            {form.show_in_notification_modal && (
              <>
                <Input
                  label="Notification Overlay Headline"
                  placeholder={form.title || 'e.g. Complimentary reward on 3+ birds'}
                  value={form.notification_title}
                  onChange={(e) => setForm(prev => ({ ...prev, notification_title: e.target.value }))}
                  helperText="Optional override — defaults to Offer Title if blank."
                />
                <Input
                  label="Notification Overlay Body Copy"
                  placeholder={form.banner_message || 'e.g. Tap to browse eligible menu items before daily slots fill up.'}
                  value={form.notification_body}
                  onChange={(e) => setForm(prev => ({ ...prev, notification_body: e.target.value }))}
                  helperText="Optional override — defaults to Offer Summary if blank."
                />
                <Select
                  label="Notification Tap Destination"
                  value={form.notification_link}
                  onChange={(e) => setForm(prev => ({ ...prev, notification_link: e.target.value }))}
                  options={
                    notificationLinkOptions.some(opt => opt.value === form.notification_link)
                      ? notificationLinkOptions
                      : [...notificationLinkOptions, { value: form.notification_link, label: form.notification_link }]
                  }
                />
              </>
            )}
          </div>

          <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-4">
            <Toggle
              checked={form.auto_apply}
              onChange={(checked) => setForm(prev => ({ ...prev, auto_apply: checked }))}
              label="Auto-Apply at Checkout"
              description="Automatically apply this reward when qualifying cart items match"
            />
            <Toggle
              checked={form.is_active}
              onChange={(checked) => setForm(prev => ({ ...prev, is_active: checked }))}
              label="Offer Active"
              description="Publish offer to storefront and notification overlay"
            />
          </div>
        </form>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog
        isOpen={Boolean(confirmDeleteOffer)}
        onClose={() => setConfirmDeleteOffer(null)}
        title="Delete Offer & Promo"
        description={`Are you sure you want to remove "${confirmDeleteOffer?.title}"?`}
        maxWidth="md"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="secondary" type="button" onClick={() => setConfirmDeleteOffer(null)}>
              Cancel
            </Button>
            <Button variant="destructive" type="button" isLoading={saving} onClick={handleDeleteOffer}>
              Delete Offer
            </Button>
          </div>
        }
      >
        <p className="text-xs text-zinc-600 dark:text-zinc-300">
          Removing this offer immediately removes it from storefront eligibility and the Notification bottom modal overlay.
        </p>
      </Dialog>
    </div>
  )
}

export default OfferPromoPage
