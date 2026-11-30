import React, { useEffect, useState } from 'react'
import { Image as ImageIcon, Plus, Trash2, ArrowUp, ArrowDown, ExternalLink, RefreshCw, Pencil } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useSmokeyOps } from '@/context/SmokeyOpsContext'
import { PageHeader } from '@/components/ui/PageHeader'
import { StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Toggle } from '@/components/ui/Toggle'
import { Dialog } from '@/components/ui/Dialog'
import { FileUpload } from '@/components/ui/FileUpload'

interface HomepageBanner {
  id: string
  title: string
  image_url: string
  link_to: string
  sort_order: number
  is_active: boolean
  created_at?: string
}

const LINK_PRESETS = [
  { value: '/menu', label: 'Full Menu (/menu)' },
  { value: '/menu?category=guineafowl', label: 'Guinea Fowl (/menu?category=guineafowl)' },
  { value: '/menu?category=foods', label: 'Rice (/menu?category=foods)' },
  { value: '/menu?category=combo', label: 'Combos & Packs (/menu?category=combo)' },
  { value: '/menu?category=chicken', label: 'Chicken (/menu?category=chicken)' },
  { value: '/menu?category=drinks', label: 'Drinks (/menu?category=drinks)' },
  { value: '/menu?category=sides', label: 'Sides & Extras (/menu?category=sides)' },
  { value: '__custom__', label: 'Custom Path / URL' },
]

