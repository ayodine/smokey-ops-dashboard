import React, { useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  GripVertical,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Monitor,
  MousePointerClick,
  Pencil,
  Plus,
  RefreshCw,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useSmokeyOps } from '@/context/SmokeyOpsContext'
import { PageHeader } from '@/components/ui/PageHeader'
import { MetricCard } from '@/components/ui/MetricCard'
import { KumoTabs } from '@/components/ui/KumoTabs'
import { StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Toggle } from '@/components/ui/Toggle'
import { Dialog } from '@/components/ui/Dialog'
import { DateTimePicker } from '@/components/ui/DateTimePicker'
import { FileUpload } from '@/components/ui/FileUpload'
import { AdPlacementPreview } from './AdPlacementPreview'

export type AdPlacement = 'popup_overlay' | 'heading_banner' | 'inline_product'
export type AdDeviceTarget = 'all' | 'mobile_pwa' | 'desktop'
export type AdFrequencyCap = 'once_per_session' | 'once_per_day' | 'every_visit' | 'once_ever'

export interface PopupBanner {
  id: string
  title: string
  image_url: string
  mobile_image_url?: string | null
  cta_label: string
  link_to: string
  placement: AdPlacement
  target_devices: AdDeviceTarget
  target_pages: string[]
  inline_after_row: number
  sort_order: number
  display_delay_seconds: number
  frequency_cap: AdFrequencyCap
  starts_at?: string | null
  ends_at?: string | null
  is_active: boolean
  impressions_count: number
  clicks_count: number
  dismissals_count: number
  created_at?: string
  updated_at?: string
}

const PLACEMENT_META: Record<AdPlacement, { label: string; short: string; desc: string }> = {
  popup_overlay: {
    label: 'Pop-up Overlay',
    short: 'Pop-up Overlay',
    desc: 'Dynamic frame matching your uploaded flyer size (top-right × & CTA below)',
  },
  heading_banner: {
    label: 'Heading Banner',
    short: 'Heading Banner',
    desc: 'Landscape promo banner (16:9 mobile · 21:9 desktop) pinned above content',
  },
  inline_product: {
    label: 'Inline Product Banner',
    short: 'Inline Product',
    desc: 'Landscape grid banner (2:1 mobile · 3:1 desktop) between product rows',
  },
}

const FREQUENCY_OPTIONS = [
  { value: 'once_per_session', label: 'Once per session' },
  { value: 'once_per_day', label: 'Once every 24 hours' },
  { value: 'every_visit', label: 'Every page visit' },
  { value: 'once_ever', label: 'Once per customer' },
]

const PAGE_TARGETS = [
  { id: 'all', label: 'All Pages' },
  { id: '/', label: 'Home' },
  { id: '/menu', label: 'Menu & Shop' },
  { id: '/cart', label: 'Cart' },
  { id: '/orders', label: 'Orders' },
  { id: '/about', label: 'About' },
  { id: '/faq', label: 'FAQ' },
]

const LINK_PRESETS = [
  { value: '/menu', label: 'Full Menu (/menu)' },
  { value: '/menu?category=guineafowl', label: 'Guinea Fowl (/menu?category=guineafowl)' },
  { value: '/menu?category=foods', label: 'Rice (/menu?category=foods)' },
  { value: '/menu?category=combo', label: 'Combos & Packs (/menu?category=combo)' },
  { value: '/menu?category=chicken', label: 'Chicken (/menu?category=chicken)' },
  { value: '/menu?category=drinks', label: 'Drinks (/menu?category=drinks)' },
  { value: '/menu?category=sides', label: 'Sides & Extras (/menu?category=sides)' },
  { value: '__custom__', label: 'Custom Path / External URL' },
]

function getAdLifecycleStatus(banner: PopupBanner, nowMs = Date.now()): {
  key: 'live' | 'scheduled' | 'expired' | 'paused'
  label: string
  variant: 'emerald' | 'blue' | 'amber' | 'zinc'
} {
  if (!banner.is_active) {
    return { key: 'paused', label: 'Paused', variant: 'zinc' }
  }
  const startMs = banner.starts_at ? new Date(banner.starts_at).getTime() : null
  const endMs = banner.ends_at ? new Date(banner.ends_at).getTime() : null
  if (startMs && Number.isFinite(startMs) && nowMs < startMs) {
    return { key: 'scheduled', label: 'Scheduled', variant: 'blue' }
  }
  if (endMs && Number.isFinite(endMs) && nowMs > endMs) {
    return { key: 'expired', label: 'Expired', variant: 'amber' }
  }
  return { key: 'live', label: 'Live', variant: 'emerald' }
}

function toDatetimeLocalValue(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function parseScheduleDateTimeToIso(raw?: string | null): string | null {
  const val = String(raw || '').trim()
  if (!val) return null

  const dateMatch = val.match(/(\d{4})-(\d{2})-(\d{2})/)
  if (dateMatch) {
    const year = Number(dateMatch[1])
    const month = Number(dateMatch[2]) - 1
    const day = Number(dateMatch[3])
    let hours = 10
    let minutes = 0

    const timeMatch = val.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i)
    if (timeMatch) {
      hours = Number(timeMatch[1])
      minutes = Number(timeMatch[2])
      const mer = timeMatch[3]?.toUpperCase()
      if (mer === 'PM' && hours < 12) hours += 12
      if (mer === 'AM' && hours === 12) hours = 0
    }

    const parsed = new Date(year, month, day, hours, minutes, 0, 0)
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString()
    }
  }

  const fallback = new Date(val)
  return Number.isNaN(fallback.getTime()) ? null : fallback.toISOString()
}

