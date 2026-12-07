import React, { useEffect, useState } from 'react'
import {
  Mail,
  MessageSquare,
  Package,
  Phone,
  Send,
  ShoppingBag,
  Sparkles,
  User,
} from 'lucide-react'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { KumoTabs } from '@/components/ui/KumoTabs'
import { StatusBadge, type BadgeStatus } from '@/components/ui/Badge'
import { CopyableText } from '@/components/ui/CopyableText'
import { supabase } from '@/lib/supabase'
import { cn, formatNaira } from '@/lib/utils'
import { SINGLE_EMAIL_TEMPLATES, formatWhatsAppPhone, getTierBadgeStyle } from '@/lib/customerCampaigns'
import { useSmokeyOps } from '@/context/SmokeyOpsContext'

export interface CustomerDirectoryRow {
  agg_id: string
  agg_name: string | null
  agg_email: string | null
  agg_phone: string | null
  agg_orders: number
  agg_total_spent: number
  agg_last_order: string | null
  customer_group: 'vip' | 'standard' | 'regular' | string
  cnt?: number
}

interface OrderItemRow {
  id: string
  item_name?: string | null
  name?: string | null
  quantity: number
  price?: number | null
  unit_price?: number | null
}

interface CustomerOrderRow {
  id: string
  order_number?: string | null
  status?: string | null
  payment_status?: string | null
  total?: number | null
  created_at: string
  delivery_type?: string | null
  delivery_address?: string | null
  order_items?: OrderItemRow[]
}

export interface CustomerProfileModalProps {
  customer: CustomerDirectoryRow | null
  initialTab?: 'orders' | 'email'
  canManage: boolean
  onClose: () => void
  onEmailUpdated?: (customerId: string, newEmail: string) => void
}

function mapOrderStatusToBadge(rawStatus?: string | null): BadgeStatus {
  const s = (rawStatus || '').toLowerCase().trim()
  switch (s) {
    case 'delivered':
    case 'completed':
      return 'DELIVERED'
    case 'out_for_delivery':
    case 'in_transit':
    case 'dispatched':
      return 'IN_TRANSIT'
    case 'ready':
    case 'packed':
      return 'READY_FOR_DISPATCH'
    case 'preparing':
    case 'cooking':
      return 'COOKING'
    case 'confirmed':
    case 'pending':
      return 'PENDING'
    case 'cancelled':
      return 'CANCELLED'
    default:
      return 'PENDING'
  }
}

interface InnerProps {
  customer: CustomerDirectoryRow
  initialTab: 'orders' | 'email'
  canManage: boolean
  onClose: () => void
  onEmailUpdated?: (customerId: string, newEmail: string) => void
}