export const HomepageBannersPage: React.FC = () => {
  const { showToast, hasPermission } = useSmokeyOps()
  const canEditBanners = hasPermission('perm_banners_edit')
  const [banners, setBanners] = useState<HomepageBanner[]>([])
  const [linkPresets, setLinkPresets] = useState(LINK_PRESETS)
  const [loading, setLoading] = useState(true)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingBanner, setEditingBanner] = useState<HomepageBanner | null>(null)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)

  const [form, setForm] = useState({
    title: '',
    image_url: '',
    link_to: '/menu',
    sort_order: '0',
    is_active: true,
  })

  const fetchBanners = async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('homepage_banners')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false })

    if (error) {
      showToast(`Could not load banners: ${error.message}`, 'error')
    } else {
      setBanners((data || []) as HomepageBanner[])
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
          { value: '__custom__', label: 'Custom Path / URL' },
        ])
      })
  }, [])

  const openCreateModal = () => {
    setEditingBanner(null)
    setForm({
      title: '',
      image_url: '',
      link_to: '/menu',
      sort_order: String(banners.length),
      is_active: true,
    })
    setIsModalOpen(true)
  }

  const openEditModal = (banner: HomepageBanner) => {
    setEditingBanner(banner)
    setForm({
      title: banner.title || '',
      image_url: banner.image_url || '',
      link_to: banner.link_to || '/menu',
      sort_order: String(banner.sort_order ?? 0),
      is_active: Boolean(banner.is_active),
    })
    setIsModalOpen(true)
  }

  const handleBannerFilesAccepted = async (files: File[]) => {
    const file = files?.[0]
    if (!file) return
    setUploading(true)
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'png'
      const filePath = `banners/banner-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`
      const { error: uploadErr } = await supabase.storage
        .from('product-images')
        .upload(filePath, file, { upsert: true, contentType: file.type })

      if (uploadErr) {
        console.warn('[HomepageBannersPage] Storage upload warning, keeping preview data URL:', uploadErr)
        return
      }

      const { data: urlData } = supabase.storage.from('product-images').getPublicUrl(filePath)
      setForm(prev => ({ ...prev, image_url: urlData.publicUrl }))
      showToast('Banner image uploaded', 'success')
    } catch (err: any) {
      console.warn('[HomepageBannersPage] Banner storage upload failed:', err)
    } finally {
      setUploading(false)
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.image_url.trim()) {
      showToast('Please upload a banner image or paste an image URL.', 'error')
      return
    }
    setSaving(true)
    const payload = {
      title: form.title.trim() || 'Homepage Promo Banner',
      image_url: form.image_url.trim(),
      link_to: form.link_to.trim() || '/menu',
      sort_order: Number(form.sort_order) || 0,
      is_active: form.is_active,
      updated_at: new Date().toISOString(),
    }

    const { error } = editingBanner
      ? await supabase.from('homepage_banners').update(payload).eq('id', editingBanner.id)
      : await supabase.from('homepage_banners').insert(payload)

    setSaving(false)
    if (error) {
      showToast(`Failed to save banner: ${error.message}`, 'error')
      return
    }

    showToast(editingBanner ? 'Banner updated' : 'Banner added to storefront', 'success')
    setIsModalOpen(false)
    fetchBanners()
  }

  const handleToggleActive = async (banner: HomepageBanner) => {
    const { error } = await supabase
      .from('homepage_banners')
      .update({ is_active: !banner.is_active, updated_at: new Date().toISOString() })
      .eq('id', banner.id)
    if (error) {
      showToast(`Failed to update banner status: ${error.message}`, 'error')
      return
    }
    setBanners(prev => prev.map(b => (b.id === banner.id ? { ...b, is_active: !b.is_active } : b)))
  }

  const handleDelete = async (banner: HomepageBanner) => {
    if (!window.confirm(`Delete banner "${banner.title || 'Untitled'}"?`)) return
    const { error } = await supabase.from('homepage_banners').delete().eq('id', banner.id)
    if (error) {
      showToast(`Delete failed: ${error.message}`, 'error')
      return
    }
    showToast('Banner removed', 'success')
    setBanners(prev => prev.filter(b => b.id !== banner.id))
  }

  const handleMoveOrder = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction
    if (targetIdx < 0 || targetIdx >= banners.length) return
    const next = [...banners]
    const [moved] = next.splice(index, 1)
    next.splice(targetIdx, 0, moved)
    const reordered = next.map((b, i) => ({ ...b, sort_order: i }))
    setBanners(reordered)

    await Promise.all(
      reordered.map(b =>
        supabase.from('homepage_banners').update({ sort_order: b.sort_order }).eq('id', b.id)
      )
    )
  }

  const presetValues = new Set(linkPresets.filter(p => p.value !== '__custom__').map(p => p.value))
  const selectedLinkPreset = presetValues.has(form.link_to) ? form.link_to : '__custom__'

  return (
    <div className="space-y-6 font-sans">
      <PageHeader
        title="Homepage Banners"
        subtitle="Upload and manage promotional banners displayed in the storefront Home carousel (recommended: 800×334 px / 2.4:1)."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="md" onClick={fetchBanners} disabled={loading}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            {canEditBanners && (
              <Button variant="primary" size="md" onClick={openCreateModal}>
                <Plus className="w-4 h-4" />
                Add Banner
              </Button>
            )}
          </div>
        }
      />

      {loading ? (
        <div className="p-8 text-center text-xs text-kumo-subtle border border-kumo-line rounded-xl bg-kumo-surface">
          Loading homepage banners...
        </div>
      ) : banners.length === 0 ? (
        <div className="p-10 text-center border border-dashed border-kumo-line rounded-xl bg-kumo-surface space-y-2">
          <ImageIcon className="w-10 h-10 mx-auto text-kumo-subtle opacity-60" />
          <p className="text-sm font-semibold text-kumo-strong">No custom banners uploaded yet</p>
          <p className="text-xs text-kumo-subtle max-w-md mx-auto">
            The storefront is currently showing default promo slides. Use <strong>Add Banner</strong> above to upload an 800×334 banner image.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {banners.map((banner, idx) => (
            <div
              key={banner.id}
              className="border border-kumo-line rounded-xl bg-kumo-surface overflow-hidden flex flex-col shadow-2xs"
            >
              <div className="relative w-full bg-zinc-100 dark:bg-zinc-900 overflow-hidden">
                <img
                  src={banner.image_url}
                  alt={banner.title || 'Homepage banner'}
                  className="w-full h-auto block"
                />
                <div className="absolute top-3 left-3">
                  <StatusBadge
                    status={banner.is_active ? 'ACTIVE' : 'INACTIVE'}
                    label={banner.is_active ? 'Live on Home' : 'Hidden'}
                    variant={banner.is_active ? 'emerald' : 'zinc'}
                  />
                </div>
              </div>

              <div className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-kumo-strong truncate">
                    {banner.title || 'Untitled Banner'}
                  </h3>
                  <p className="text-xs text-kumo-subtle flex items-center gap-1 mt-0.5 truncate">
                    <ExternalLink className="w-3 h-3 shrink-0" />
                    <span>{banner.link_to || '/menu'}</span>
                  </p>
                </div>

                {canEditBanners && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      variant="secondary"
                      size="md"
                      onClick={() => handleMoveOrder(idx, -1)}
                      disabled={idx === 0}
                      title="Move earlier"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="secondary"
                      size="md"
                      onClick={() => handleMoveOrder(idx, 1)}
                      disabled={idx === banners.length - 1}
                      title="Move later"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </Button>
                    <Button variant="secondary" size="md" onClick={() => handleToggleActive(banner)}>
                      {banner.is_active ? 'Hide' : 'Show'}
                    </Button>
                    <Button variant="secondary" size="md" onClick={() => openEditModal(banner)}>
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </Button>
                    <Button variant="secondary" size="md" onClick={() => handleDelete(banner)} title="Delete banner">
                      <Trash2 className="w-3.5 h-3.5 text-red-600" />
                    </Button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingBanner ? 'Edit Homepage Banner' : 'Add Homepage Banner'}
        description="Configure promotional carousel artwork and tap destination for the storefront Home page."
        maxWidth="md"
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button variant="secondary" size="md" type="button" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="md" type="submit" form="homepage-banner-form" disabled={saving || uploading}>
              {saving ? 'Saving...' : uploading ? 'Uploading...' : editingBanner ? 'Update Banner' : 'Publish Banner'}
            </Button>
          </div>
        }
      >
        <form id="homepage-banner-form" onSubmit={handleSave} className="space-y-4 text-xs font-sans">
          <div className="space-y-2">
            <label className="text-[12px] font-semibold text-kumo-strong block">
              Banner Artwork
            </label>
            <FileUpload
              value={form.image_url || ''}
              onChange={(newUrl) => setForm(prev => ({ ...prev, image_url: newUrl }))}
              onFilesAccepted={handleBannerFilesAccepted}
              title="Click to upload or drop banner artwork"
              description="PNG, JPG, or WEBP up to 5MB (Recommended: 800×334 px / 2.4:1)"
              browseLabel={uploading ? 'Uploading...' : 'Browse image'}
              draggingLabel="Drop banner image"
              accept="image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp"
              showBorderBeam={true}
              showFileList={true}
            />
          </div>

          <Input
            label="Image URL"
            value={form.image_url}
            onChange={(e) => setForm(prev => ({ ...prev, image_url: e.target.value }))}
            placeholder="https://..."
            required
          />

          <Input
            label="Banner Title / Alt Text"
            value={form.title}
            onChange={(e) => setForm(prev => ({ ...prev, title: e.target.value }))}
            placeholder="e.g. December Guinea Fowl 15% Off"
          />

          <Select
            label="Tap Destination Link"
            value={selectedLinkPreset}
            onChange={(e) => {
              const val = e.target.value
              setForm(prev => ({
                ...prev,
                link_to: val === '__custom__' ? '' : val,
              }))
            }}
            options={linkPresets}
          />

          <Input
            label="Sort Order"
            type="number"
            value={form.sort_order}
            onChange={(e) => setForm(prev => ({ ...prev, sort_order: e.target.value }))}
          />

          {selectedLinkPreset === '__custom__' && (
            <Input
              label="Custom Destination Path or URL"
              value={form.link_to}
              onChange={(e) => setForm(prev => ({ ...prev, link_to: e.target.value }))}
              placeholder="/menu?category=combo"
            />
          )}

          <div className="pt-1">
            <Toggle
              checked={form.is_active}
              onChange={(checked) => setForm(prev => ({ ...prev, is_active: checked }))}
              label="Active on Storefront Homepage"
              description="Visible in the Home carousel immediately when published."
            />
          </div>
        </form>
      </Dialog>
    </div>
  )
}

export default HomepageBannersPage