export const PopupBannersPage: React.FC = () => {
  const { showToast, hasPermission } = useSmokeyOps()
  const canEditBanners = hasPermission('perm_banners_edit')

  const [banners, setBanners] = useState<PopupBanner[]>([])
  const [linkPresets, setLinkPresets] = useState(LINK_PRESETS)
  const [loading, setLoading] = useState(true)
  const [placementTab, setPlacementTab] = useState<'all' | AdPlacement>('all')
  const [deviceFilter, setDeviceFilter] = useState<'all' | AdDeviceTarget>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'live' | 'scheduled' | 'paused' | 'expired'>('all')

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [modalTab, setModalTab] = useState<'creative' | 'placement' | 'schedule'>('creative')
  const [showUrlInputs, setShowUrlInputs] = useState(false)
  const [useMobileOverride, setUseMobileOverride] = useState(false)
  const [modalPreviewDevice, setModalPreviewDevice] = useState<'mobile_pwa' | 'desktop'>('mobile_pwa')
  const [editingBanner, setEditingBanner] = useState<PopupBanner | null>(null)
  const [previewBanner, setPreviewBanner] = useState<PopupBanner | null>(null)
  const [previewDevice, setPreviewDevice] = useState<'mobile_pwa' | 'desktop'>('mobile_pwa')

  const [saving, setSaving] = useState(false)
  const [uploadingDesktop, setUploadingDesktop] = useState(false)
  const [uploadingMobile, setUploadingMobile] = useState(false)
  const [draggingId, setDraggingId] = useState<string | null>(null)

  const [form, setForm] = useState({
    title: '',
    image_url: '',
    mobile_image_url: '',
    cta_label: 'View Offer',
    link_to: '/menu',
    placement: 'popup_overlay' as AdPlacement,
    target_devices: 'all' as AdDeviceTarget,
    target_pages: ['all'] as string[],
    inline_after_row: '2',
    sort_order: '0',
    display_delay_seconds: '2',
    frequency_cap: 'once_per_session' as AdFrequencyCap,
    starts_at: '',
    ends_at: '',
    is_active: true,
  })

  const fetchBanners = async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('popup_banners')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false })

    if (error) {
      showToast(`Could not load ad banners: ${error.message}`, 'error')
    } else {
      setBanners((data || []) as PopupBanner[])
    }
    setLoading(false)
  }

  useEffect(() => {
    fetchBanners()
    supabase
      .from('categories')
      .select('id, label, parent_id, sort_order, is_active')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('label', { ascending: true })
      .then(({ data }) => {
        if (!Array.isArray(data) || data.length === 0) return
        const byId = new Map(data.map((c: any) => [c.id, c]))
        setLinkPresets([
          { value: '/menu', label: 'Full Menu (/menu)' },
          ...data.map((c: any) => {
            const parent = c.parent_id ? byId.get(c.parent_id) : null
            const display = parent ? `${parent.label} > ${c.label}` : c.label
            return { value: `/menu?category=${c.id}`, label: `${display} (/menu?category=${c.id})` }
          }),
          { value: '__custom__', label: 'Custom Path / External URL' },
        ])
      })
  }, [])

  const openCreateModal = () => {
    setEditingBanner(null)
    setModalTab('creative')
    setShowUrlInputs(false)
    setUseMobileOverride(false)
    setModalPreviewDevice('mobile_pwa')
    setForm({
      title: '',
      image_url: '',
      mobile_image_url: '',
      cta_label: 'View Offer',
      link_to: '/menu',
      placement: placementTab === 'all' ? 'popup_overlay' : placementTab,
      target_devices: 'all',
      target_pages: ['all'],
      inline_after_row: '2',
      sort_order: String(banners.length),
      display_delay_seconds: '2',
      frequency_cap: 'once_per_session',
      starts_at: '',
      ends_at: '',
      is_active: true,
    })
    setIsModalOpen(true)
  }

  const openEditModal = (banner: PopupBanner) => {
    setEditingBanner(banner)
    setModalTab('creative')
    setShowUrlInputs(false)
    setUseMobileOverride(Boolean(banner.mobile_image_url))
    setModalPreviewDevice(banner.target_devices === 'desktop' ? 'desktop' : 'mobile_pwa')
    setForm({
      title: banner.title || '',
      image_url: banner.image_url || '',
      mobile_image_url: banner.mobile_image_url || '',
      cta_label: banner.cta_label ?? 'View Offer',
      link_to: banner.link_to || '/menu',
      placement: (banner.placement || 'popup_overlay') as AdPlacement,
      target_devices: (banner.target_devices || 'all') as AdDeviceTarget,
      target_pages: Array.isArray(banner.target_pages) && banner.target_pages.length > 0 ? banner.target_pages : ['all'],
      inline_after_row: String(banner.inline_after_row ?? 2),
      sort_order: String(banner.sort_order ?? 0),
      display_delay_seconds: String(banner.display_delay_seconds ?? 2),
      frequency_cap: (banner.frequency_cap || 'once_per_session') as AdFrequencyCap,
      starts_at: toDatetimeLocalValue(banner.starts_at),
      ends_at: toDatetimeLocalValue(banner.ends_at),
      is_active: Boolean(banner.is_active),
    })
    setIsModalOpen(true)
  }

  const uploadBannerFile = async (files: File[], targetField: 'image_url' | 'mobile_image_url') => {
    const file = files?.[0]
    if (!file) return
    const setBusy = targetField === 'image_url' ? setUploadingDesktop : setUploadingMobile
    setBusy(true)
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'png'
      const prefix = targetField === 'image_url' ? 'flyer' : 'mobile-flyer'
      const filePath = `popup-banners/${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`
      const { error: uploadErr } = await supabase.storage
        .from('product-images')
        .upload(filePath, file, { upsert: true, contentType: file.type })

      if (uploadErr) {
        console.warn('[PopupBannersPage] Storage upload warning, keeping preview data URL:', uploadErr)
        return
      }

      const { data: urlData } = supabase.storage.from('product-images').getPublicUrl(filePath)
      setForm((prev) => ({ ...prev, [targetField]: urlData.publicUrl }))
      showToast(targetField === 'image_url' ? 'Flyer image uploaded' : 'Mobile flyer uploaded', 'success')
    } catch (err) {
      console.warn('[PopupBannersPage] Banner storage upload failed:', err)
    } finally {
      setBusy(false)
    }
  }

  const toggleTargetPage = (pageId: string) => {
    setForm((prev) => {
      if (pageId === 'all') {
        return { ...prev, target_pages: ['all'] }
      }
      const withoutAll = prev.target_pages.filter((p) => p !== 'all')
      const exists = withoutAll.includes(pageId)
      const next = exists ? withoutAll.filter((p) => p !== pageId) : [...withoutAll, pageId]
      return { ...prev, target_pages: next.length === 0 ? ['all'] : next }
    })
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.image_url.trim()) {
      setModalTab('creative')
      showToast('Please upload a designed flyer image or paste an image URL.', 'error')
      return
    }
    setSaving(true)

    const payload = {
      title: form.title.trim() || 'Promotional Ad',
      image_url: form.image_url.trim(),
      mobile_image_url: useMobileOverride ? form.mobile_image_url.trim() || null : null,
      cta_label: form.cta_label.trim(),
      link_to: form.link_to.trim() || '/menu',
      placement: form.placement,
      target_devices: form.target_devices,
      target_pages: form.target_pages.length > 0 ? form.target_pages : ['all'],
      inline_after_row: Math.max(1, Number(form.inline_after_row) || 2),
      sort_order: Number(form.sort_order) || 0,
      display_delay_seconds: Math.max(0, Number(form.display_delay_seconds) || 0),
      frequency_cap: form.frequency_cap,
      starts_at: parseScheduleDateTimeToIso(form.starts_at),
      ends_at: parseScheduleDateTimeToIso(form.ends_at),
      is_active: form.is_active,
      updated_at: new Date().toISOString(),
    }

    const { error } = editingBanner
      ? await supabase.from('popup_banners').update(payload).eq('id', editingBanner.id)
      : await supabase.from('popup_banners').insert(payload)

    setSaving(false)
    if (error) {
      showToast(`Failed to save ad campaign: ${error.message}`, 'error')
      return
    }

    showToast(editingBanner ? 'Ad campaign updated' : 'Ad campaign published', 'success')
    setIsModalOpen(false)
    fetchBanners()
  }

  const handleToggleActive = async (banner: PopupBanner, nextChecked: boolean) => {
    setBanners((prev) => prev.map((b) => (b.id === banner.id ? { ...b, is_active: nextChecked } : b)))
    const { error } = await supabase
      .from('popup_banners')
      .update({ is_active: nextChecked, updated_at: new Date().toISOString() })
      .eq('id', banner.id)

    if (error) {
      showToast(`Could not update ad status: ${error.message}`, 'error')
      setBanners((prev) => prev.map((b) => (b.id === banner.id ? { ...b, is_active: !nextChecked } : b)))
    }
  }

  const handleDuplicate = async (banner: PopupBanner) => {
    const payload = {
      title: `${banner.title || 'Ad'} (Copy)`,
      image_url: banner.image_url,
      mobile_image_url: banner.mobile_image_url || null,
      cta_label: banner.cta_label ?? 'View Offer',
      link_to: banner.link_to || '/menu',
      placement: banner.placement || 'popup_overlay',
      target_devices: banner.target_devices || 'all',
      target_pages: banner.target_pages || ['all'],
      inline_after_row: banner.inline_after_row ?? 2,
      sort_order: banners.length,
      display_delay_seconds: banner.display_delay_seconds ?? 2,
      frequency_cap: banner.frequency_cap || 'once_per_session',
      starts_at: banner.starts_at || null,
      ends_at: banner.ends_at || null,
      is_active: false,
    }
    const { error } = await supabase.from('popup_banners').insert(payload)
    if (error) {
      showToast(`Failed to duplicate ad: ${error.message}`, 'error')
      return
    }
    showToast('Ad duplicated (paused by default)', 'success')
    fetchBanners()
  }

  const handleDelete = async (banner: PopupBanner) => {
    if (!window.confirm(`Delete ad banner "${banner.title || 'Untitled'}"?`)) return
    const { error } = await supabase.from('popup_banners').delete().eq('id', banner.id)
    if (error) {
      showToast(`Delete failed: ${error.message}`, 'error')
      return
    }
    showToast('Ad banner removed', 'success')
    setBanners((prev) => prev.filter((b) => b.id !== banner.id))
  }

  const persistSequence = async (reordered: PopupBanner[]) => {
    const normalized = reordered.map((b, i) => ({ ...b, sort_order: i }))
    setBanners(normalized)
    await Promise.all(
      normalized.map((b) =>
        supabase.from('popup_banners').update({ sort_order: b.sort_order }).eq('id', b.id)
      )
    )
  }

  const handleMoveInFiltered = async (bannerId: string, direction: -1 | 1) => {
    const visibleIds = filteredBanners.map((b) => b.id)
    const visIdx = visibleIds.indexOf(bannerId)
    const swapIdx = visIdx + direction
    if (visIdx < 0 || swapIdx < 0 || swapIdx >= visibleIds.length) return

    const otherId = visibleIds[swapIdx]
    const fullIdxA = banners.findIndex((b) => b.id === bannerId)
    const fullIdxB = banners.findIndex((b) => b.id === otherId)
    if (fullIdxA < 0 || fullIdxB < 0) return

    const next = [...banners]
    const temp = next[fullIdxA]
    next[fullIdxA] = next[fullIdxB]
    next[fullIdxB] = temp
    await persistSequence(next)
  }

  const handleDropOnRow = async (targetId: string) => {
    if (!draggingId || draggingId === targetId) {
      setDraggingId(null)
      return
    }
    const fromIdx = banners.findIndex((b) => b.id === draggingId)
    const toIdx = banners.findIndex((b) => b.id === targetId)
    setDraggingId(null)
    if (fromIdx < 0 || toIdx < 0) return

    const next = [...banners]
    const [moved] = next.splice(fromIdx, 1)
    next.splice(toIdx, 0, moved)
    await persistSequence(next)
  }

  const placementCounts = useMemo(() => {
    const counts = { all: banners.length, popup_overlay: 0, heading_banner: 0, inline_product: 0 }
    banners.forEach((b) => {
      const p = (b.placement || 'popup_overlay') as AdPlacement
      if (p in counts) counts[p] += 1
    })
    return counts
  }, [banners])

  const filteredBanners = useMemo(() => {
    return banners.filter((b) => {
      if (placementTab !== 'all' && b.placement !== placementTab) return false
      if (deviceFilter !== 'all' && b.target_devices !== deviceFilter && b.target_devices !== 'all') return false
      if (statusFilter !== 'all' && getAdLifecycleStatus(b).key !== statusFilter) return false
      return true
    })
  }, [banners, placementTab, deviceFilter, statusFilter])

  const kpis = useMemo(() => {
    const active = banners.filter((b) => getAdLifecycleStatus(b).key === 'live').length
    const impressions = banners.reduce((s, b) => s + Number(b.impressions_count || 0), 0)
    const clicks = banners.reduce((s, b) => s + Number(b.clicks_count || 0), 0)
    const ctr = impressions > 0 ? ((clicks / impressions) * 100).toFixed(1) : '0.0'
    return { active, impressions, clicks, ctr }
  }, [banners])

  const presetValues = new Set(linkPresets.filter((p) => p.value !== '__custom__').map((p) => p.value))
  const selectedLinkPreset = presetValues.has(form.link_to) ? form.link_to : '__custom__'

  return (
    <div className="space-y-6 font-sans">
      <PageHeader
        title="Pop-up & Ad Banners"
        subtitle="Upload designed flyers and control their placement (Pop-up Overlay, Heading Banner, or Inline Product Grid), device target, and slide order."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="md" onClick={fetchBanners} disabled={loading}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            {canEditBanners && (
              <Button variant="primary" size="md" onClick={openCreateModal}>
                <Plus className="w-4 h-4" />
                Create Ad Banner
              </Button>
            )}
          </div>
        }
      />

      {/* KPI Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="Live Ad Campaigns"
          value={kpis.active}
          subtext={`${banners.length} total configured`}
          icon={<Sparkles className="w-4 h-4 text-kumo-brand" />}
          sparklineType="flat"
        />
        <MetricCard
          title="Total Impressions"
          value={kpis.impressions.toLocaleString()}
          subtext="Across Mobile PWA & Desktop"
          icon={<Eye className="w-4 h-4 text-blue-600" />}
        />
        <MetricCard
          title="Total Offer Clicks"
          value={kpis.clicks.toLocaleString()}
          subtext="CTA & flyer taps"
          icon={<MousePointerClick className="w-4 h-4 text-emerald-600" />}
        />
        <MetricCard
          title="Average CTR"
          value={`${kpis.ctr}%`}
          subtext="Clicks / impressions"
          icon={<Layers className="w-4 h-4 text-amber-600" />}
        />
      </div>

      {/* Placement Tabs + Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <KumoTabs
          activeTab={placementTab}
          onChange={(id) => setPlacementTab(id as 'all' | AdPlacement)}
          tabs={[
            { id: 'all', label: 'All Ads', badge: placementCounts.all },
            { id: 'popup_overlay', label: 'Pop-up Overlay', badge: placementCounts.popup_overlay },
            { id: 'heading_banner', label: 'Heading Banner', badge: placementCounts.heading_banner },
            { id: 'inline_product', label: 'Inline Product', badge: placementCounts.inline_product },
          ]}
        />

        <div className="flex items-center gap-2 flex-wrap">
          <div className="w-44">
            <Select
              size="sm"
              value={deviceFilter}
              onChange={(e) => setDeviceFilter(e.target.value as 'all' | AdDeviceTarget)}
              options={[
                { value: 'all', label: 'Device: All' },
                { value: 'mobile_pwa', label: 'Device: Mobile PWA' },
                { value: 'desktop', label: 'Device: Desktop' },
              ]}
            />
          </div>
          <div className="w-40">
            <Select
              size="sm"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              options={[
                { value: 'all', label: 'Status: All' },
                { value: 'live', label: 'Status: Live' },
                { value: 'scheduled', label: 'Status: Scheduled' },
                { value: 'paused', label: 'Status: Paused' },
                { value: 'expired', label: 'Status: Expired' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Ad Sequence List */}
      {loading ? (
        <div className="p-8 text-center text-xs text-kumo-subtle border border-kumo-line rounded-xl bg-kumo-surface">
          Loading ad banners...
        </div>
      ) : filteredBanners.length === 0 ? (
        <div className="p-10 text-center border border-dashed border-kumo-line rounded-xl bg-kumo-surface space-y-2.5">
          <ImageIcon className="w-10 h-10 mx-auto text-kumo-subtle opacity-60" />
          <p className="text-sm font-semibold text-kumo-strong">No ad banners match this view</p>
          <p className="text-xs text-kumo-subtle max-w-md mx-auto">
            Upload your already-designed flyer artwork to show a Pop-up Overlay (carousel slider with top-right × and CTA), Heading Banner, or Inline Product Banner.
          </p>
          {canEditBanners && (
            <div className="pt-1">
              <Button variant="primary" size="sm" onClick={openCreateModal}>
                <Plus className="w-3.5 h-3.5" />
                Create Ad Banner
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-kumo-line bg-kumo-base divide-y divide-kumo-line overflow-hidden shadow-2xs">
          {filteredBanners.map((banner, idx) => {
            const lifecycle = getAdLifecycleStatus(banner)
            const placementMeta = PLACEMENT_META[banner.placement || 'popup_overlay']
            const ctr =
              banner.impressions_count > 0
                ? ((banner.clicks_count / banner.impressions_count) * 100).toFixed(1)
                : '0.0'

            return (
              <div
                key={banner.id}
                draggable={canEditBanners}
                onDragStart={() => setDraggingId(banner.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleDropOnRow(banner.id)}
                onDragEnd={() => setDraggingId(null)}
                className={`p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4 transition-colors ${
                  draggingId === banner.id ? 'bg-kumo-tint/80 opacity-70' : 'hover:bg-kumo-tint/30'
                }`}
              >
                {/* Left: Sequence Handle + Artwork Preview + Details */}
                <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2 shrink-0">
                    {canEditBanners && (
                      <GripVertical className="w-4 h-4 text-kumo-subtle cursor-grab shrink-0" aria-hidden="true" />
                    )}
                    <span className="w-7 h-7 rounded-lg bg-kumo-tint border border-kumo-line text-xs font-bold text-kumo-strong inline-flex items-center justify-center tabular-nums">
                      #{idx + 1}
                    </span>
                  </div>

                  <div className="w-24 h-16 rounded-lg overflow-hidden border border-kumo-line bg-zinc-100 dark:bg-zinc-900 shrink-0">
                    <img
                      src={banner.image_url}
                      alt={banner.title || 'Ad flyer'}
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-semibold text-kumo-strong truncate">
                        {banner.title || 'Promotional Ad'}
                      </h3>
                      <StatusBadge
                        status={lifecycle.label.toUpperCase()}
                        label={lifecycle.label}
                        variant={lifecycle.variant}
                      />
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-kumo-tint text-kumo-strong border border-kumo-line">
                        <LayoutTemplate className="w-3 h-3 text-kumo-subtle" />
                        {placementMeta?.short || banner.placement}
                        {banner.placement === 'inline_product' && ` · After Row ${banner.inline_after_row || 2}`}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-kumo-canvas text-kumo-subtle border border-kumo-line">
                        {banner.target_devices === 'mobile_pwa' ? (
                          <>
                            <Smartphone className="w-3 h-3" /> Mobile PWA
                          </>
                        ) : banner.target_devices === 'desktop' ? (
                          <>
                            <Monitor className="w-3 h-3" /> Desktop
                          </>
                        ) : (
                          'All Devices'
                        )}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 flex-wrap text-xs text-kumo-subtle">
                      <span className="truncate max-w-[260px]">
                        Link: <span className="font-mono text-kumo-default">{banner.link_to || '/menu'}</span>
                      </span>
                      {banner.cta_label && (
                        <span>
                          CTA: <strong className="text-kumo-strong">{banner.cta_label}</strong>
                        </span>
                      )}
                      {banner.placement !== 'inline_product' && (
                        <span>
                          Pages:{' '}
                          {banner.target_pages?.includes('all')
                            ? 'All'
                            : (banner.target_pages || []).join(', ')}
                        </span>
                      )}
                      <span>
                        <strong className="text-kumo-strong tabular-nums">
                          {Number(banner.impressions_count || 0).toLocaleString()}
                        </strong>{' '}
                        views ·{' '}
                        <strong className="text-kumo-strong tabular-nums">
                          {Number(banner.clicks_count || 0).toLocaleString()}
                        </strong>{' '}
                        clicks ({ctr}%)
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right: Toggle + Preview + Reorder + Actions */}
                <div className="flex items-center gap-2 flex-wrap xl:justify-end shrink-0">
                  {canEditBanners && (
                    <div className="pr-1">
                      <Toggle
                        size="sm"
                        checked={banner.is_active}
                        onChange={(checked) => handleToggleActive(banner, checked)}
                        ariaLabel={`Toggle ${banner.title || 'banner'} active state`}
                      />
                    </div>
                  )}

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setPreviewBanner(banner)
                      setPreviewDevice(banner.target_devices === 'desktop' ? 'desktop' : 'mobile_pwa')
                    }}
                    leftIcon={<Eye className="w-3.5 h-3.5" />}
                  >
                    Preview
                  </Button>

                  {canEditBanners && (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleMoveInFiltered(banner.id, -1)}
                        disabled={idx === 0}
                        title="Move earlier in sequence"
                        aria-label="Move earlier in sequence"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleMoveInFiltered(banner.id, 1)}
                        disabled={idx === filteredBanners.length - 1}
                        title="Move later in sequence"
                        aria-label="Move later in sequence"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleDuplicate(banner)}
                        title="Duplicate ad"
                        aria-label="Duplicate ad"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openEditModal(banner)}
                        leftIcon={<Pencil className="w-3.5 h-3.5" />}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleDelete(banner)}
                        title="Delete ad banner"
                        aria-label="Delete ad banner"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-red-600" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Create / Edit Ad Modal */}
      <Dialog
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingBanner ? 'Edit Ad Banner' : 'Create Ad Banner'}
        description="Upload designed artwork, configure storefront placement, and set schedule rules."
        maxWidth="2xl"
        footer={
          <div className="flex items-center justify-between gap-3 w-full">
            <Button variant="secondary" size="sm" type="button" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <div className="flex items-center gap-2">
              {modalTab !== 'creative' && (
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={() => setModalTab(modalTab === 'schedule' ? 'placement' : 'creative')}
                >
                  Back
                </Button>
              )}
              {modalTab !== 'schedule' && (
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={() => setModalTab(modalTab === 'creative' ? 'placement' : 'schedule')}
                >
                  Next
                </Button>
              )}
              <Button
                variant="primary"
                size="sm"
                type="submit"
                form="popup-banner-form"
                disabled={saving || uploadingDesktop || uploadingMobile}
              >
                {saving
                  ? 'Saving...'
                  : uploadingDesktop || uploadingMobile
                    ? 'Uploading flyer...'
                    : editingBanner
                      ? 'Update Ad'
                      : 'Publish Ad'}
              </Button>
            </div>
          </div>
        }
      >
        <form id="popup-banner-form" onSubmit={handleSave} className="space-y-4 text-xs font-sans">
          <KumoTabs
            size="sm"
            activeTab={modalTab}
            onChange={(id) => setModalTab(id as 'creative' | 'placement' | 'schedule')}
            tabs={[
              { id: 'creative', label: '1. Creative & Link' },
              { id: 'placement', label: '2. Placement & Targeting' },
              { id: 'schedule', label: '3. Delivery & Schedule' },
            ]}
          />

          {modalTab === 'creative' && (
            <div className="space-y-4">
              {/* Card 1: Flyer Artwork */}
              <div className="rounded-xl border border-kumo-line bg-kumo-surface/40 p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-kumo-strong">
                    Flyer Artwork <span className="text-red-500">*</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowUrlInputs((v) => !v)}
                    className="text-[11.5px] font-medium text-kumo-brand hover:underline cursor-pointer"
                  >
                    {showUrlInputs ? 'Hide image URL field' : 'Paste image URL instead'}
                  </button>
                </div>

                <FileUpload
                  value={form.image_url || ''}
                  onChange={(newUrl) => setForm((prev) => ({ ...prev, image_url: newUrl }))}
                  onFilesAccepted={(files) => uploadBannerFile(files, 'image_url')}
                  title="Upload designed flyer"
                  description="PNG, JPG, or WEBP up to 5MB — displays edge-to-edge cleanly"
                  browseLabel={uploadingDesktop ? 'Uploading...' : 'Choose flyer image'}
                  draggingLabel="Drop flyer image"
                  accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                  showBorderBeam={true}
                  showFileList={true}
                />

                {showUrlInputs && (
                  <Input
                    label="Primary Flyer Image URL"
                    value={form.image_url}
                    onChange={(e) => setForm((prev) => ({ ...prev, image_url: e.target.value }))}
                    placeholder="https://..."
                  />
                )}

                <div className="pt-2 border-t border-kumo-line/80 space-y-3">
                  <Toggle
                    size="sm"
                    checked={useMobileOverride}
                    onChange={(checked) => {
                      setUseMobileOverride(checked)
                      if (!checked) {
                        setForm((prev) => ({ ...prev, mobile_image_url: '' }))
                      }
                    }}
                    label="Use a separate flyer for Mobile PWA"
                    description="Enable only if your mobile phones need a different aspect ratio than desktop."
                  />

                  {useMobileOverride && (
                    <div className="space-y-2.5 pl-1">
                      <FileUpload
                        value={form.mobile_image_url || ''}
                        onChange={(newUrl) => setForm((prev) => ({ ...prev, mobile_image_url: newUrl }))}
                        onFilesAccepted={(files) => uploadBannerFile(files, 'mobile_image_url')}
                        title="Upload Mobile PWA flyer"
                        description="Portrait / square artwork for phones (< 1024px)"
                        browseLabel={uploadingMobile ? 'Uploading...' : 'Choose mobile flyer'}
                        draggingLabel="Drop mobile flyer"
                        accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                        showFileList={true}
                      />
                      {showUrlInputs && (
                        <Input
                          label="Mobile Flyer Image URL"
                          value={form.mobile_image_url}
                          onChange={(e) => setForm((prev) => ({ ...prev, mobile_image_url: e.target.value }))}
                          placeholder="https://..."
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Card 2: Campaign & Offer Destination */}
              <div className="rounded-xl border border-kumo-line bg-kumo-surface/40 p-4 space-y-3.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-kumo-strong block">
                  Campaign & Offer Link
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
                  <Input
                    label="Campaign Name"
                    value={form.title}
                    onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="e.g. Weekend Combo Offer"
                  />
                  <Input
                    label="CTA Button Label"
                    value={form.cta_label}
                    onChange={(e) => setForm((prev) => ({ ...prev, cta_label: e.target.value }))}
                    placeholder="e.g. View Offer"
                    helperText="Leave blank to make the entire flyer clickable."
                  />
                </div>

                <Select
                  label="Offer Destination Page"
                  value={selectedLinkPreset}
                  onChange={(e) => {
                    const val = e.target.value
                    setForm((prev) => ({ ...prev, link_to: val === '__custom__' ? '' : val }))
                  }}
                  options={linkPresets}
                />

                {selectedLinkPreset === '__custom__' && (
                  <Input
                    label="Custom Offer Path or URL"
                    value={form.link_to}
                    onChange={(e) => setForm((prev) => ({ ...prev, link_to: e.target.value }))}
                    placeholder="/menu?category=combo or https://..."
                  />
                )}
              </div>
            </div>
          )}

          {modalTab === 'placement' && (
            <div className="space-y-4">
              {/* Card 1: Placement Selector */}
              <div className="rounded-xl border border-kumo-line bg-kumo-surface/40 p-4 space-y-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-kumo-strong block">
                  Placement Type
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(['popup_overlay', 'heading_banner', 'inline_product'] as AdPlacement[]).map((key) => {
                    const selected = form.placement === key
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, placement: key }))}
                        className={`p-3 rounded-xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                          selected
                            ? 'border-[#c0201f] bg-red-50/60 dark:bg-red-950/20 ring-1 ring-[#c0201f]'
                            : 'border-kumo-line bg-kumo-base hover:bg-kumo-tint/60'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-kumo-strong">
                          {key === 'popup_overlay' ? (
                            <Layers className="w-3.5 h-3.5 text-kumo-brand shrink-0" />
                          ) : key === 'heading_banner' ? (
                            <LayoutTemplate className="w-3.5 h-3.5 text-kumo-brand shrink-0" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5 text-kumo-brand shrink-0" />
                          )}
                          <span>{PLACEMENT_META[key].short}</span>
                        </div>
                        <div className="text-[11px] text-kumo-subtle mt-1.5 leading-snug">
                          {PLACEMENT_META[key].desc}
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Live Placement Preview */}
              <AdPlacementPreview
                placement={form.placement}
                imageUrl={form.image_url}
                mobileImageUrl={useMobileOverride ? form.mobile_image_url : null}
                ctaLabel={form.cta_label}
                title={form.title}
                inlineAfterRow={Number(form.inline_after_row) || 2}
                device={modalPreviewDevice}
                onDeviceChange={setModalPreviewDevice}
                compact
              />

              {/* Card 2: Audience & Pages */}
              <div className="rounded-xl border border-kumo-line bg-kumo-surface/40 p-4 space-y-4">
                <span className="text-[11px] font-bold uppercase tracking-wider text-kumo-strong block">
                  Audience & Page Rules
                </span>

                <div className="space-y-2">
                  <label className="text-[12px] font-semibold text-kumo-strong block">
                    Device Target
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'all', label: 'All Devices', icon: null },
                      { id: 'mobile_pwa', label: 'Mobile PWA', icon: Smartphone },
                      { id: 'desktop', label: 'Desktop', icon: Monitor },
                    ].map((opt) => {
                      const active = form.target_devices === opt.id
                      const Icon = opt.icon
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            const nextDev = opt.id as AdDeviceTarget
                            setForm((prev) => ({ ...prev, target_devices: nextDev }))
                            if (nextDev === 'desktop' || nextDev === 'mobile_pwa') {
                              setModalPreviewDevice(nextDev)
                            }
                          }}
                          className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                            active
                              ? 'border-[#c0201f] bg-[#c0201f] text-white'
                              : 'border-kumo-line bg-kumo-base text-kumo-default hover:bg-kumo-tint'
                          }`}
                        >
                          {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
                          <span>{opt.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {form.placement !== 'inline_product' ? (
                  <div className="space-y-2">
                    <label className="text-[12px] font-semibold text-kumo-strong block">
                      Target Pages
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {PAGE_TARGETS.map((pg) => {
                        const active = form.target_pages.includes(pg.id)
                        return (
                          <button
                            key={pg.id}
                            type="button"
                            onClick={() => toggleTargetPage(pg.id)}
                            className={`px-3 py-1.5 rounded-full text-[11.5px] font-medium border cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#c0201f] text-white border-[#c0201f]'
                                : 'bg-kumo-base text-kumo-default border-kumo-line hover:bg-kumo-tint'
                            }`}
                          >
                            {pg.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <label className="text-[12px] font-semibold text-kumo-strong block">
                      Insert After Product Row
                    </label>
                    <div className="flex items-center gap-2 flex-wrap">
                      {[1, 2, 3, 4, 5].map((rowNum) => {
                        const active = String(form.inline_after_row) === String(rowNum)
                        return (
                          <button
                            key={rowNum}
                            type="button"
                            onClick={() => setForm((prev) => ({ ...prev, inline_after_row: String(rowNum) }))}
                            className={`h-8 px-3 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                              active
                                ? 'border-[#c0201f] bg-[#c0201f] text-white'
                                : 'border-kumo-line bg-kumo-base text-kumo-default hover:bg-kumo-tint'
                            }`}
                          >
                            Row {rowNum}
                          </button>
                        )
                      })}
                      <div className="w-24">
                        <Input
                          type="number"
                          min={1}
                          max={20}
                          value={form.inline_after_row}
                          onChange={(e) => setForm((prev) => ({ ...prev, inline_after_row: e.target.value }))}
                          aria-label="Custom inline row number"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {modalTab === 'schedule' && (
            <div className="space-y-4">
              {/* Card 1: Sequence & Frequency */}
              <div className="rounded-xl border border-kumo-line bg-kumo-surface/40 p-4 space-y-3.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-kumo-strong block">
                  Sequence & Delivery Rules
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <Input
                    label="Slide / Sequence Order (#)"
                    type="number"
                    min={0}
                    value={form.sort_order}
                    onChange={(e) => setForm((prev) => ({ ...prev, sort_order: e.target.value }))}
                    helperText="Lower numbers appear first in sliders."
                  />

                  {form.placement === 'inline_product' ? (
                    <Input
                      label="Insert After Product Row"
                      type="number"
                      min={1}
                      max={20}
                      value={form.inline_after_row}
                      onChange={(e) => setForm((prev) => ({ ...prev, inline_after_row: e.target.value }))}
                      helperText="Product row after which this ad appears."
                    />
                  ) : (
                    <Input
                      label="Display Delay (Seconds)"
                      type="number"
                      min={0}
                      max={60}
                      value={form.display_delay_seconds}
                      onChange={(e) => setForm((prev) => ({ ...prev, display_delay_seconds: e.target.value }))}
                      helperText="Waits after page / splash loads."
                    />
                  )}
                </div>

                {form.placement === 'popup_overlay' && (
                  <Select
                    label="Frequency Cap"
                    value={form.frequency_cap}
                    onChange={(e) => setForm((prev) => ({ ...prev, frequency_cap: e.target.value as AdFrequencyCap }))}
                    options={FREQUENCY_OPTIONS}
                  />
                )}
              </div>

              {/* Card 2: Schedule Window */}
              <div className="rounded-xl border border-kumo-line bg-kumo-surface/40 p-4 space-y-3">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-kumo-strong block">
                    Campaign Schedule (Optional)
                  </span>
                  <p className="text-[11px] text-kumo-subtle mt-0.5">
                    Leave both blank to start immediately with no expiry date.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <DateTimePicker
                    label="Start Date & Time"
                    value={form.starts_at}
                    onChange={(val) => setForm((prev) => ({ ...prev, starts_at: val }))}
                    placeholder="Select start date & time..."
                    confirmLabel="Apply"
                  />
                  <DateTimePicker
                    label="End Date & Time"
                    value={form.ends_at}
                    onChange={(val) => setForm((prev) => ({ ...prev, ends_at: val }))}
                    placeholder="Select end date & time..."
                    confirmLabel="Apply"
                  />
                </div>
              </div>

              {/* Card 3: Status */}
              <div className="rounded-xl border border-kumo-line bg-kumo-surface/40 p-4">
                <Toggle
                  checked={form.is_active}
                  onChange={(checked) => setForm((prev) => ({ ...prev, is_active: checked }))}
                  label="Active Campaign"
                  description="Live immediately (within optional schedule dates) on selected storefront placements."
                />
              </div>
            </div>
          )}
        </form>
      </Dialog>

      {/* Live Flyer Preview Modal */}
      {previewBanner && (
        <Dialog
          isOpen={Boolean(previewBanner)}
          onClose={() => setPreviewBanner(null)}
          title={`Ad Preview: ${previewBanner.title || 'Flyer'}`}
          description="Live storefront placement preview for Mobile PWA and Desktop."
          maxWidth="xl"
          footer={
            <div className="flex items-center justify-end w-full">
              <Button variant="secondary" size="sm" onClick={() => setPreviewBanner(null)}>
                Close
              </Button>
            </div>
          }
        >
          <AdPlacementPreview
            placement={previewBanner.placement || 'popup_overlay'}
            imageUrl={previewBanner.image_url}
            mobileImageUrl={previewBanner.mobile_image_url}
            ctaLabel={previewBanner.cta_label}
            title={previewBanner.title}
            inlineAfterRow={previewBanner.inline_after_row}
            device={previewDevice}
            onDeviceChange={setPreviewDevice}
          />
        </Dialog>
      )}
    </div>
  )
}

export default PopupBannersPage
