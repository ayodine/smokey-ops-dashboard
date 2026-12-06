import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { MapPin, Plus, RefreshCw, Pencil, Trash2, DollarSign, Layers } from 'lucide-react'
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
import { formatNaira } from '@/lib/utils'

interface DeliveryAreaRow {
  id: number
  name: string
  aliases: string[]
  zone_id: number
  zone_name: string
  price: number
  is_active: boolean
}

export const DeliveryZonesPage: React.FC = () => {
  const { showToast, hasPermission } = useSmokeyOps()
  const canEditZones = hasPermission('perm_zones_edit')
  const [areas, setAreas] = useState<DeliveryAreaRow[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingArea, setEditingArea] = useState<DeliveryAreaRow | null>(null)
  const [confirmDeleteArea, setConfirmDeleteArea] = useState<DeliveryAreaRow | null>(null)
  const [form, setForm] = useState({
    name: '',
    price: '',
    aliases: '',
  })

  const fetchDeliveryAreas = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('delivery_areas')
      .select('id, name, aliases, zone_id, delivery_zones(id, name, price, is_active)')
      .order('name', { ascending: true })

    if (error) {
      showToast(`Failed to load delivery zones: ${error.message}`, 'error')
    } else {
      const mapped = (data || []).map((row: any) => {
        const zone = Array.isArray(row.delivery_zones) ? row.delivery_zones[0] : row.delivery_zones
        return {
          id: Number(row.id),
          name: String(row.name || ''),
          aliases: Array.isArray(row.aliases) ? row.aliases.map(String) : [],
          zone_id: Number(row.zone_id),
          zone_name: String(zone?.name || 'Standard Zone'),
          price: Number(zone?.price ?? 0),
          is_active: zone?.is_active !== false,
        }
      })
      setAreas(mapped)
    }
    setLoading(false)
  }, [showToast])

  useEffect(() => {
    fetchDeliveryAreas()
  }, [fetchDeliveryAreas])

  const metrics = useMemo(() => {
    const uniquePrices = new Set(areas.map(a => a.price))
    const prices = areas.map(a => a.price).filter(n => !Number.isNaN(n))
    return {
      totalLocations: areas.length,
      priceTiers: uniquePrices.size,
      minFee: prices.length > 0 ? Math.min(...prices) : 0,
      maxFee: prices.length > 0 ? Math.max(...prices) : 0,
    }
  }, [areas])

  const findOrCreateZoneId = async (priceNum: number): Promise<number> => {
    const { data: existing } = await supabase
      .from('delivery_zones')
      .select('id')
      .eq('price', priceNum)
      .eq('is_active', true)
      .limit(1)
      .maybeSingle()

    if (existing?.id) return Number(existing.id)

    const label = priceNum === 0 ? 'Free Delivery' : `₦${Number(priceNum).toLocaleString()} Zone`
    const slug = `zone-${priceNum}-${Date.now()}`
    const { data: created, error } = await supabase
      .from('delivery_zones')
      .insert([{ name: label, slug, price: priceNum, is_active: true }])
      .select('id')
      .single()

    if (error || !created) {
      throw new Error(error?.message || 'Could not create price tier zone')
    }
    return Number(created.id)
  }

  const openCreateModal = () => {
    setEditingArea(null)
    setForm({ name: '', price: '', aliases: '' })
    setIsModalOpen(true)
  }

  const openEditModal = (area: DeliveryAreaRow) => {
    setEditingArea(area)
    setForm({
      name: area.name,
      price: String(area.price),
      aliases: (area.aliases || []).join(', '),
    })
    setIsModalOpen(true)
  }

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanName = form.name.trim()
    const numericPrice = Number(form.price)
    if (!cleanName) {
      showToast('Location name is required', 'info')
      return
    }
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      showToast('Enter a valid delivery fee (0 or greater)', 'info')
      return
    }

    const duplicateArea = areas.find(
      a => a.name.trim().toLowerCase() === cleanName.toLowerCase() && a.id !== editingArea?.id
    )
    if (duplicateArea) {
      showToast(`"${duplicateArea.name}" already exists in delivery zones (₦${duplicateArea.price.toLocaleString()})`, 'error')
      return
    }

    const aliases = form.aliases
      .split(/[\n,]/)
      .map(s => s.trim())
      .filter(Boolean)

    if (aliases.some(a => a.length > 40)) {
      showToast('Note: Long notice sentences in Aliases will not be used for address search matching.', 'info')
    }

    setSaving(true)
    try {
      if (editingArea) {
        const updatePayload: { name: string; aliases: string[]; zone_id?: number; updated_at: string } = {
          name: cleanName,
          aliases,
          updated_at: new Date().toISOString(),
        }
        if (numericPrice !== editingArea.price) {
          updatePayload.zone_id = await findOrCreateZoneId(numericPrice)
        }
        const { error } = await supabase
          .from('delivery_areas')
          .update(updatePayload)
          .eq('id', editingArea.id)

        if (error) {
          showToast(error.message || 'Could not update delivery location', 'error')
          return
        }
        showToast(`${cleanName} updated`, 'success')
      } else {
        const zoneId = await findOrCreateZoneId(numericPrice)
        const { error } = await supabase.from('delivery_areas').insert([{
          name: cleanName,
          aliases,
          zone_id: zoneId,
        }])
        if (error) {
          showToast(error.message || 'Could not create delivery location', 'error')
          return
        }
        showToast(`${cleanName} added to delivery zones`, 'success')
      }

      setIsModalOpen(false)
      await fetchDeliveryAreas()
    } catch (err: any) {
      showToast(err?.message || 'Failed to save delivery zone', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteLocation = async () => {
    if (!confirmDeleteArea) return
    setSaving(true)
    try {
      const { error } = await supabase
        .from('delivery_areas')
        .delete()
        .eq('id', confirmDeleteArea.id)

      if (error) {
        showToast(error.message || 'Could not delete delivery location', 'error')
        return
      }
      showToast(`Removed ${confirmDeleteArea.name}`, 'success')
      setConfirmDeleteArea(null)
      await fetchDeliveryAreas()
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<DeliveryAreaRow>[] = [
    {
      key: 'name',
      header: 'Location / Area',
      defaultWidth: 230,
      accessor: (a) => (
        <div className="flex items-center gap-2 font-sans">
          <MapPin className="w-3.5 h-3.5 text-primary shrink-0" />
          <span className="font-semibold text-xs text-zinc-900 dark:text-zinc-100">{a.name}</span>
        </div>
      ),
      sortValue: (a) => a.name,
    },
    {
      key: 'zone_name',
      header: 'Zone Tier',
      defaultWidth: 160,
      accessor: (a) => (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 font-sans">
          {a.zone_name}
        </span>
      ),
      sortValue: (a) => a.zone_name,
    },
    {
      key: 'price',
      header: 'Delivery Fee',
      defaultWidth: 140,
      accessor: (a) => (
        <span className="font-semibold text-xs text-zinc-900 dark:text-zinc-100 font-sans">
          {a.price > 0 ? formatNaira(a.price) : 'Free'}
        </span>
      ),
      sortValue: (a) => a.price,
    },
    {
      key: 'aliases',
      header: 'Customer Notice / Aliases',
      defaultWidth: 320,
      accessor: (a) => (
        <span className="text-xs text-zinc-500 dark:text-zinc-400 font-sans line-clamp-2">
          {a.aliases.length > 0 ? a.aliases.join(', ') : '—'}
        </span>
      ),
      sortValue: (a) => a.aliases.join(', '),
    },
    {
      key: 'is_active',
      header: 'Status',
      defaultWidth: 110,
      accessor: (a) => (
        <StatusBadge
          status={a.is_active ? 'ACTIVE' : 'INACTIVE'}
          customLabel={a.is_active ? 'Active' : 'Inactive'}
        />
      ),
      sortValue: (a) => (a.is_active ? 1 : 0),
    },
    ...(canEditZones
      ? [
          {
            key: 'actions',
            header: 'Actions',
            defaultWidth: 170,
            accessor: (a: DeliveryAreaRow) => (
              <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                <TableActionButton
                  variant="primary"
                  onClick={() => openEditModal(a)}
                  leftIcon={<Pencil className="w-3 h-3" />}
                >
                  Edit
                </TableActionButton>
                <TableActionButton
                  variant="danger"
                  onClick={() => setConfirmDeleteArea(a)}
                  leftIcon={<Trash2 className="w-3 h-3" />}
                >
                  Delete
                </TableActionButton>
              </div>
            ),
          } as ColumnDef<DeliveryAreaRow>,
        ]
      : []),
  ]

  return (
    <div className="space-y-6 font-sans">
      <PageHeader
        title="Delivery Zones & Fees"
        subtitle="Manage Lagos & interstate delivery locations, zone fee tiers, and customer notices rendered on the Mobile PWA storefront."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={fetchDeliveryAreas}
              disabled={loading}
              leftIcon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
              className="h-10 px-4 text-sm font-medium shadow-xs"
            >
              Refresh
            </Button>
            {canEditZones && (
              <Button
                variant="primary"
                size="sm"
                onClick={openCreateModal}
                leftIcon={<Plus className="w-4 h-4" />}
                className="h-10 px-4 text-sm font-medium shadow-xs"
              >
                Add Delivery Location
              </Button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <MetricCard
          title="Total Locations"
          value={metrics.totalLocations}
          description="Configured areas & hubs"
          icon={<MapPin className="w-4 h-4 text-primary" />}
        />
        <MetricCard
          title="Zone Price Tiers"
          value={metrics.priceTiers}
          description="Active shipping rate tiers"
          icon={<Layers className="w-4 h-4 text-blue-500" />}
        />
        <MetricCard
          title="Lowest Fee"
          value={metrics.minFee > 0 ? formatNaira(metrics.minFee) : 'Free'}
          description="Minimum area delivery rate"
          icon={<DollarSign className="w-4 h-4 text-emerald-500" />}
        />
        <MetricCard
          title="Highest Fee"
          value={formatNaira(metrics.maxFee)}
          description="Maximum area delivery rate"
          icon={<DollarSign className="w-4 h-4 text-amber-500" />}
        />
      </div>

      <DataTable
        tableId="logistics-delivery-zones"
        data={areas}
        columns={columns}
        keyExtractor={(a) => String(a.id)}
        searchable
        searchPlaceholder="Search delivery location, zone tier or alias..."
        searchFilter={(a, query) => {
          const q = query.toLowerCase().trim()
          return (
            a.name.toLowerCase().includes(q) ||
            a.zone_name.toLowerCase().includes(q) ||
            a.aliases.some(alias => alias.toLowerCase().includes(q))
          )
        }}
        title="Delivery Location"
        exportFilename="smokey-delivery-zones"
        isLoading={loading}
      />

      {/* Create / Edit Delivery Location Modal — one field per line */}
      <Dialog
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingArea ? `Edit Location: ${editingArea.name}` : 'Add Delivery Location'}
        description="Configure location name, delivery fee tier, and search aliases / customer checkout notices."
        maxWidth="md"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="secondary" type="button" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="delivery-zone-form" isLoading={saving}>
              {editingArea ? 'Update Location' : 'Save Location'}
            </Button>
          </div>
        }
      >
        <form id="delivery-zone-form" onSubmit={handleSaveLocation} className="space-y-4 text-xs font-sans">
          <Input
            label="Location Name"
            placeholder="e.g. Abule Egba"
            value={form.name}
            onChange={(e) => setForm(prev => ({ ...prev, name: e.target.value }))}
            required
            autoFocus
          />

          <Input
            label="Delivery Fee (₦)"
            type="number"
            min="0"
            placeholder="e.g. 3000"
            value={form.price}
            onChange={(e) => setForm(prev => ({ ...prev, price: e.target.value }))}
            required
          />

          <Input
            label="Customer Notice / Search Aliases (Optional)"
            placeholder="e.g. Yaba, Alagomeji, Onike"
            value={form.aliases}
            onChange={(e) => setForm(prev => ({ ...prev, aliases: e.target.value }))}
            helperText="Comma-separated aliases help customers match this location from their street or neighborhood."
          />
        </form>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog
        isOpen={Boolean(confirmDeleteArea)}
        onClose={() => setConfirmDeleteArea(null)}
        title="Delete Delivery Location"
        description={`Remove "${confirmDeleteArea?.name}" from active delivery locations?`}
        maxWidth="md"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="secondary" type="button" onClick={() => setConfirmDeleteArea(null)}>
              Cancel
            </Button>
            <Button variant="destructive" type="button" isLoading={saving} onClick={handleDeleteLocation}>
              Delete Location
            </Button>
          </div>
        }
      >
        <p className="text-xs text-zinc-600 dark:text-zinc-300">
          This removes the location from the Mobile PWA storefront delivery search immediately.
        </p>
      </Dialog>
    </div>
  )
}

export default DeliveryZonesPage
