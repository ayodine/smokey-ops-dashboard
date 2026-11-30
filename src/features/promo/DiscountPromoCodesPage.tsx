import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Tag, Plus, RefreshCw, Trash2, CheckCircle2, Percent, Shield } from 'lucide-react'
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

interface CouponRow {
  id: string
  code: string
  type: 'percent' | 'fixed'
  value: number
  min_order_amount: number | null
  max_uses: number | null
  uses: number
  max_uses_per_customer: number | null
  expires_at: string | null
  is_active: boolean
  is_restricted: boolean
  created_at?: string
  eligible_count?: number
}

interface EligibleCustomerRow {
  id: string
  coupon_id: string
  phone?: string | null
  email?: string | null
  name?: string | null
}

const EMPTY_COUPON_FORM = {
  code: '',
  type: 'percent' as 'percent' | 'fixed',
  value: '10',
  min_order_amount: '',
  max_uses: '',
  max_uses_per_customer: '1',
  expires_at: '',
  is_restricted: false,
  is_active: true,
}

export const DiscountPromoCodesPage: React.FC = () => {
  const { showToast, hasPermission } = useSmokeyOps()
  const canEditPromos = hasPermission('perm_promo_codes_edit')
  const [coupons, setCoupons] = useState<CouponRow[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingCoupon, setEditingCoupon] = useState<CouponRow | null>(null)
  const [form, setForm] = useState(EMPTY_COUPON_FORM)
  const [confirmDeleteCoupon, setConfirmDeleteCoupon] = useState<CouponRow | null>(null)

  const [vipCustomers, setVipCustomers] = useState<EligibleCustomerRow[]>([])
  const [vipLoading, setVipLoading] = useState(false)
  const [vipForm, setVipForm] = useState({ name: '', phone: '', email: '' })

  const fetchCoupons = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('coupons')
      .select('*, coupon_eligible_customers(count)')
      .order('created_at', { ascending: false })

    if (error) {
      showToast(`Failed to load promo codes: ${error.message}`, 'error')
    } else {
      setCoupons(
        (data || []).map((row: any) => ({
          id: String(row.id),
          code: String(row.code || '').toUpperCase(),
          type: row.type === 'fixed' ? 'fixed' : 'percent',
          value: Number(row.value ?? 0),
          min_order_amount: row.min_order_amount != null ? Number(row.min_order_amount) : null,
          max_uses: row.max_uses != null ? Number(row.max_uses) : null,
          uses: Number(row.uses ?? 0),
          max_uses_per_customer: row.max_uses_per_customer != null ? Number(row.max_uses_per_customer) : 1,
          expires_at: row.expires_at ?? null,
          is_active: row.is_active !== false,
          is_restricted: Boolean(row.is_restricted),
          created_at: row.created_at,
          eligible_count: row.coupon_eligible_customers?.[0]?.count || 0,
        }))
      )
    }
    setLoading(false)
  }, [showToast])

  useEffect(() => {
    fetchCoupons()
  }, [fetchCoupons])

  const metrics = useMemo(() => {
    const active = coupons.filter(c => c.is_active).length
    const restricted = coupons.filter(c => c.is_restricted).length
    const redemptions = coupons.reduce((sum, c) => sum + (c.uses || 0), 0)
    return { total: coupons.length, active, restricted, redemptions }
  }, [coupons])

  const loadVipCustomers = useCallback(async (couponId: string) => {
    setVipLoading(true)
    const { data } = await supabase
      .from('coupon_eligible_customers')
      .select('id, coupon_id, name, phone, email')
      .eq('coupon_id', couponId)
      .order('id', { ascending: false })
    setVipCustomers((data || []) as EligibleCustomerRow[])
    setVipLoading(false)
  }, [])

  const openCreateModal = () => {
    setEditingCoupon(null)
    setForm(EMPTY_COUPON_FORM)
    setVipCustomers([])
    setVipForm({ name: '', phone: '', email: '' })
    setIsModalOpen(true)
  }

  const openEditModal = (coupon: CouponRow) => {
    setEditingCoupon(coupon)
    setForm({
      code: coupon.code,
      type: coupon.type,
      value: String(coupon.value),
      min_order_amount: coupon.min_order_amount != null ? String(coupon.min_order_amount) : '',
      max_uses: coupon.max_uses != null ? String(coupon.max_uses) : '',
      max_uses_per_customer: coupon.max_uses_per_customer != null ? String(coupon.max_uses_per_customer) : '1',
      expires_at: coupon.expires_at ? String(coupon.expires_at).slice(0, 10) : '',
      is_restricted: coupon.is_restricted,
      is_active: coupon.is_active,
    })
    setVipForm({ name: '', phone: '', email: '' })
    setVipCustomers([])
    setIsModalOpen(true)
    loadVipCustomers(coupon.id)
  }

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanCode = form.code.trim().toUpperCase()
    const numericValue = Number(form.value)
    if (!cleanCode) {
      showToast('Promo code is required', 'info')
      return
    }
    if (!Number.isFinite(numericValue) || numericValue <= 0) {
      showToast('Enter a valid discount value greater than 0', 'info')
      return
    }

    setSaving(true)
    try {
      const payload = {
        code: cleanCode,
        type: form.type,
        value: numericValue,
        min_order_amount: form.min_order_amount.trim() ? Number(form.min_order_amount) : 0,
        max_uses: form.max_uses.trim() ? Number(form.max_uses) : null,
        max_uses_per_customer: form.max_uses_per_customer.trim() ? Number(form.max_uses_per_customer) : 1,
        expires_at: form.expires_at ? `${form.expires_at}T23:59:59Z` : null,
        is_restricted: Boolean(form.is_restricted),
        is_active: Boolean(form.is_active),
      }

      if (editingCoupon) {
        const { error } = await supabase.from('coupons').update(payload).eq('id', editingCoupon.id)
        if (error) {
          showToast(error.message || 'Could not save promo code', 'error')
          return
        }
      } else {
        const { data: created, error } = await supabase
          .from('coupons')
          .insert([{ ...payload, uses: 0 }])
          .select('id')
          .single()
        if (error || !created) {
          showToast(error?.message || 'Could not save promo code', 'error')
          return
        }
        if (form.is_restricted && vipCustomers.length > 0) {
          await supabase.from('coupon_eligible_customers').insert(
            vipCustomers.map(v => ({
              coupon_id: created.id,
              name: v.name || null,
              phone: v.phone || null,
              email: v.email || null,
            }))
          )
        }
      }

      showToast(editingCoupon ? `Promo code ${cleanCode} updated` : `Promo code ${cleanCode} created`, 'success')
      setIsModalOpen(false)
      await fetchCoupons()
    } finally {
      setSaving(false)
    }
  }

  const handleToggleActive = async (coupon: CouponRow) => {
    const nextActive = !coupon.is_active
    const { error } = await supabase
      .from('coupons')
      .update({ is_active: nextActive })
      .eq('id', coupon.id)

    if (error) {
      showToast(error.message || 'Failed to update status', 'error')
      return
    }
    setCoupons(prev => prev.map(c => (c.id === coupon.id ? { ...c, is_active: nextActive } : c)))
    showToast(`${coupon.code} ${nextActive ? 'activated' : 'paused'}`, 'success')
  }

  const handleDeleteCoupon = async () => {
    if (!confirmDeleteCoupon) return
    setSaving(true)
    try {
      const { error } = await supabase.from('coupons').delete().eq('id', confirmDeleteCoupon.id)
      if (error) {
        showToast(error.message || 'Failed to delete promo code', 'error')
        return
      }
      showToast(`Deleted promo code ${confirmDeleteCoupon.code}`, 'success')
      setConfirmDeleteCoupon(null)
      await fetchCoupons()
    } finally {
      setSaving(false)
    }
  }

  const handleAddVipCustomer = async () => {
    if (!vipForm.phone.trim() && !vipForm.email.trim()) {
      showToast('Enter a customer phone number or email', 'info')
      return
    }
    if (!editingCoupon) {
      setVipCustomers(prev => [
        {
          id: `pending-${Date.now()}`,
          coupon_id: 'pending',
          name: vipForm.name.trim() || null,
          phone: vipForm.phone.trim() || null,
          email: vipForm.email.trim() || null,
        },
        ...prev,
      ])
      setVipForm({ name: '', phone: '', email: '' })
      return
    }

    const { error } = await supabase.from('coupon_eligible_customers').insert([{
      coupon_id: editingCoupon.id,
      name: vipForm.name.trim() || null,
      phone: vipForm.phone.trim() || null,
      email: vipForm.email.trim() || null,
    }])
    if (error) {
      showToast(error.message || 'Could not add eligible customer', 'error')
      return
    }
    setVipForm({ name: '', phone: '', email: '' })
    await loadVipCustomers(editingCoupon.id)
    await fetchCoupons()
  }

  const handleRemoveVipCustomer = async (rowId: string) => {
    if (!editingCoupon || rowId.startsWith('pending-')) {
      setVipCustomers(prev => prev.filter(v => v.id !== rowId))
      return
    }
    await supabase.from('coupon_eligible_customers').delete().eq('id', rowId)
    await loadVipCustomers(editingCoupon.id)
    await fetchCoupons()
  }

  const columns: ColumnDef<CouponRow>[] = [
    {
      key: 'code',
      header: 'Promo Code',
      accessor: (c) => (
        <div className="flex flex-col gap-0.5 font-sans">
          <div className="flex items-center gap-2">
            <span className="font-mono font-semibold text-xs text-zinc-900 dark:text-zinc-100">
              {c.code}
            </span>
            {c.is_restricted && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-900/20 dark:text-amber-300 dark:border-amber-800/60">
                VIP ({c.eligible_count || 0})
              </span>
            )}
          </div>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Limit {c.max_uses_per_customer ?? 1} per customer
          </span>
        </div>
      ),
      sortValue: (c) => c.code,
    },
    {
      key: 'value',
      header: 'Discount Value',
      accessor: (c) => (
        <span className="font-medium text-xs text-zinc-800 dark:text-zinc-200 font-sans">
          {c.type === 'percent' ? `${c.value}% Off` : `${formatNaira(c.value)} Off`}
        </span>
      ),
      sortValue: (c) => c.value,
    },
    {
      key: 'min_order_amount',
      header: 'Min. Order',
      accessor: (c) => (
        <span className="text-xs text-zinc-600 dark:text-zinc-400 font-sans">
          {c.min_order_amount && c.min_order_amount > 0 ? formatNaira(c.min_order_amount) : 'No Minimum'}
        </span>
      ),
      sortValue: (c) => c.min_order_amount || 0,
    },
    {
      key: 'uses',
      header: 'Usage',
      accessor: (c) => (
        <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300 font-sans">
          {c.uses} {c.max_uses != null ? `/ ${c.max_uses}` : '/ Unlimited'}
        </span>
      ),
      sortValue: (c) => c.uses,
    },
    {
      key: 'expires_at',
      header: 'Expires',
      accessor: (c) => (
        <span className="text-xs text-zinc-600 dark:text-zinc-400 font-sans">
          {c.expires_at ? formatDate(c.expires_at) : 'No Expiry'}
        </span>
      ),
      sortValue: (c) => c.expires_at || '9999-12-31',
    },
    {
      key: 'is_active',
      header: 'Status',
      accessor: (c) =>
        canEditPromos ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              handleToggleActive(c)
            }}
            className="cursor-pointer border-0 bg-transparent p-0"
            title="Click to toggle active status"
          >
            <StatusBadge
              status={c.is_active ? 'ACTIVE' : 'INACTIVE'}
              customLabel={c.is_active ? 'Active' : 'Paused'}
            />
          </button>
        ) : (
          <StatusBadge
            status={c.is_active ? 'ACTIVE' : 'INACTIVE'}
            customLabel={c.is_active ? 'Active' : 'Paused'}
          />
        ),
      sortValue: (c) => (c.is_active ? 1 : 0),
    },
    ...(canEditPromos
      ? [
          {
            key: 'actions',
            header: 'Actions',
            accessor: (c: CouponRow) => (
              <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                <TableActionButton
                  variant="danger"
                  onClick={() => setConfirmDeleteCoupon(c)}
                  leftIcon={<Trash2 className="w-3 h-3" />}
                >
                  Delete
                </TableActionButton>
              </div>
            ),
          } as ColumnDef<CouponRow>,
        ]
      : []),
  ]

  return (
    <div className="space-y-6 font-sans">
      <PageHeader
        title="Discount & Promo Codes"
        subtitle="Create and manage checkout discount coupon codes, minimum spend rules, redemption caps, and VIP customer restrictions."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={fetchCoupons}
              disabled={loading}
              leftIcon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
              className="h-10 px-4 text-sm font-medium shadow-xs"
            >
              Refresh
            </Button>
            {canEditPromos && (
              <Button
                variant="primary"
                size="sm"
                onClick={openCreateModal}
                leftIcon={<Plus className="w-4 h-4" />}
                className="h-10 px-4 text-sm font-medium shadow-xs"
              >
                New Promo Code
              </Button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <MetricCard
          title="Total Promo Codes"
          value={metrics.total}
          description="Configured coupon codes"
          icon={<Tag className="w-4 h-4 text-primary" />}
        />
        <MetricCard
          title="Active Codes"
          value={metrics.active}
          description="Redeemable at checkout"
          icon={<CheckCircle2 className="w-4 h-4 text-emerald-500" />}
        />
        <MetricCard
          title="Total Redemptions"
          value={metrics.redemptions}
          description="Completed coupon uses"
          icon={<Percent className="w-4 h-4 text-blue-500" />}
        />
        <MetricCard
          title="VIP Restricted"
          value={metrics.restricted}
          description="Customer allowlisted codes"
          icon={<Shield className="w-4 h-4 text-amber-500" />}
        />
      </div>

      <DataTable
        tableId="discount-promo-codes"
        data={coupons}
        columns={columns}
        keyExtractor={(c) => c.id}
        searchable
        searchPlaceholder="Search promo code or discount type..."
        searchFilter={(c, query) => {
          const q = query.toLowerCase().trim()
          return c.code.toLowerCase().includes(q) || c.type.toLowerCase().includes(q)
        }}
        title="Promo Code"
        exportFilename="smokey-promo-codes"
        isLoading={loading}
        onRowClick={canEditPromos ? (c) => openEditModal(c) : undefined}
      />

      {/* Create / Edit Promo Code Modal — one field per line */}
      <Dialog
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingCoupon ? `Edit Promo Code: ${editingCoupon.code}` : 'Create Discount / Promo Code'}
        description="Configure code rules, discount value, and validity window for Mobile PWA checkout."
        maxWidth="lg"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="secondary" type="button" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="promo-code-form" isLoading={saving}>
              {editingCoupon ? 'Update Promo Code' : 'Create Promo Code'}
            </Button>
          </div>
        }
      >
        <form id="promo-code-form" onSubmit={handleSaveCoupon} className="space-y-4 text-xs font-sans">
          <Input
            label="Promo Code"
            placeholder="e.g. SMOKEY15"
            value={form.code}
            onChange={(e) => setForm(prev => ({ ...prev, code: e.target.value.toUpperCase() }))}
            required
            autoFocus
          />

          <Select
            label="Discount Type"
            value={form.type}
            onChange={(e) => setForm(prev => ({ ...prev, type: e.target.value as 'percent' | 'fixed' }))}
            options={[
              { value: 'percent', label: 'Percentage Discount (%)' },
              { value: 'fixed', label: 'Fixed Amount Off (₦)' },
            ]}
          />

          <Input
            label={form.type === 'percent' ? 'Discount Percentage (%)' : 'Discount Amount (₦)'}
            type="number"
            min="1"
            step="any"
            placeholder={form.type === 'percent' ? 'e.g. 15' : 'e.g. 2500'}
            value={form.value}
            onChange={(e) => setForm(prev => ({ ...prev, value: e.target.value }))}
            required
          />

          <Input
            label="Minimum Order Subtotal (₦)"
            type="number"
            min="0"
            placeholder="Leave empty for no minimum order"
            value={form.min_order_amount}
            onChange={(e) => setForm(prev => ({ ...prev, min_order_amount: e.target.value }))}
          />

          <Input
            label="Maximum Total Uses"
            type="number"
            min="1"
            placeholder="Leave empty for unlimited uses"
            value={form.max_uses}
            onChange={(e) => setForm(prev => ({ ...prev, max_uses: e.target.value }))}
          />

          <Input
            label="Max Uses Per Customer"
            type="number"
            min="1"
            value={form.max_uses_per_customer}
            onChange={(e) => setForm(prev => ({ ...prev, max_uses_per_customer: e.target.value }))}
          />

          <SingleDatePicker
            label="Expiration Date"
            value={form.expires_at}
            onChange={(val) => setForm(prev => ({ ...prev, expires_at: val }))}
            placeholder="Select expiration date (optional)..."
          />

          <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-4">
            <Toggle
              checked={form.is_active}
              onChange={(checked) => setForm(prev => ({ ...prev, is_active: checked }))}
              label="Active at Checkout"
              description="Allow customers to apply this promo code right now"
            />
            <Toggle
              checked={form.is_restricted}
              onChange={(checked) => setForm(prev => ({ ...prev, is_restricted: checked }))}
              label="Restrict to VIP Allowlist"
              description="Only customers listed on the VIP List may redeem this code"
            />
          </div>

          {form.is_restricted && (
            <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
              <div className="space-y-0.5">
                <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  VIP Eligible Customers ({vipCustomers.length})
                </h4>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Add customers allowed to redeem this VIP promo code.
                </p>
              </div>

              <Input
                label="Customer Name"
                placeholder="e.g. Adebayo"
                value={vipForm.name}
                onChange={(e) => setVipForm(prev => ({ ...prev, name: e.target.value }))}
              />
              <Input
                label="Phone Number"
                placeholder="e.g. 08031234567"
                value={vipForm.phone}
                onChange={(e) => setVipForm(prev => ({ ...prev, phone: e.target.value }))}
              />
              <Input
                label="Email Address"
                type="email"
                placeholder="e.g. customer@example.com"
                value={vipForm.email}
                onChange={(e) => setVipForm(prev => ({ ...prev, email: e.target.value }))}
              />
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddVipCustomer}
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                >
                  Add Eligible Customer
                </Button>
              </div>

              {vipLoading ? (
                <p className="text-xs text-zinc-500">Loading VIP customers...</p>
              ) : vipCustomers.length === 0 ? (
                <p className="text-xs text-zinc-500">No customers on this allowlist yet.</p>
              ) : (
                <div className="space-y-2 max-h-[200px] overflow-y-auto">
                  {vipCustomers.map(v => (
                    <div key={v.id} className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">{v.name || v.phone || v.email}</div>
                        <div className="text-[11px] text-zinc-500">{[v.phone, v.email].filter(Boolean).join(' • ')}</div>
                      </div>
                      <TableActionButton variant="danger" onClick={() => handleRemoveVipCustomer(v.id)}>
                        Remove
                      </TableActionButton>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </form>
      </Dialog>

      {/* Delete Confirmation Modal */}
      <Dialog
        isOpen={Boolean(confirmDeleteCoupon)}
        onClose={() => setConfirmDeleteCoupon(null)}
        title="Delete Promo Code"
        description={`Are you sure you want to delete "${confirmDeleteCoupon?.code}"? Customers will no longer be able to redeem it.`}
        maxWidth="md"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="secondary" type="button" onClick={() => setConfirmDeleteCoupon(null)}>
              Cancel
            </Button>
            <Button variant="destructive" type="button" isLoading={saving} onClick={handleDeleteCoupon}>
              Delete Promo Code
            </Button>
          </div>
        }
      >
        <p className="text-xs text-zinc-600 dark:text-zinc-300">
          This removes the coupon record from Supabase immediately.
        </p>
      </Dialog>
    </div>
  )
}

export default DiscountPromoCodesPage