const CustomerProfileModalContent: React.FC<InnerProps> = ({
  customer,
  initialTab,
  canManage,
  onClose,
  onEmailUpdated,
}) => {
  const { showToast } = useSmokeyOps()
  const [activeTab, setActiveTab] = useState<'orders' | 'email'>(initialTab)
  const [orders, setOrders] = useState<CustomerOrderRow[]>([])
  const [ordersLoading, setOrdersLoading] = useState(true)

  const [templateId, setTemplateId] = useState(SINGLE_EMAIL_TEMPLATES[0].id)
  const [recipientEmail, setRecipientEmail] = useState((customer.agg_email || '').trim())
  const [subject, setSubject] = useState(SINGLE_EMAIL_TEMPLATES[0].subject)
  const [body, setBody] = useState(SINGLE_EMAIL_TEMPLATES[0].body)
  const [sendingEmail, setSendingEmail] = useState(false)

  useEffect(() => {
    let active = true

    const fetchOrders = async () => {
      try {
        const filters: string[] = []
        const cleanPhone = (customer.agg_phone || '').trim().replace(/"/g, '')
        const cleanEmail = (customer.agg_email || '').trim().replace(/"/g, '')
        const cleanName = (customer.agg_name || '').trim().replace(/"/g, '')

        if (cleanPhone) filters.push(`customer_phone.eq."${cleanPhone}"`)
        if (cleanEmail) filters.push(`customer_email.eq."${cleanEmail}"`)
        if (filters.length === 0 && cleanName) filters.push(`customer_name.eq."${cleanName}"`)

        let query = supabase
          .from('orders')
          .select('id, order_number, status, payment_status, total, created_at, delivery_type, delivery_address, order_items(*)')
          .is('deleted_at', null)
          .order('created_at', { ascending: false })
          .limit(50)

        if (filters.length > 0) {
          query = query.or(filters.join(','))
        } else {
          query = query.eq('id', '__none__')
        }

        const { data, error } = await query
        if (!active) return
        if (error) throw error
        setOrders((data as CustomerOrderRow[]) || [])
      } catch (err) {
        if (!active) return
        const msg = err instanceof Error ? err.message : 'Failed to load order history'
        showToast(msg, 'error', 'Customer Orders')
      } finally {
        if (active) setOrdersLoading(false)
      }
    }

    void fetchOrders()
    return () => {
      active = false
    }
  }, [customer.agg_email, customer.agg_name, customer.agg_phone, showToast])

  const handleTemplateChange = (nextTemplateId: string) => {
    setTemplateId(nextTemplateId)
    const found = SINGLE_EMAIL_TEMPLATES.find(t => t.id === nextTemplateId)
    if (found) {
      setSubject(found.subject)
      setBody(found.body)
    }
  }

  const handleSendDirectEmail = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canManage) {
      showToast('You do not have permission to email customers.', 'error', 'Permission Denied')
      return
    }
    const cleanEmail = recipientEmail.trim()
    if (!cleanEmail) {
      showToast('Enter a recipient email address first.', 'error', 'Missing Email')
      return
    }
    if (!subject.trim() || !body.trim()) {
      showToast('Subject and message body are required.', 'error', 'Incomplete Message')
      return
    }

    setSendingEmail(true)
    try {
      const { data, error } = await supabase.functions.invoke('send-campaign', {
        body: {
          subject: subject.trim(),
          body: body.trim(),
          recipients: [{ email: cleanEmail, name: customer.agg_name || 'Customer' }],
        },
      })

      if (error) throw error
      if (data && typeof data.failed === 'number' && data.failed > 0 && !(data.sent > 0)) {
        throw new Error('Delivery failed via email provider')
      }

      if (cleanEmail !== (customer.agg_email || '').trim() && onEmailUpdated) {
        onEmailUpdated(customer.agg_id, cleanEmail)
      }

      showToast(`Email sent to ${cleanEmail}`, 'success', 'Direct Email Sent')
      setActiveTab('orders')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send email'
      showToast(msg, 'error', 'Email Delivery Failed')
    } finally {
      setSendingEmail(false)
    }
  }

  const tierStyle = getTierBadgeStyle(customer.customer_group)
  const avgOrderValue =
    customer.agg_orders > 0 ? Math.round((customer.agg_total_spent || 0) / customer.agg_orders) : 0
  const waPhone = formatWhatsAppPhone(customer.agg_phone)

  return (
    <div className="space-y-5">
      {/* Top Identity & KPI Summary */}
      <div className="rounded-xl border border-kumo-line bg-kumo-canvas p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="h-11 w-11 rounded-full bg-[#c0201f]/10 text-[#c0201f] flex items-center justify-center shrink-0 border border-[#c0201f]/20">
              <User className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-kumo-default truncate">
                  {customer.agg_name || 'Guest Customer'}
                </h3>
                <span className={cn('px-2 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide', tierStyle.className)}>
                  {tierStyle.label}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs text-kumo-subtle">
                {customer.agg_email ? (
                  <CopyableText value={customer.agg_email} />
                ) : (
                  <span className="italic text-kumo-subtle">No email recorded</span>
                )}
                {customer.agg_phone ? (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3 h-3" />
                    <CopyableText value={customer.agg_phone} mono />
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {waPhone && (
              <a
                href={`https://wa.me/${waPhone}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                WhatsApp
              </a>
            )}
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Mail className="w-3.5 h-3.5" />}
              onClick={() => setActiveTab('email')}
            >
              Email
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-kumo-line">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-kumo-subtle font-semibold">Lifetime Spend</div>
            <div className="text-sm font-bold text-kumo-default mt-0.5">{formatNaira(customer.agg_total_spent || 0)}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-kumo-subtle font-semibold">Orders</div>
            <div className="text-sm font-bold text-kumo-default mt-0.5">{customer.agg_orders || 0}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-kumo-subtle font-semibold">Avg Order Value</div>
            <div className="text-sm font-bold text-kumo-default mt-0.5">{formatNaira(avgOrderValue)}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-kumo-subtle font-semibold">Last Order</div>
            <div className="text-sm font-bold text-kumo-default mt-0.5">
              {customer.agg_last_order
                ? new Date(customer.agg_last_order).toLocaleDateString('en-NG', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })
                : '—'}
            </div>
          </div>
        </div>
      </div>

      {/* Mode Switcher */}
      <KumoTabs
        size="sm"
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as 'orders' | 'email')}
        tabs={[
          { id: 'orders', label: 'Order History', badge: ordersLoading ? '…' : orders.length },
          { id: 'email', label: 'Send Direct Email' },
        ]}
      />

      {activeTab === 'orders' ? (
        <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
          {ordersLoading ? (
            <div className="py-12 text-center text-xs text-kumo-subtle">Loading customer order history…</div>
          ) : orders.length === 0 ? (
            <div className="py-12 text-center rounded-xl border border-dashed border-kumo-line">
              <ShoppingBag className="w-8 h-8 text-kumo-subtle mx-auto mb-2 opacity-50" />
              <p className="text-sm font-medium text-kumo-default">No orders found</p>
              <p className="text-xs text-kumo-subtle mt-1">Matching active orders for this customer will appear here.</p>
            </div>
          ) : (
            orders.map((order) => (
              <div
                key={order.id}
                className="rounded-xl border border-kumo-line bg-kumo-base p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-kumo-default">
                      #{order.order_number || order.id.slice(0, 8)}
                    </span>
                    <StatusBadge status={mapOrderStatusToBadge(order.status)} size="sm" />
                    {order.delivery_type && (
                      <span className="text-[11px] uppercase font-medium px-2 py-0.5 rounded bg-kumo-fill text-kumo-subtle">
                        {order.delivery_type}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-kumo-subtle">
                      {new Date(order.created_at).toLocaleString('en-NG', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <span className="text-sm font-bold text-kumo-default">
                      {formatNaira(order.total || 0)}
                    </span>
                  </div>
                </div>

                {order.delivery_address && (
                  <p className="text-xs text-kumo-subtle truncate">
                    Address: {order.delivery_address}
                  </p>
                )}

                {order.order_items && order.order_items.length > 0 && (
                  <div className="pt-2 border-t border-kumo-line/60 flex flex-wrap gap-1.5">
                    {order.order_items.map((item) => (
                      <span
                        key={item.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-kumo-canvas border border-kumo-line text-[11px] text-kumo-default"
                      >
                        <Package className="w-3 h-3 text-kumo-subtle" />
                        <span className="font-semibold">{item.quantity}x</span>
                        <span>{item.item_name || item.name || 'Menu Item'}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        <form onSubmit={handleSendDirectEmail} className="space-y-4">
          {!canManage && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              Read-only access: `Manage Customers & Email Campaigns` permission is required to send emails.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Quick Template"
              value={templateId}
              onChange={(e) => handleTemplateChange(e.target.value)}
              options={SINGLE_EMAIL_TEMPLATES.map((t) => ({ value: t.id, label: t.label }))}
              disabled={!canManage}
            />
            <Input
              label="Recipient Email"
              type="email"
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              placeholder="customer@example.com"
              required
              disabled={!canManage}
            />
          </div>

          <Input
            label="Subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Email subject line"
            required
            disabled={!canManage}
          />

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-[12px] font-semibold text-kumo-strong">
                Message Body
              </label>
              <span className="inline-flex items-center gap-1 text-[11px] text-kumo-subtle">
                <Sparkles className="w-3 h-3 text-[#c0201f]" />
                Supports {'{{name}}'} merge tag
              </span>
            </div>
            <textarea
              rows={7}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              disabled={!canManage}
              className="w-full rounded-lg border border-kumo-line bg-kumo-base px-3 py-2 text-sm text-kumo-default placeholder:text-kumo-subtle focus:outline-none focus:ring-2 focus:ring-[#c0201f]/40 disabled:opacity-60"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-kumo-line">
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>
              Close
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={sendingEmail}
              disabled={!canManage || sendingEmail}
              leftIcon={<Send className="w-3.5 h-3.5" />}
            >
              Send Email
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}

export const CustomerProfileModal: React.FC<CustomerProfileModalProps> = ({
  customer,
  initialTab = 'orders',
  canManage,
  onClose,
  onEmailUpdated,
}) => {
  return (
    <Dialog
      isOpen={Boolean(customer)}
      onClose={onClose}
      title={customer ? `Customer Profile — ${customer.agg_name || 'Guest Customer'}` : 'Customer Profile'}
      description="Order timeline, spending summary, and direct email outreach."
      maxWidth="3xl"
    >
      {customer && (
        <CustomerProfileModalContent
          key={`${customer.agg_id}-${initialTab}`}
          customer={customer}
          initialTab={initialTab}
          canManage={canManage}
          onClose={onClose}
          onEmailUpdated={onEmailUpdated}
        />
      )}
    </Dialog>
  )
}
