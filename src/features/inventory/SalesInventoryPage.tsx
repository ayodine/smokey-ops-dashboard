import React, { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSmokeyOps } from '@/context/SmokeyOpsContext'
import { SalesProduct, ProductBadgeConfig, DailySalesItem, StockConversionRecord, StockConversionRule } from '@/lib/smokeyData'
import { MetricCard } from '@/components/ui/MetricCard'
import { DataTable, ColumnDef } from '@/components/ui/DataTable'
import { StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ActionMenu, ActionMenuItem } from '@/components/ui/ActionMenu'
import { TableActionButton } from '@/components/ui/TableActionButton'
import { PageHeader } from '@/components/ui/PageHeader'
import { KumoTabs } from '@/components/ui/KumoTabs'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { DeliveryLocationPicker } from '@/components/ui/DeliveryLocationPicker'
import { SingleDatePicker } from '@/components/ui/SingleDatePicker'
import { DateTimePicker } from '@/components/ui/DateTimePicker'
import { TimePicker } from '@/components/ui/TimePicker'
import { UnitInput } from '@/components/ui/UnitInput'
import { Toggle } from '@/components/ui/Toggle'
import { Tooltip } from '@/components/ui/Tooltip'
import { FileUpload } from '@/components/ui/FileUpload'
import { formatNaira, formatQuantity, formatDate, cn } from '@/lib/utils'
import { supabase } from '@/lib/supabase'
import { type DateRange } from '@/components/ui/DateRangePicker'
import {
  createPresetDateRange,
  resolveDateRangeBounds,
  parseLocalYMD,
  formatDateRangeLabel,
  formatLocalDateToYMD
} from '@/lib/dateFilterUtils'
import { aggregateDailySalesByDate } from '@/lib/dailySales'
import { OrderQueries, type AuthoritativeOrder } from '@/services/orders'
import { 
  Package, 
  DollarSign, 
  TrendingUp, 
  ShoppingCart, 
  AlertTriangle, 
  Plus, 
  SlidersHorizontal,
  Calendar,
  RefreshCw,
  Flame,
  Clock,
  CheckCircle2,
  Eye,
  ArrowRightLeft,
  Check,
  Layers,
  ChevronDown,
  ChevronRight,
  Pencil,
  Trash2,
  Tag,
  FolderPlus,
  Palette
} from 'lucide-react'
import { groupSalesInventoryByParent, PARENT_PRODUCT_GROUPS, resolveProductVariantMeta } from '@/lib/productVariants'
import { BadgeStudioModal } from './BadgeStudioModal'
import {
  computeDiscountPct,
  normalizeProductBadgeConfig,
  sanitizeProductBadgeConfigForSave,
  StorefrontProductCardPreview,
  svgMarkupToDataUri,
} from './StorefrontProductCardPreview'

export interface StorefrontCategory {
  id: string
  label: string
  parent_id?: string | null
  description?: string | null
  sort_order: number
  is_active: boolean
}

const FALLBACK_STOREFRONT_CATEGORIES: StorefrontCategory[] = [
  { id: 'guineafowl', label: 'Guinea Fowl', sort_order: 1, is_active: true },
  { id: 'foods', label: 'Rice', sort_order: 2, is_active: true },
  { id: 'combo', label: 'Combos & Packs', sort_order: 3, is_active: true },
  { id: 'chicken', label: 'Chicken', sort_order: 4, is_active: true },
  { id: 'drinks', label: 'Drinks', sort_order: 5, is_active: true },
  { id: 'sides', label: 'Sides & Extras', sort_order: 6, is_active: true },
]

export interface LiveSalesProduct extends SalesProduct {
  image?: string | null
  category_name?: string
  isParentGroupRow?: boolean
  isVariantChildRow?: boolean
  variantsCount?: number
  variantSummaryText?: string
  min_price?: number
  max_price?: number
  variants?: Array<LiveSalesProduct & { variant_label: string; variant_sort_order: number }>
}

export const mapSupabaseProductToSalesProduct = (p: any): LiveSalesProduct => {
  const stock = Number(p.stock ?? 0)
  const price = Number(p.price ?? 0)
  const cost = Number(p.cost_price ?? Math.round(price * 0.45))
  const reorder = Number(p.reorder_level ?? 10)
  const allocated = Number(p.qty_allocated ?? 0)
  const available = Math.max(0, stock - allocated)

  return {
    id: p.id,
    sku: p.sku || `SMK-${String(p.id).padStart(4, '0')}`,
    name: p.name,
    product_type: 'sales',
    unit: p.unit || 'portion',
    reorder_level: reorder,
    unit_cost: cost,
    selling_price: price,
    compare_price: p.compare_price != null ? Number(p.compare_price) : null,
    stock_qty: stock,
    qty_allocated: allocated,
    qty_available: available,
    inventory_value: stock * price,
    is_active: p.is_active !== false ? 1 : 0,
    image: p.image || null,
    category_name: 'category_id' in p ? (p.category_id ?? '') : (p.category_name ?? ''),
    short_desc: p.short_desc ?? null,
    badge: p.badge ?? null,
    badge_config:
      p.badge_config && typeof p.badge_config === 'object'
        ? sanitizeProductBadgeConfigForSave(p.badge_config)
        : {},
    free_shipping: Boolean(p.free_shipping),
    free_shipping_allow_mixed_cart: Boolean(p.free_shipping_allow_mixed_cart),
    free_shipping_zone_mode: (p.free_shipping_zone_mode ?? 'all') as 'all' | 'exclude' | 'include',
    free_shipping_areas: Array.isArray(p.free_shipping_areas) ? p.free_shipping_areas : [],
    free_shipping_zone_ids: Array.isArray(p.free_shipping_zone_ids) ? p.free_shipping_zone_ids.map(Number) : [],
    free_shipping_fee_overrides: Array.isArray(p.free_shipping_fee_overrides)
      ? p.free_shipping_fee_overrides
          .filter((r: any) => r && Number.isFinite(Number(r.fee)) && Number(r.fee) >= 0)
          .map((r: any) => ({
            fee: Number(r.fee),
            zone_ids: Array.isArray(r.zone_ids) ? r.zone_ids.map(Number).filter(Number.isFinite) : [],
            areas: Array.isArray(r.areas) ? r.areas.map((a: unknown) => String(a || '').toLowerCase().trim()).filter(Boolean) : [],
          }))
      : [],
    same_day_cutoff: p.same_day_cutoff ?? null,
    preorder_enabled: Boolean(p.preorder_enabled),
    preorder_open_at: p.preorder_open_at ?? null,
    preorder_close_at: p.preorder_close_at ?? null,
    preorder_release_date: p.preorder_release_date ?? null,
    preorder_status: p.preorder_status ?? 'open',
    preorder_scheduling_mode: p.preorder_scheduling_mode ?? 'schedule_after_release',
    preorder_max_capacity: p.preorder_max_capacity ?? null,
    preorder_message: p.preorder_message ?? null,
    homepage_promo_enabled: Boolean(p.homepage_promo_enabled),
    homepage_promo_headline: p.homepage_promo_headline ?? null,
    homepage_promo_description: p.homepage_promo_description ?? null,
    homepage_promo_cta_label: p.homepage_promo_cta_label ?? null,
    dispatch_surcharge_enabled: Boolean(p.dispatch_surcharge_enabled),
    dispatch_threshold_qty: p.dispatch_threshold_qty ?? 5,
    dispatch_threshold_unit: p.dispatch_threshold_unit ?? 'packs',
    dispatch_threshold_operator: p.dispatch_threshold_operator ?? 'gt',
    dispatch_fee_multiplier: p.dispatch_fee_multiplier ?? 2,
    dispatch_fixed_surcharge: p.dispatch_fixed_surcharge ?? 0,
    dispatch_customer_message: p.dispatch_customer_message ?? null,
  }
}

const toLocalDatetimeInputValue = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const fromLocalDatetimeInputValue = (val?: string) => {
  if (!val || !val.trim()) return null
  const trimmed = val.trim()
  const dateMatch = trimmed.match(/(\d{4})-(\d{2})-(\d{2})/)
  const timeMatch = trimmed.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i)
  if (dateMatch) {
    const year = parseInt(dateMatch[1], 10)
    const month = parseInt(dateMatch[2], 10) - 1
    const day = parseInt(dateMatch[3], 10)
    let hours = 10
    let minutes = 0
    if (timeMatch) {
      hours = parseInt(timeMatch[1], 10)
      minutes = parseInt(timeMatch[2], 10)
      const mer = timeMatch[3]?.toUpperCase()
      if (mer === 'PM' && hours < 12) hours += 12
      if (mer === 'AM' && hours === 12) hours = 0
    }
    const dt = new Date(year, month, day, hours, minutes, 0, 0)
    if (!Number.isNaN(dt.getTime())) return dt.toISOString()
  }
  const d = new Date(trimmed)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export const SalesInventoryPage: React.FC = () => {
  const navigate = useNavigate()
  const {
    salesProducts,
    liveSalesProducts: liveProducts,
    setLiveSalesProducts: setLiveProducts,
    refreshLiveSalesProducts: fetchLiveProducts,
    isSalesProductsRefreshing: isRefreshing,
    productionBatches,
    dailySales,
    adjustSalesStock,
    saveSalesProduct,
    stockConversions,
    stockConversionRules,
    executeStockConversion,
    hasPermission,
    showToast
  } = useSmokeyOps()

  // Calculate live incoming batch buffers per dish from ongoing/scheduled production runs (supports Master Batches)
  const incomingByDish = React.useMemo(() => {
    const map: Record<string, { qty: number; batches: typeof productionBatches }> = {}

    productionBatches.forEach(b => {
      if (b.status === 'cancelled') return

      if (Array.isArray(b.products) && b.products.length > 0) {
        b.products.forEach(p => {
          if ((p.status === 'draft' || p.status === 'in_production') && p.feed_sales_inventory !== false) {
            const keyId = String(p.output_product_id)
            const keyName = (p.output_product_name || '').toLowerCase().trim()

            if (keyId) {
              if (!map[keyId]) map[keyId] = { qty: 0, batches: [] }
              map[keyId].qty += p.expected_output || 0
              if (!map[keyId].batches.some(existing => existing.id === b.id)) {
                map[keyId].batches.push(b)
              }
            }
            if (keyName) {
              if (!map[keyName]) map[keyName] = { qty: 0, batches: [] }
              map[keyName].qty += p.expected_output || 0
              if (!map[keyName].batches.some(existing => existing.id === b.id)) {
                map[keyName].batches.push(b)
              }
            }
          }
        })
      } else if ((b.status === 'draft' || b.status === 'in_production') && b.feed_sales_inventory !== false && b.output_product_id) {
        const keyId = String(b.output_product_id)
        const keyName = (b.output_product_name || '').toLowerCase().trim()

        if (!map[keyId]) map[keyId] = { qty: 0, batches: [] }
        map[keyId].qty += b.expected_output || 0
        map[keyId].batches.push(b)

        if (!map[keyName]) map[keyName] = { qty: 0, batches: [] }
        map[keyName].qty += b.expected_output || 0
        map[keyName].batches.push(b)
      }
    })
    return map
  }, [productionBatches])

  const [loading] = useState<boolean>(false)

  const [activeTab, setActiveTab] = useState<'inventory' | 'daily' | 'conversions'>('inventory')
  const [dailyDateRange, setDailyDateRange] = useState<DateRange>(() => createPresetDateRange('7d'))
  const [fetchedDailyOrders, setFetchedDailyOrders] = useState<AuthoritativeOrder[]>([])
  const [isDailySalesLoading, setIsDailySalesLoading] = useState<boolean>(false)
  const [dailySalesFetchNonce, setDailySalesFetchNonce] = useState(0)

  const resolvedDailyDateBounds = React.useMemo(
    () => resolveDateRangeBounds(dailyDateRange),
    [dailyDateRange]
  )

  useEffect(() => {
    if (activeTab !== 'daily') return
    let cancelled = false
    const loadDailyOrders = async () => {
      setIsDailySalesLoading(true)
      try {
        const orders = await OrderQueries.getDailySalesOrders(
          resolvedDailyDateBounds
            ? { fromIso: resolvedDailyDateBounds.fromIso, toIso: resolvedDailyDateBounds.toIso }
            : undefined
        )
        if (!cancelled) {
          setFetchedDailyOrders(orders)
        }
      } catch (err) {
        console.warn('Failed to fetch daily sales orders:', err)
      } finally {
        if (!cancelled) {
          setIsDailySalesLoading(false)
        }
      }
    }
    loadDailyOrders()
    return () => {
      cancelled = true
    }
  }, [activeTab, resolvedDailyDateBounds, dailySalesFetchNonce])

  const dailySalesRows = React.useMemo(
    () => aggregateDailySalesByDate(fetchedDailyOrders, liveProducts),
    [fetchedDailyOrders, liveProducts]
  )
  const [isAdjustModalOpen, setIsAdjustModalOpen] = useState(false)
  const [isProductModalOpen, setIsProductModalOpen] = useState(false)
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState<LiveSalesProduct | null>(null)
  const [selectedDetailsProduct, setSelectedDetailsProduct] = useState<LiveSalesProduct | null>(null)

  // Live Storefront Product Categories state & Category Manager modal
  const [categories, setCategories] = useState<StorefrontCategory[]>(FALLBACK_STOREFRONT_CATEGORIES)
  const [deliveryZones, setDeliveryZones] = useState<Array<{
    id: number
    name: string
    slug: string
    price: number
    areas: Array<{ id: number; name: string }>
  }>>([])
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [newCategoryParentId, setNewCategoryParentId] = useState('')
  const [newCategoryDesc, setNewCategoryDesc] = useState('')
  const [isSavingCategory, setIsSavingCategory] = useState(false)
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null)
  const [editingCategoryName, setEditingCategoryName] = useState('')
  const [editingCategoryParentId, setEditingCategoryParentId] = useState('')
  const [editingCategoryDesc, setEditingCategoryDesc] = useState('')
  const [confirmDeleteCategoryId, setConfirmDeleteCategoryId] = useState<string | null>(null)

  const fetchCategories = React.useCallback(async () => {
    const { data, error } = await supabase
      .from('categories')
      .select('id, label, parent_id, description, sort_order, is_active')
      .order('sort_order', { ascending: true })
      .order('label', { ascending: true })

    if (!error && Array.isArray(data)) {
      setCategories(
        data.map((row: any) => ({
          id: String(row.id),
          label: String(row.label ?? row.id),
          parent_id: row.parent_id ? String(row.parent_id) : null,
          description: row.description ?? null,
          sort_order: Number(row.sort_order ?? 0),
          is_active: row.is_active !== false,
        }))
      )
    }
  }, [])

  useEffect(() => {
    fetchCategories()
    supabase
      .from('delivery_zones')
      .select('id, name, slug, price, is_active, delivery_areas(id, name)')
      .eq('is_active', true)
      .order('price', { ascending: true })
      .order('name', { ascending: true })
      .then(({ data }) => {
        if (Array.isArray(data)) {
          setDeliveryZones(
            data
              .filter(
                (z: any) =>
                  String(z.slug || '').toLowerCase() !== 'store-pickup' &&
                  !String(z.name || '').toLowerCase().includes('pickup')
              )
              .map((z: any) => ({
                id: Number(z.id),
                name: String(z.name || ''),
                slug: String(z.slug || ''),
                price: Number(z.price || 0),
                areas: Array.isArray(z.delivery_areas)
                  ? z.delivery_areas
                      .map((a: any) => ({ id: Number(a.id), name: String(a.name || '') }))
                      .sort((a: any, b: any) => a.name.localeCompare(b.name))
                  : [],
              }))
          )
        }
      })

    const channel = supabase
      .channel('sales-inventory-categories-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'categories' },
        () => {
          fetchCategories()
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [fetchCategories])

  const allDeliveryAreas = React.useMemo(() => {
    const seenKeys = new Set<string>()
    const list: Array<{
      id: number
      name: string
      key: string
      zoneId: number
      zoneName: string
      price: number
    }> = []
    for (const z of deliveryZones) {
      for (const a of z.areas) {
        const cleanName = a.name.trim()
        if (!cleanName) continue
        const key = cleanName.toLowerCase()
        if (seenKeys.has(key)) continue
        seenKeys.add(key)
        list.push({
          id: a.id,
          name: cleanName,
          key,
          zoneId: z.id,
          zoneName: z.name,
          price: z.price,
        })
      }
    }
    return list.sort((a, b) => a.name.localeCompare(b.name))
  }, [deliveryZones])

  // Stock Conversion & Repackaging Modal State
  const [isConversionModalOpen, setIsConversionModalOpen] = useState(false)
  const [conversionSourceId, setConversionSourceId] = useState<number | ''>('')
  const [conversionDestId, setConversionDestId] = useState<number | ''>('')
  const [conversionQty, setConversionQty] = useState<string | number>('')
  const [conversionReason, setConversionReason] = useState('')
  const [conversionError, setConversionError] = useState<string | null>(null)

  const handleOpenDetails = (p: LiveSalesProduct) => {
    setSelectedDetailsProduct(p)
    setIsDetailsModalOpen(true)
  }

  // Adjust Form
  const [adjustMode, setAdjustMode] = useState<'add' | 'set' | 'deduct'>('add')
  const [adjustDelta, setAdjustDelta] = useState<number>(5)
  const [adjustNotes, setAdjustNotes] = useState<string>('Kitchen yield manual deposit')

  // Expandable Parent Product Groups state (default expanded so variants are immediately visible)
  const [expandedParents, setExpandedParents] = useState<Record<string, boolean>>({
    'smokey-guinea-fowl': true,
    'king-size-smokey-guinea-fowl': true,
    'smokey-chicken': true,
  })

  const toggleParentGroup = (parentGroupKey: string) => {
    setExpandedParents(prev => ({
      ...prev,
      [parentGroupKey]: prev[parentGroupKey] === false ? true : false,
    }))
  }

  // Product Form
  const [isBadgeStudioOpen, setIsBadgeStudioOpen] = useState(false)
  const [isSavingBadgeStudioLive, setIsSavingBadgeStudioLive] = useState(false)
  const [isVariantMode, setIsVariantMode] = useState(false)
  const [isUploadingImage, setIsUploadingImage] = useState(false)
  const [isSavingProduct, setIsSavingProduct] = useState(false)
  const [productForm, setProductForm] = useState({
    name: '',
    sku: '',
    category_id: 'guineafowl',
    unit: 'portion',
    stock_qty: 0,
    selling_price: 15000,
    compare_price: '',
    unit_cost: 7000,
    reorder_level: 20,
    image: '',
    short_desc: '',
    is_active: true,
    badge: '',
    badge_config: {} as ProductBadgeConfig,
    free_shipping: false,
    free_shipping_allow_mixed_cart: false,
    free_shipping_zone_mode: 'all' as 'all' | 'exclude' | 'include',
    free_shipping_areas: [] as string[],
    free_shipping_zone_ids: [] as number[],
    free_shipping_fee_overrides: [] as Array<{ fee: string; zone_ids: number[]; areas: string[] }>,
    same_day_cutoff: '',
    preorder_enabled: false,
    preorder_open_at: '',
    preorder_close_at: '',
    preorder_release_date: '',
    preorder_status: 'open',
    preorder_scheduling_mode: 'schedule_after_release',
    preorder_max_capacity: '',
    preorder_message: '',
    homepage_promo_enabled: false,
    homepage_promo_headline: '',
    homepage_promo_description: '',
    homepage_promo_cta_label: 'Pre-order Now',
    dispatch_surcharge_enabled: false,
    dispatch_threshold_qty: '5',
    dispatch_threshold_unit: 'packs',
    dispatch_threshold_operator: 'gt',
    dispatch_fee_multiplier: '2',
    dispatch_fixed_surcharge: '0',
    dispatch_customer_message: ''
  })

  // Active products list
  const displayProducts = liveProducts.length > 0 ? liveProducts : salesProducts

  /** Computes the next collision-free SMK-XXXX code higher than any product ID, SKU, or reserved variant ID. */
  const getNextAvailableSku = React.useCallback(
    (productsList: SalesProduct[]) => {
      let maxNum = 0
      const usedSkus = new Set<string>()
      productsList.forEach((p) => {
        const pid = Number(p.id)
        if (Number.isFinite(pid) && pid > maxNum) maxNum = pid
        const rawSku = String(p.sku || '').trim().toUpperCase()
        if (rawSku) usedSkus.add(rawSku)
        const smkMatch = rawSku.match(/^SMK-(\d+)$/)
        if (smkMatch) {
          const parsed = Number(smkMatch[1])
          if (Number.isFinite(parsed) && parsed > maxNum) maxNum = parsed
        }
      })
      PARENT_PRODUCT_GROUPS.forEach((group) => {
        group.variants.forEach((v) => {
          if (v.product_id > maxNum) maxNum = v.product_id
          usedSkus.add(String(v.sku || '').toUpperCase())
          usedSkus.add(`SMK-${String(v.product_id).padStart(4, '0')}`)
        })
      })
      let candidateNum = maxNum + 1
      let candidate = `SMK-${String(candidateNum).padStart(4, '0')}`
      while (usedSkus.has(candidate)) {
        candidateNum += 1
        candidate = `SMK-${String(candidateNum).padStart(4, '0')}`
      }
      return candidate
    },
    []
  )

  /** Uploads a File or Blob to the product-images Storage bucket and returns its public CDN URL. */
  const uploadProductImageToStorage = async (
    fileOrBlob: File | Blob,
    fileNameHint = 'product.jpg'
  ): Promise<string> => {
    let uploadPayload: File | Blob = fileOrBlob
    let mime = fileOrBlob.type || 'image/png'
    let ext = (fileNameHint.split('.').pop() || '').toLowerCase()
    if (!['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
      ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png'
    }

    // If an uploaded file exceeds 1.8MB, transcode client-side via canvas to <=1400px JPEG so mobile storefront loads fast
    if (uploadPayload.size > 1_800_000 && typeof document !== 'undefined' && mime !== 'image/svg+xml') {
      try {
        const bitmapUrl = URL.createObjectURL(uploadPayload)
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image()
          el.onload = () => resolve(el)
          el.onerror = reject
          el.src = bitmapUrl
        })
        const maxDim = 1400
        const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round((img.width || maxDim) * scale))
        canvas.height = Math.max(1, Math.round((img.height || maxDim) * scale))
        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
          const compressed = await new Promise<Blob | null>((res) =>
            canvas.toBlob((b) => res(b), 'image/jpeg', 0.86)
          )
          if (compressed && compressed.size > 0 && compressed.size < uploadPayload.size) {
            uploadPayload = compressed
            mime = 'image/jpeg'
            ext = 'jpg'
          }
        }
        URL.revokeObjectURL(bitmapUrl)
      } catch (compressErr) {
        console.warn('[SalesInventoryPage] Image compression fallback to original file:', compressErr)
      }
    }

    const filePath = `products/prod-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`
    const { error: uploadErr } = await supabase.storage
      .from('product-images')
      .upload(filePath, uploadPayload, { upsert: true, contentType: mime })

    if (uploadErr) {
      throw new Error(uploadErr.message || 'Could not upload product image to Storage')
    }

    const { data: urlData } = supabase.storage.from('product-images').getPublicUrl(filePath)
    if (!urlData?.publicUrl) {
      throw new Error('Could not resolve public URL for uploaded image')
    }
    return urlData.publicUrl
  }

  const handleProductImageFilesAccepted = async (files: File[]) => {
    const file = files?.[0]
    if (!file) return
    setIsUploadingImage(true)
    try {
      const publicUrl = await uploadProductImageToStorage(file, file.name)
      setProductForm(prev => ({ ...prev, image: publicUrl }))
      showToast('Product photo uploaded', 'success')
    } catch (err: any) {
      showToast(err?.message || 'Could not upload image. Use PNG/JPG/WEBP under 5MB.', 'error')
    } finally {
      setIsUploadingImage(false)
    }
  }

  /** Orders categories hierarchically so subcategories sit beneath their parent category. */
  const orderedCategories = React.useMemo(() => {
    const parents = categories.filter(c => !c.parent_id)
    const result: StorefrontCategory[] = []
    const visited = new Set<string>()
    const appendTree = (cat: StorefrontCategory) => {
      if (visited.has(cat.id)) return
      visited.add(cat.id)
      result.push(cat)
      categories
        .filter(c => c.parent_id === cat.id)
        .forEach(appendTree)
    }
    parents.forEach(appendTree)
    categories.forEach(c => {
      if (!visited.has(c.id)) result.push(c)
    })
    return result
  }, [categories])

  /** Formats nested category breadcrumb (e.g. "Rice > Buka Rice"). */
  const formatCategoryPath = React.useCallback(
    (categoryId?: string | null) => {
      const cat = categories.find(c => c.id === categoryId)
      if (!cat) return ''
      const parts: string[] = [cat.label]
      let cursor = cat
      const seen = new Set<string>([cat.id])
      while (cursor.parent_id && !seen.has(cursor.parent_id)) {
        seen.add(cursor.parent_id)
        const parent = categories.find(c => c.id === cursor.parent_id)
        if (!parent) break
        parts.unshift(parent.label)
        cursor = parent
      }
      return parts.join(' > ')
    },
    [categories]
  )

  /** Resolves a product's category_id to a live category label, marking missing/blank values as Uncategorized. */
  const resolveProductCategoryInfo = React.useCallback(
    (categoryId?: string | null) => {
      const normalized = (categoryId || '').trim()
      if (!normalized || normalized === 'Product') {
        return { id: '', label: 'Uncategorized', rawLabel: 'Uncategorized', parent_id: null as string | null, isUncategorized: true }
      }
      const found = categories.find(c => c.id === normalized)
      if (!found) {
        return { id: normalized, label: 'Uncategorized', rawLabel: 'Uncategorized', parent_id: null as string | null, isUncategorized: true }
      }
      return {
        id: found.id,
        label: formatCategoryPath(found.id) || found.label,
        rawLabel: found.label,
        parent_id: found.parent_id ?? null,
        isUncategorized: false,
      }
    },
    [categories, formatCategoryPath]
  )

  const categoryProductCounts = React.useMemo(() => {
    const counts: Record<string, number> = {}
    let uncategorized = 0
    displayProducts.forEach(p => {
      const info = resolveProductCategoryInfo((p as LiveSalesProduct).category_name)
      if (info.isUncategorized) {
        uncategorized += 1
      } else {
        counts[info.id] = (counts[info.id] || 0) + 1
      }
    })
    return { byCategory: counts, uncategorized }
  }, [displayProducts, resolveProductCategoryInfo])

  // Build hierarchical Parent Product + Variant rows for the Sales Inventory table
  const getEstimatedQtyForProduct = React.useCallback(
    (p: SalesProduct) => {
      const incomingInfo = incomingByDish[String(p.id)] || incomingByDish[p.name.toLowerCase().trim()]
      return incomingInfo ? incomingInfo.qty : (p.estimated_incoming_qty || 0)
    },
    [incomingByDish]
  )

  const groupedInventoryTableRows = React.useMemo<LiveSalesProduct[]>(() => {
    const grouped = groupSalesInventoryByParent(displayProducts, getEstimatedQtyForProduct)
    const rows: LiveSalesProduct[] = []

    for (const item of grouped) {
      if (item.type === 'parent_group') {
        const primaryThumb = (item.variants.find(v => (v as LiveSalesProduct).image) as LiveSalesProduct | undefined)?.image || null
        const variantLabels = item.variants.map(v => v.variant_label).join(' • ')
        const primaryCatVariant = item.variants.find(
          v => !resolveProductCategoryInfo((v as LiveSalesProduct).category_name).isUncategorized
        ) as LiveSalesProduct | undefined

        rows.push({
          id: -Math.abs(item.variants[0]?.id || 9000),
          sku: item.parent_group_key.toUpperCase(),
          name: item.parent_name,
          product_type: 'sales',
          unit: item.unit,
          reorder_level: item.total_reorder_level,
          unit_cost: item.variants[0]?.unit_cost || 0,
          selling_price: item.min_price,
          stock_qty: item.total_physical_qty,
          qty_allocated: item.total_allocated_qty,
          qty_available: Math.max(0, item.total_physical_qty - item.total_allocated_qty),
          estimated_incoming_qty: item.total_estimated_qty,
          sellable_qty: item.total_sellable_qty,
          inventory_value: item.total_retail_valuation,
          is_active: item.variants.some(v => v.is_active !== 0) ? 1 : 0,
          image: primaryThumb,
          category_name: primaryCatVariant?.category_name || '',
          isParentGroupRow: true,
          parent_group_key: item.parent_group_key,
          parent_name: item.parent_name,
          variantsCount: item.variants.length,
          variantSummaryText: variantLabels,
          min_price: item.min_price,
          max_price: item.max_price,
          variants: item.variants.map(v => ({
            ...(v as LiveSalesProduct),
            isVariantChildRow: true,
            parent_group_key: item.parent_group_key,
            parent_name: item.parent_name,
            variant_label: v.variant_label,
            variant_sort_order: v.variant_sort_order,
          })),
        })
      } else {
        rows.push(item.product as LiveSalesProduct)
      }
    }

    return rows
  }, [displayProducts, getEstimatedQtyForProduct, resolveProductCategoryInfo])

  /** Generates a unique slug identifier for a new category from its display label. */
  const buildUniqueCategorySlug = (label: string) => {
    const base = label
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'category'
    if (!categories.some(c => c.id === base)) return base
    let counter = 2
    while (categories.some(c => c.id === `${base}-${counter}`)) {
      counter += 1
    }
    return `${base}-${counter}`
  }

  /** Adds a new product category to public.categories in Supabase and updates local state. */
  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmedLabel = newCategoryName.trim()
    if (!trimmedLabel) {
      showToast('Enter a category name first', 'info')
      return
    }
    setIsSavingCategory(true)
    try {
      const slug = buildUniqueCategorySlug(trimmedLabel)
      const maxSort = categories.reduce((max, c) => Math.max(max, Number(c.sort_order || 0)), 0)
      const { data, error } = await supabase
        .from('categories')
        .insert({
          id: slug,
          label: trimmedLabel,
          parent_id: newCategoryParentId.trim() || null,
          description: newCategoryDesc.trim() || null,
          sort_order: maxSort + 1,
          is_active: true,
        })
        .select('id, label, parent_id, description, sort_order, is_active')
        .single()

      if (error || !data) {
        showToast(error?.message || 'Failed to create category', 'error')
        return
      }

      setCategories(prev => [...prev, {
        id: String(data.id),
        label: String(data.label),
        parent_id: data.parent_id ? String(data.parent_id) : null,
        description: data.description ?? null,
        sort_order: Number(data.sort_order ?? maxSort + 1),
        is_active: data.is_active !== false,
      }])
      setNewCategoryName('')
      setNewCategoryParentId('')
      setNewCategoryDesc('')
      showToast(`Category "${data.label}" added`, 'success')
    } finally {
      setIsSavingCategory(false)
    }
  }

  const handleStartEditCategory = (cat: StorefrontCategory) => {
    setConfirmDeleteCategoryId(null)
    setEditingCategoryId(cat.id)
    setEditingCategoryName(cat.label)
    setEditingCategoryParentId(cat.parent_id || '')
    setEditingCategoryDesc(cat.description || '')
  }

  /** Saves renamed category label, parent_id & description directly to public.categories in Supabase. */
  const handleSaveCategoryEdit = async (catId: string) => {
    const trimmedLabel = editingCategoryName.trim()
    if (!trimmedLabel) {
      showToast('Category name cannot be empty', 'info')
      return
    }
    setIsSavingCategory(true)
    try {
      const nextParentId = editingCategoryParentId.trim() && editingCategoryParentId !== catId
        ? editingCategoryParentId.trim()
        : null
      const { data, error } = await supabase
        .from('categories')
        .update({
          label: trimmedLabel,
          parent_id: nextParentId,
          description: editingCategoryDesc.trim() || null,
        })
        .eq('id', catId)
        .select('id, label, parent_id, description, sort_order, is_active')
        .single()

      if (error || !data) {
        showToast(error?.message || 'Failed to update category', 'error')
        return
      }

      setCategories(prev =>
        prev.map(c =>
          c.id === catId
            ? {
                id: String(data.id),
                label: String(data.label),
                parent_id: data.parent_id ? String(data.parent_id) : null,
                description: data.description ?? null,
                sort_order: Number(data.sort_order ?? c.sort_order),
                is_active: data.is_active !== false,
              }
            : c
        )
      )
      setEditingCategoryId(null)
      showToast(`Category updated to "${data.label}"`, 'success')
    } finally {
      setIsSavingCategory(false)
    }
  }

  /** Deletes a category while preserving every child product under it as Uncategorized (category_id = null). */
  const handleDeleteCategory = async (cat: StorefrontCategory) => {
    setIsSavingCategory(true)
    try {
      let unassignedCount = categoryProductCounts.byCategory[cat.id] || 0
      const { data: rpcData, error: rpcError } = await supabase.rpc('delete_product_category', {
        p_category_id: cat.id,
      })

      if (rpcError) {
        // Fallback path if RPC cache is stale: unassign products & groups first, then delete category
        const { error: unassignErr } = await supabase
          .from('products')
          .update({ category_id: null })
          .eq('category_id', cat.id)
        if (unassignErr) {
          showToast(unassignErr.message || 'Could not unassign products before removing category', 'error')
          return
        }
        await supabase.from('catalog_groups').update({ category_id: null }).eq('category_id', cat.id)
        const { error: delErr } = await supabase.from('categories').delete().eq('id', cat.id)
        if (delErr) {
          showToast(delErr.message || 'Could not remove category', 'error')
          return
        }
      } else if (rpcData && typeof rpcData === 'object' && 'unassigned_products_count' in rpcData) {
        unassignedCount = Number((rpcData as { unassigned_products_count?: number }).unassigned_products_count ?? unassignedCount)
      }

      setCategories(prev => prev.filter(c => c.id !== cat.id))
      setConfirmDeleteCategoryId(null)
      if (productForm.category_id === cat.id) {
        setProductForm(prev => ({ ...prev, category_id: '' }))
      }

      // Immediately reflect Uncategorized status across context & local product state
      setLiveProducts(prev =>
        prev.map(p => (p.category_name === cat.id ? { ...p, category_name: '' } : p))
      )
      displayProducts
        .filter(p => (p as LiveSalesProduct).category_name === cat.id)
        .forEach(p => {
          saveSalesProduct({ ...p, category_name: '' })
        })

      await Promise.all([fetchCategories(), fetchLiveProducts(false)])
      showToast(
        unassignedCount > 0
          ? `"${cat.label}" removed. ${unassignedCount} product${unassignedCount === 1 ? '' : 's'} kept as Uncategorized.`
          : `"${cat.label}" removed.`,
        'success'
      )
    } finally {
      setIsSavingCategory(false)
    }
  }

  // Conversion Helpers
  const selectedSourceProd = React.useMemo(() => {
    return conversionSourceId ? displayProducts.find(p => p.id === Number(conversionSourceId)) : null
  }, [conversionSourceId, displayProducts])

  const selectedDestProd = React.useMemo(() => {
    return conversionDestId ? displayProducts.find(p => p.id === Number(conversionDestId)) : null
  }, [conversionDestId, displayProducts])

  const selectedSourceAvailable = Math.max(0, (selectedSourceProd?.stock_qty || 0) - (selectedSourceProd?.qty_allocated || 0))

  const compatibleRules = React.useMemo(() => {
    if (!conversionSourceId) return []
    return stockConversionRules.filter(r => r.source_product_id === Number(conversionSourceId) && r.is_active)
  }, [conversionSourceId, stockConversionRules])

  const selectedConversionRule = React.useMemo(() => {
    if (!conversionSourceId || !conversionDestId) return null
    return stockConversionRules.find(
      r => r.source_product_id === Number(conversionSourceId) && r.destination_product_id === Number(conversionDestId) && r.is_active
    )
  }, [conversionSourceId, conversionDestId, stockConversionRules])

  const handleOpenConversionModal = (sourceProduct?: LiveSalesProduct) => {
    setConversionSourceId(sourceProduct ? sourceProduct.id : '')
    setConversionDestId('')
    setConversionQty('')
    setConversionReason('')
    setConversionError(null)
    setIsConversionModalOpen(true)
  }

  const handleConfirmConversion = (e: React.FormEvent) => {
    e.preventDefault()
    setConversionError(null)
    const qtyNum = Number(conversionQty)
    if (!conversionSourceId || !conversionDestId || isNaN(qtyNum) || qtyNum <= 0) {
      setConversionError('Please enter a valid conversion quantity greater than zero.')
      return
    }
    if (qtyNum > selectedSourceAvailable) {
      setConversionError(`Cannot convert ${qtyNum} ${selectedSourceProd?.unit}. Only ${selectedSourceAvailable} ${selectedSourceProd?.unit} are currently available.`)
      return
    }
    if (selectedConversionRule?.requires_processing) {
      setConversionError('This product transformation requires kitchen cooking or cutting. Please use the Production Batches workflow.')
      return
    }

    const result = executeStockConversion(
      Number(conversionSourceId),
      Number(conversionDestId),
      qtyNum,
      conversionReason.trim() || undefined
    )

    if (result.success) {
      setIsConversionModalOpen(false)
      setConversionSourceId('')
      setConversionDestId('')
      setConversionQty('')
      setConversionReason('')
    } else if (result.error) {
      setConversionError(result.error)
    }
  }

  // KPIs
  const totalSKUs = displayProducts.length
  const totalValuation = displayProducts.reduce((acc, p) => acc + (p.stock_qty * p.selling_price), 0)
  const todayBusinessYMD = formatLocalDateToYMD(new Date())
  const todayContextSales = React.useMemo(
    () => dailySales.filter(d => d.sale_date === todayBusinessYMD),
    [dailySales, todayBusinessYMD]
  )
  const activeDailyRangeLabel = formatDateRangeLabel(dailyDateRange)
  const totalUnitsSoldKPI = activeTab === 'daily'
    ? dailySalesRows.reduce((acc, d) => acc + d.qty_sold, 0)
    : todayContextSales.reduce((acc, d) => acc + d.qty_sold, 0)
  const totalRealizationKPI = activeTab === 'daily'
    ? dailySalesRows.reduce((acc, d) => acc + d.total_value, 0)
    : todayContextSales.reduce((acc, d) => acc + d.total_value, 0)
  const totalIncomingUnits = React.useMemo(() => {
    return productionBatches
      .filter(b => (b.status === 'draft' || b.status === 'in_production') && b.feed_sales_inventory !== false)
      .reduce((acc, b) => acc + (b.expected_output || 0), 0)
  }, [productionBatches])

  const handleOpenAdjust = (p: LiveSalesProduct) => {
    setSelectedProduct(p)
    setAdjustMode(p.stock_qty <= 0 ? 'set' : 'add')
    setAdjustDelta(p.stock_qty <= 0 ? 10 : 5)
    setAdjustNotes(p.stock_qty <= 0 ? 'Physical stock count update' : 'Batch production yield intake')
    setIsAdjustModalOpen(true)
  }

  const handleOpenEdit = (p?: LiveSalesProduct) => {
    setIsVariantMode(false)
    if (p) {
      setSelectedProduct(p)
      const catInfo = resolveProductCategoryInfo(p.category_name === 'rice-combos' ? 'foods' : p.category_name)
      setProductForm({
        name: p.name,
        sku: p.sku,
        category_id: catInfo.isUncategorized ? '' : catInfo.id,
        unit: p.unit || 'portion',
        stock_qty: p.stock_qty || 0,
        selling_price: p.selling_price || 15000,
        compare_price: p.compare_price != null && Number(p.compare_price) > 0 ? String(p.compare_price) : '',
        unit_cost: p.unit_cost || 7000,
        reorder_level: p.reorder_level || 20,
        image: p.image || '',
        short_desc: p.short_desc || '',
        is_active: p.is_active !== 0,
        badge: p.badge || '',
        badge_config: sanitizeProductBadgeConfigForSave(p.badge_config),
        free_shipping: Boolean(p.free_shipping),
        free_shipping_allow_mixed_cart: Boolean(p.free_shipping_allow_mixed_cart),
        free_shipping_zone_mode: (p.free_shipping_zone_mode ?? 'all') as 'all' | 'exclude' | 'include',
        free_shipping_areas: Array.isArray(p.free_shipping_areas)
          ? p.free_shipping_areas.map((a) => String(a || '').toLowerCase().trim()).filter(Boolean)
          : [],
        free_shipping_zone_ids: Array.isArray(p.free_shipping_zone_ids)
          ? p.free_shipping_zone_ids.map(Number).filter(Number.isFinite)
          : [],
        free_shipping_fee_overrides: Array.isArray(p.free_shipping_fee_overrides)
          ? p.free_shipping_fee_overrides.map((r) => ({
              fee: String(r?.fee ?? ''),
              zone_ids: Array.isArray(r?.zone_ids) ? r.zone_ids.map(Number).filter(Number.isFinite) : [],
              areas: Array.isArray(r?.areas) ? r.areas.map((a) => String(a || '').toLowerCase().trim()).filter(Boolean) : [],
            }))
          : [],
        same_day_cutoff: p.same_day_cutoff ? String(p.same_day_cutoff).slice(0, 5) : '',
        preorder_enabled: Boolean(p.preorder_enabled),
        preorder_open_at: toLocalDatetimeInputValue(p.preorder_open_at),
        preorder_close_at: toLocalDatetimeInputValue(p.preorder_close_at),
        preorder_release_date: p.preorder_release_date ? String(p.preorder_release_date).slice(0, 10) : '',
        preorder_status: p.preorder_status || 'open',
        preorder_scheduling_mode: p.preorder_scheduling_mode || 'schedule_after_release',
        preorder_max_capacity: p.preorder_max_capacity != null ? String(p.preorder_max_capacity) : '',
        preorder_message: p.preorder_message || '',
        homepage_promo_enabled: Boolean(p.homepage_promo_enabled),
        homepage_promo_headline: p.homepage_promo_headline || '',
        homepage_promo_description: p.homepage_promo_description || '',
        homepage_promo_cta_label: p.homepage_promo_cta_label || 'Pre-order Now',
        dispatch_surcharge_enabled: Boolean(p.dispatch_surcharge_enabled),
        dispatch_threshold_qty: p.dispatch_threshold_qty != null ? String(p.dispatch_threshold_qty) : '5',
        dispatch_threshold_unit: p.dispatch_threshold_unit || 'packs',
        dispatch_threshold_operator: p.dispatch_threshold_operator || 'gt',
        dispatch_fee_multiplier: p.dispatch_fee_multiplier != null ? String(p.dispatch_fee_multiplier) : '2',
        dispatch_fixed_surcharge: p.dispatch_fixed_surcharge != null ? String(p.dispatch_fixed_surcharge) : '0',
        dispatch_customer_message: p.dispatch_customer_message || ''
      })
    } else {
      setSelectedProduct(null)
      setIsVariantMode(false)
      setProductForm({
        name: '',
        sku: getNextAvailableSku(displayProducts),
        category_id: categories[0]?.id || 'guineafowl',
        unit: 'portion',
        stock_qty: 0,
        selling_price: 15000,
        compare_price: '',
        unit_cost: 7000,
        reorder_level: 20,
        image: '',
        short_desc: '',
        is_active: true,
        badge: '',
        badge_config: {},
        free_shipping: false,
        free_shipping_allow_mixed_cart: false,
        free_shipping_zone_mode: 'all',
        free_shipping_areas: [],
        free_shipping_zone_ids: [],
        free_shipping_fee_overrides: [],
        same_day_cutoff: '',
        preorder_enabled: false,
        preorder_open_at: '',
        preorder_close_at: '',
        preorder_release_date: '',
        preorder_status: 'open',
        preorder_scheduling_mode: 'schedule_after_release',
        preorder_max_capacity: '',
        preorder_message: '',
        homepage_promo_enabled: false,
        homepage_promo_headline: '',
        homepage_promo_description: '',
        homepage_promo_cta_label: 'Pre-order Now',
        dispatch_surcharge_enabled: false,
        dispatch_threshold_qty: '5',
        dispatch_threshold_unit: 'packs',
        dispatch_threshold_operator: 'gt',
        dispatch_fee_multiplier: '2',
        dispatch_fixed_surcharge: '0',
        dispatch_customer_message: ''
      })
    }
    setIsProductModalOpen(true)
  }

  const handleConfirmAdjust = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedProduct) return
    const inputVal = Math.max(0, Number(adjustDelta) || 0)
    const currentStock = Number(selectedProduct.stock_qty || 0)
    const nextStock =
      adjustMode === 'set'
        ? inputVal
        : adjustMode === 'deduct'
          ? Math.max(0, currentStock - inputVal)
          : currentStock + inputVal
    const signedDelta = nextStock - currentStock

    // 1. Optimistic local update
    setLiveProducts(prev =>
      prev.map(p =>
        p.id === selectedProduct.id
          ? {
              ...p,
              stock_qty: nextStock,
              qty_available: Math.max(0, nextStock - p.qty_allocated),
              inventory_value: nextStock * p.selling_price
            }
          : p
      )
    )

    // 2. Standalone ops sales stock ledger update (persisted via ops context + Supabase)
    adjustSalesStock(selectedProduct.id, signedDelta, adjustNotes)
    // 3. Sync stock directly to storefront products table and notify
    try {
      const { error } = await supabase
        .from('products')
        .update({ stock: nextStock })
        .eq('id', selectedProduct.id)
      if (error) {
        showToast(`Stock save warning: ${error.message}`, 'error')
      } else {
        await fetchLiveProducts(false)
        showToast(`Updated ${selectedProduct.name} stock to ${nextStock}`, 'success')
      }
    } catch (err: any) {
      showToast(err?.message || 'Could not sync stock adjustment', 'error')
    }
    setIsAdjustModalOpen(false)
  }

  const handleConfirmProduct = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSavingProduct || isUploadingImage) return

    setIsSavingProduct(true)
    try {
      let resolvedImageUrl = productForm.image ? productForm.image.trim() : null
      if (resolvedImageUrl && /^data:image\//i.test(resolvedImageUrl)) {
        try {
          const blobRes = await fetch(resolvedImageUrl)
          const blob = await blobRes.blob()
          resolvedImageUrl = await uploadProductImageToStorage(blob, `${productForm.name || 'product'}.png`)
          setProductForm(prev => ({ ...prev, image: resolvedImageUrl || '' }))
        } catch (uploadErr: any) {
          showToast(
            uploadErr?.message || 'Could not upload product image to Storage. Please re-upload a smaller photo.',
            'error'
          )
          return
        }
      }

      const stock = Number(productForm.stock_qty)
      const price = Number(productForm.selling_price)
      const cost = Number(productForm.unit_cost)
      const reorder = Number(productForm.reorder_level)

      const activeFreeShipping = Boolean(productForm.free_shipping)
      const freeShipMode = activeFreeShipping ? (productForm.free_shipping_zone_mode || 'all') : 'all'
      const normalizedFreeShipAreas =
        activeFreeShipping && freeShipMode !== 'all'
          ? Array.from(new Set(productForm.free_shipping_areas.map(a => a.toLowerCase().trim()).filter(Boolean)))
          : []
      const normalizedFreeShipZoneIds =
        activeFreeShipping && freeShipMode !== 'all'
          ? Array.from(new Set(productForm.free_shipping_zone_ids.map(Number).filter(Number.isFinite)))
          : []
      const normalizedFreeShipFeeOverrides = activeFreeShipping
        ? productForm.free_shipping_fee_overrides
            .map((rule) => {
              const feeNum = Number(rule.fee)
              const zoneIds = Array.from(new Set((rule.zone_ids || []).map(Number).filter(Number.isFinite)))
              const areas = Array.from(
                new Set((rule.areas || []).map((a) => String(a || '').toLowerCase().trim()).filter(Boolean))
              )
              if (!Number.isFinite(feeNum) || feeNum < 0 || (zoneIds.length === 0 && areas.length === 0)) {
                return null
              }
              return { fee: Math.round(feeNum), zone_ids: zoneIds, areas }
            })
            .filter((r): r is { fee: number; zone_ids: number[]; areas: string[] } => Boolean(r))
        : []

      const normalizedSku = productForm.sku.trim().toUpperCase() || null
      const supabaseUpdates = {
        name: productForm.name.trim(),
        sku: normalizedSku,
        unit: productForm.unit || 'portion',
        reorder_level: Number.isFinite(reorder) ? reorder : 20,
        price,
        compare_price: productForm.compare_price.trim() && Number(productForm.compare_price) > price
          ? Number(productForm.compare_price)
          : null,
        cost_price: cost,
        stock,
        image: resolvedImageUrl,
        category_id: productForm.category_id.trim() ? productForm.category_id.trim() : null,
        short_desc: productForm.short_desc.trim() || null,
        description: productForm.short_desc.trim() || null,
        is_active: Boolean(productForm.is_active),
        badge: productForm.badge.trim() || null,
        badge_config: sanitizeProductBadgeConfigForSave(productForm.badge_config),
        free_shipping: activeFreeShipping,
        free_shipping_allow_mixed_cart: activeFreeShipping && Boolean(productForm.free_shipping_allow_mixed_cart),
        free_shipping_zone_mode: freeShipMode,
        free_shipping_areas: normalizedFreeShipAreas,
        free_shipping_zone_ids: normalizedFreeShipZoneIds,
        free_shipping_fee_overrides: normalizedFreeShipFeeOverrides,
        same_day_cutoff: productForm.same_day_cutoff
          ? `${productForm.same_day_cutoff.slice(0, 5)}:00`
          : null,
        preorder_enabled: Boolean(productForm.preorder_enabled),
        preorder_open_at: productForm.preorder_enabled ? fromLocalDatetimeInputValue(productForm.preorder_open_at) : null,
        preorder_close_at: productForm.preorder_enabled ? fromLocalDatetimeInputValue(productForm.preorder_close_at) : null,
        preorder_release_date: productForm.preorder_enabled && productForm.preorder_release_date ? productForm.preorder_release_date : null,
        preorder_status: productForm.preorder_enabled ? productForm.preorder_status : 'open',
        preorder_scheduling_mode: productForm.preorder_enabled ? productForm.preorder_scheduling_mode : 'schedule_after_release',
        preorder_max_capacity: productForm.preorder_enabled && productForm.preorder_max_capacity !== '' ? Number(productForm.preorder_max_capacity) : null,
        preorder_message: productForm.preorder_enabled ? (productForm.preorder_message.trim() || null) : null,
        homepage_promo_enabled: productForm.preorder_enabled && Boolean(productForm.homepage_promo_enabled),
        homepage_promo_headline: productForm.preorder_enabled ? (productForm.homepage_promo_headline.trim() || null) : null,
        homepage_promo_description: productForm.preorder_enabled ? (productForm.homepage_promo_description.trim() || null) : null,
        homepage_promo_cta_label: productForm.preorder_enabled ? (productForm.homepage_promo_cta_label.trim() || 'Pre-order Now') : 'Pre-order Now',
        dispatch_surcharge_enabled: Boolean(productForm.dispatch_surcharge_enabled),
        dispatch_threshold_qty: Number(productForm.dispatch_threshold_qty) || 5,
        dispatch_threshold_unit: productForm.dispatch_threshold_unit || 'packs',
        dispatch_threshold_operator: productForm.dispatch_threshold_operator || 'gt',
        dispatch_fee_multiplier: Number(productForm.dispatch_fee_multiplier) || 2,
        dispatch_fixed_surcharge: Number(productForm.dispatch_fixed_surcharge) || 0,
        dispatch_customer_message: productForm.dispatch_customer_message.trim() || null
      }

      const targetId = selectedProduct?.id ?? Date.now()
      const productPayload = {
        ...supabaseUpdates,
        id: targetId,
        name: supabaseUpdates.name,
        sku: supabaseUpdates.sku || `SMK-${String(targetId).padStart(4, '0')}`,
        unit: supabaseUpdates.unit,
        stock_qty: stock,
        selling_price: price,
        unit_cost: cost,
        reorder_level: reorder,
        image: supabaseUpdates.image,
        category_name: productForm.category_id.trim() || '',
        is_active: productForm.is_active ? 1 : 0
      }

      // 1. Persist directly to Supabase first so server truth & triggers fire reliably
      if (selectedProduct?.id) {
        const { data: savedRow, error } = await supabase
          .from('products')
          .update(supabaseUpdates)
          .eq('id', selectedProduct.id)
          .select('*')
          .single()

        if (error || !savedRow) {
          showToast(error?.message || 'Failed to update product in database', 'error')
          return
        }

        const mergedPayload = {
          ...productPayload,
          ...savedRow,
          id: savedRow.id,
          sku: savedRow.sku || productPayload.sku,
          unit: savedRow.unit || productPayload.unit,
          stock_qty: Number(savedRow.stock ?? stock),
          selling_price: Number(savedRow.price ?? price),
          cost_price: Number(savedRow.cost_price ?? cost),
          unit_cost: Number(savedRow.cost_price ?? cost),
          reorder_level: Number(savedRow.reorder_level ?? reorder),
          category_name: savedRow.category_id ?? '',
          is_active: savedRow.is_active !== false ? 1 : 0
        }

        setLiveProducts(prev => prev.map(p => p.id === savedRow.id ? {
          ...p,
          ...mergedPayload,
          inventory_value: mergedPayload.stock_qty * mergedPayload.selling_price,
          qty_available: Math.max(0, mergedPayload.stock_qty - (p.qty_allocated || 0))
        } : p))
        saveSalesProduct(mergedPayload)
        await fetchLiveProducts(false)
        showToast(
          savedRow.is_active !== false
            ? `${savedRow.name} saved & published to storefront`
            : `${savedRow.name} saved (hidden from storefront)`,
          'success'
        )
      } else {
        const { data: savedRow, error } = await supabase
          .from('products')
          .insert(supabaseUpdates)
          .select('*')
          .single()

        if (error || !savedRow) {
          showToast(error?.message || 'Failed to create product in database', 'error')
          return
        }

        const mergedPayload = {
          ...productPayload,
          ...savedRow,
          id: savedRow.id,
          sku: savedRow.sku || `SMK-${String(savedRow.id).padStart(4, '0')}`,
          unit: savedRow.unit || productPayload.unit,
          stock_qty: Number(savedRow.stock ?? stock),
          selling_price: Number(savedRow.price ?? price),
          cost_price: Number(savedRow.cost_price ?? cost),
          unit_cost: Number(savedRow.cost_price ?? cost),
          reorder_level: Number(savedRow.reorder_level ?? reorder),
          category_name: savedRow.category_id ?? '',
          is_active: savedRow.is_active !== false ? 1 : 0
        }

        const newCreated: LiveSalesProduct = {
          product_type: 'sales',
          qty_allocated: 0,
          qty_available: mergedPayload.stock_qty,
          inventory_value: mergedPayload.stock_qty * mergedPayload.selling_price,
          ...mergedPayload
        }
        setLiveProducts(prev => [newCreated, ...prev])
        saveSalesProduct(mergedPayload)
        await fetchLiveProducts(false)
        showToast(`${savedRow.name} created & published to storefront`, 'success')
      }

      setIsBadgeStudioOpen(false)
      setIsProductModalOpen(false)
    } catch (err: any) {
      showToast(err?.message || 'Could not save product changes', 'error')
    } finally {
      setIsSavingProduct(false)
    }
  }

  const handleSaveBadgeStudioLive = async (payload: {
    badge: string
    badge_config: ProductBadgeConfig
  }) => {
    if (!selectedProduct?.id) return
    setIsSavingBadgeStudioLive(true)
    try {
      const cleanedConfig = sanitizeProductBadgeConfigForSave(payload.badge_config)
      const liveUpdates = {
        badge: payload.badge.trim() || null,
        badge_config: cleanedConfig,
      }

      const { data: savedRow, error } = await supabase
        .from('products')
        .update(liveUpdates)
        .eq('id', selectedProduct.id)
        .select('*')
        .single()

      if (error || !savedRow) {
        showToast(error?.message || 'Could not save badge design to database', 'error')
        return
      }

      const normalizedSavedConfig = sanitizeProductBadgeConfigForSave(savedRow.badge_config)
      setSelectedProduct((prev) =>
        prev && prev.id === savedRow.id
          ? {
              ...prev,
              badge: savedRow.badge ?? null,
              badge_config: normalizedSavedConfig,
            }
          : prev
      )
      setLiveProducts((prev) =>
        prev.map((p) =>
          p.id === savedRow.id
            ? {
                ...p,
                badge: savedRow.badge ?? null,
                badge_config: normalizedSavedConfig,
              }
            : p
        )
      )
      saveSalesProduct({
        ...selectedProduct,
        badge: savedRow.badge ?? null,
        badge_config: normalizedSavedConfig,
      })
      await fetchLiveProducts(false)
      showToast(`Badge design saved & published live for ${savedRow.name}`, 'success')
    } catch (err: any) {
      showToast(err?.message || 'Could not save badge design', 'error')
    } finally {
      setIsSavingBadgeStudioLive(false)
    }
  }

  /** Resolves the active Storefront badges for a product row (mirrors storefront strict opt-in rules). */
  const getActiveBadgesForRow = (p: LiveSalesProduct) => {
    const cfg = normalizeProductBadgeConfig(p.badge_config)
    const discountPct = computeDiscountPct(Number(p.selling_price || 0), p.compare_price ?? null)
    const items: Array<{
      key: 'custom' | 'discount'
      label: string
      svgUri?: string
      bgColor?: string
      textColor?: string
    }> = []

    if (cfg.custom.enabled) {
      const savedName = (cfg.custom.name || '').trim()
      if (cfg.custom.mode === 'svg') {
        const uri = svgMarkupToDataUri(cfg.custom.svgMarkup || '', cfg.custom.svgColorMap)
        if (uri) items.push({ key: 'custom', label: savedName || 'SVG', svgUri: uri })
      } else if ((cfg.custom.text || '').trim()) {
        items.push({
          key: 'custom',
          label: savedName || (cfg.custom.text || '').trim(),
          bgColor: cfg.custom.bgColor,
          textColor: cfg.custom.textColor,
        })
      }
    }

    if (cfg.discount.enabled) {
      const savedName = (cfg.discount.name || '').trim()
      if (cfg.discount.mode === 'svg') {
        const uri = svgMarkupToDataUri(cfg.discount.svgMarkup || '', cfg.discount.svgColorMap)
        if (uri) {
          items.push({
            key: 'discount',
            label: savedName || (discountPct > 0 ? `${discountPct}% OFF` : 'SVG'),
            svgUri: uri,
          })
        }
      } else if (discountPct > 0) {
        items.push({
          key: 'discount',
          label: savedName || `${discountPct}% OFF`,
          bgColor: cfg.discount.bgColor,
          textColor: cfg.discount.textColor,
        })
      }
    }

    return items
  }

  const countBadgedVariants = (p: LiveSalesProduct) =>
    (p.variants || []).filter((v) => getActiveBadgesForRow(v).length > 0).length

  const inventoryColumns: ColumnDef<LiveSalesProduct>[] = [
    {
      key: 'name',
      header: 'Product / Dish',
      defaultWidth: 320,
      accessor: (p) => {
        if (p.isParentGroupRow && p.parent_group_key) {
          return (
            <div className="flex items-center gap-3 font-sans select-none">
              <div className="w-10 h-10 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 overflow-hidden shrink-0 flex items-center justify-center relative">
                {p.image ? (
                  <img
                    src={p.image}
                    alt={p.name}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <Layers className="w-4 h-4 text-primary" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-xs text-zinc-800 dark:text-zinc-200 truncate">
                    {p.name}
                  </span>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 shrink-0">
                    {p.variantsCount} Variants
                  </span>
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                  {p.variantSummaryText}
                </div>
              </div>
            </div>
          )
        }

        return (
          <div className="flex items-center gap-3 font-sans">
            <div className="w-10 h-10 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 overflow-hidden shrink-0 flex items-center justify-center relative">
              {p.image ? (
                <img
                  src={p.image}
                  alt={p.name}
                  className="w-full h-full object-cover"
                  loading="lazy"
                  onError={(e) => {
                    ;(e.currentTarget as HTMLElement).style.display = 'none'
                    const fallback = (e.currentTarget as HTMLElement).nextElementSibling as HTMLElement
                    if (fallback) fallback.style.display = 'flex'
                  }}
                />
              ) : null}
              <div
                className={cn(
                  "w-full h-full flex items-center justify-center text-zinc-400",
                  p.image ? "hidden" : "flex"
                )}
              >
                <Package className="w-4 h-4 opacity-50" />
              </div>
            </div>
            <div className="min-w-0">
              <div className="font-medium text-xs text-zinc-800 dark:text-zinc-200 truncate">
                {p.isVariantChildRow && p.variant_label ? `${p.variant_label} (${p.name})` : p.name}
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                {p.sku} • {p.unit.toUpperCase()}
              </div>
            </div>
          </div>
        )
      },
      sortValue: (p) => `${p.parent_name || p.name} ${p.variant_label || ''}`,
    },
    {
      key: 'category_name',
      header: 'Category',
      defaultWidth: 155,
      accessor: (p) => {
        const catInfo = resolveProductCategoryInfo(p.category_name)
        return (
          <span
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border font-sans whitespace-nowrap',
              catInfo.isUncategorized
                ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:text-amber-300 dark:border-amber-800/60'
                : 'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700'
            )}
          >
            <Tag className="w-3 h-3 shrink-0" />
            {catInfo.label}
          </span>
        )
      },
      sortValue: (p) => resolveProductCategoryInfo(p.category_name).label,
    },
    {
      key: 'badges',
      header: 'Badges',
      defaultWidth: 175,
      accessor: (p) => {
        if (p.isParentGroupRow) {
          const badged = countBadgedVariants(p)
          return badged > 0 ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 font-sans whitespace-nowrap">
              <Tag className="w-3 h-3" />
              {badged} Badged
            </span>
          ) : (
            <span className="text-xs text-zinc-400 dark:text-zinc-500 font-sans">—</span>
          )
        }

        const items = getActiveBadgesForRow(p)
        if (items.length === 0) {
          return <span className="text-xs text-zinc-400 dark:text-zinc-500 font-sans">—</span>
        }

        return (
          <div className="flex flex-wrap items-center gap-1 font-sans">
            {items.map((b) =>
              b.svgUri ? (
                <span
                  key={b.key}
                  title={b.label}
                  className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-md border border-kumo-line bg-kumo-canvas text-[10.5px] font-semibold text-kumo-strong max-w-[155px] whitespace-nowrap"
                >
                  <img src={b.svgUri} alt={b.label} className="w-5 h-5 object-contain shrink-0" />
                  <span className="truncate">{b.label}</span>
                </span>
              ) : (
                <span
                  key={b.key}
                  title={b.label}
                  className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold leading-tight max-w-[140px] truncate whitespace-nowrap shadow-2xs"
                  style={{ backgroundColor: b.bgColor, color: b.textColor }}
                >
                  {b.label}
                </span>
              )
            )}
          </div>
        )
      },
      sortValue: (p) => (p.isParentGroupRow ? countBadgedVariants(p) : getActiveBadgesForRow(p).length),
    },
    {
      key: 'stock_qty',
      header: 'Physical (On-Hand)',
      defaultWidth: 150,
      accessor: (p) => (
        <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300 font-sans">
          {formatQuantity(p.stock_qty)} {p.unit}s
        </span>
      ),
      sortValue: (p) => p.stock_qty,
    },
    {
      key: 'estimated_incoming_qty',
      header: 'Estimated (In-Oven)',
      defaultWidth: 150,
      accessor: (p) => {
        const incomingQty = p.isParentGroupRow
          ? (p.estimated_incoming_qty || 0)
          : getEstimatedQtyForProduct(p)

        return (
          <span className="text-xs text-zinc-500 dark:text-zinc-400 font-sans">
            {incomingQty > 0 ? `+${formatQuantity(incomingQty)} ${p.unit}s` : '—'}
          </span>
        )
      },
      sortValue: (p) => p.isParentGroupRow ? (p.estimated_incoming_qty || 0) : getEstimatedQtyForProduct(p),
    },
    {
      key: 'is_active',
      header: 'Storefront',
      defaultWidth: 120,
      accessor: (p) => (
        <StatusBadge
          status={p.is_active !== 0 ? 'PUBLISHED' : 'HIDDEN'}
          label={p.is_active !== 0 ? 'Published' : 'Hidden'}
          variant={p.is_active !== 0 ? 'emerald' : 'zinc'}
        />
      ),
      sortValue: (p) => (p.is_active !== 0 ? 1 : 0),
    },
    {
      key: 'sellable_qty',
      header: 'Total Sellable (Online)',
      defaultWidth: 165,
      accessor: (p) => {
        if (p.is_active === 0) {
          return (
            <span className="text-xs font-medium text-zinc-400 dark:text-zinc-500 font-sans">
              0 (Hidden)
            </span>
          )
        }
        const sellable = p.isParentGroupRow
          ? (p.sellable_qty || 0)
          : Math.max(0, p.stock_qty + getEstimatedQtyForProduct(p) - (p.qty_allocated || 0))

        return (
          <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300 font-sans">
            {formatQuantity(sellable)} {p.unit}s
          </span>
        )
      },
      sortValue: (p) => {
        if (p.is_active === 0) return 0
        return p.isParentGroupRow
          ? (p.sellable_qty || 0)
          : Math.max(0, p.stock_qty + getEstimatedQtyForProduct(p) - (p.qty_allocated || 0))
      },
    },
    {
      key: 'selling_price',
      header: 'Selling Price',
      accessor: (p) => {
        if (p.isParentGroupRow && p.min_price !== undefined && p.max_price !== undefined) {
          return (
            <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300 font-sans">
              {p.min_price === p.max_price
                ? formatNaira(p.min_price)
                : `${formatNaira(p.min_price)} – ${formatNaira(p.max_price)}`}
            </span>
          )
        }
        return <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300 font-sans">{formatNaira(p.selling_price)}</span>
      },
      sortValue: (p) => p.selling_price,
    },
    {
      key: 'unit_cost',
      header: 'Cost Benchmark',
      accessor: (p) => {
        if (p.isParentGroupRow) {
          return <span className="text-xs text-zinc-500 dark:text-zinc-400 font-sans">{formatNaira(p.unit_cost)}</span>
        }
        return <span className="text-xs text-zinc-500 dark:text-zinc-400 font-sans">{formatNaira(p.unit_cost)}</span>
      },
      sortValue: (p) => p.unit_cost,
    },
    {
      key: 'inventory_value',
      header: 'Retail Valuation',
      accessor: (p) => (
        <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300 font-sans">
          {formatNaira(p.isParentGroupRow ? p.inventory_value : p.stock_qty * p.selling_price)}
        </span>
      ),
      sortValue: (p) => p.isParentGroupRow ? p.inventory_value : p.stock_qty * p.selling_price,
    },
    {
      key: 'actions',
      header: 'Action',
      defaultWidth: 160,
      accessor: (p) => {
        if (p.isParentGroupRow && p.parent_group_key) {
          const isExpanded = expandedParents[p.parent_group_key] !== false
          return (
            <div className="flex items-center gap-1.5 font-sans shrink-0" onClick={e => e.stopPropagation()}>
              <TableActionButton
                variant="outline"
                onClick={() => toggleParentGroup(p.parent_group_key!)}
              >
                {isExpanded ? 'Hide Variants' : `Show Variants (${p.variantsCount})`}
              </TableActionButton>
            </div>
          )
        }
        return (
          <div className="flex items-center gap-1.5 font-sans shrink-0" onClick={e => e.stopPropagation()}>
            {hasPermission('perm_sales_catalog') ? (
              <>
                <Tooltip content="Manually adjust on-hand stock for this variant">
                  <TableActionButton
                    variant="outline"
                    onClick={() => handleOpenAdjust(p)}
                  >
                    Adjust
                  </TableActionButton>
                </Tooltip>
                <Tooltip content="Edit variant pricing and reorder levels">
                  <TableActionButton
                    variant="primary"
                    onClick={() => handleOpenEdit(p)}
                  >
                    Edit
                  </TableActionButton>
                </Tooltip>
              </>
            ) : (
              <TableActionButton
                variant="outline"
                onClick={() => handleOpenDetails(p)}
              >
                View
              </TableActionButton>
            )}
          </div>
        )
      },
    },
  ]

  const dailyColumns: ColumnDef<DailySalesItem>[] = [
    {
      key: 'sale_date',
      header: 'Date',
      defaultWidth: 135,
      sortable: true,
      accessor: (d) => {
        const dt = parseLocalYMD(d.sale_date)
        return (
          <span className="font-medium text-xs text-zinc-800 dark:text-zinc-200 font-mono whitespace-nowrap">
            {dt ? dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : d.sale_date}
          </span>
        )
      },
      sortValue: (d) => d.sale_timestamp,
    },
    {
      key: 'sku',
      header: 'SKU Ref',
      accessor: (d) => <span className="font-medium text-xs text-zinc-700 dark:text-zinc-300 font-sans">{d.sku}</span>,
      sortValue: (d) => d.sku,
    },
    {
      key: 'product_name',
      header: 'Sold Product',
      accessor: (d) => <span className="font-medium text-xs text-zinc-800 dark:text-zinc-200 font-sans">{d.product_name}</span>,
      sortValue: (d) => d.product_name,
    },
    {
      key: 'qty_sold',
      header: 'Units Sold',
      accessor: (d) => <span className="font-medium text-xs text-zinc-700 dark:text-zinc-300 font-sans">{d.qty_sold} {d.unit}s</span>,
      sortValue: (d) => d.qty_sold,
    },
    {
      key: 'order_count',
      header: 'Customer Orders',
      accessor: (d) => <span className="text-xs text-zinc-600 dark:text-zinc-400 font-sans">{d.order_count} tickets</span>,
      sortValue: (d) => d.order_count,
    },
    {
      key: 'channel_breakdown',
      header: 'Channel Distribution',
      accessor: (d) => <span className="text-xs text-zinc-500 dark:text-zinc-400 font-sans">{d.channel_breakdown}</span>,
      sortValue: (d) => d.channel_breakdown,
    },
    {
      key: 'total_value',
      header: 'Gross Revenue',
      accessor: (d) => <span className="font-medium text-xs text-zinc-700 dark:text-zinc-300 font-sans">{formatNaira(d.total_value)}</span>,
      sortValue: (d) => d.total_value,
    },
  ]

  const conversionColumns: ColumnDef<StockConversionRecord>[] = [
    {
      key: 'conversion_ref',
      header: 'Conversion Ref',
      accessor: (c) => (
        <span className="font-mono font-bold text-xs text-kumo-strong">
          {c.conversion_ref}
        </span>
      ),
      sortValue: (c) => c.conversion_ref,
    },
    {
      key: 'created_at',
      header: 'Timestamp',
      accessor: (c) => (
        <span className="text-xs text-kumo-subtle font-mono">
          {formatDate(c.created_at)}
        </span>
      ),
      sortValue: (c) => c.created_at,
    },
    {
      key: 'source_product_name',
      header: 'Source Deducted',
      accessor: (c) => (
        <div>
          <span className="font-semibold text-xs text-kumo-strong block">{c.source_product_name}</span>
          <span className="text-xs text-rose-600 dark:text-rose-400 font-mono font-bold">
            -{c.source_qty_deducted} units
          </span>
        </div>
      ),
      sortValue: (c) => c.source_product_name,
    },
    {
      key: 'destination_product_name',
      header: 'Destination Added',
      accessor: (c) => (
        <div>
          <span className="font-semibold text-xs text-kumo-strong block">{c.destination_product_name}</span>
          <span className="text-xs text-emerald-600 dark:text-emerald-400 font-mono font-bold">
            +{c.destination_qty_added} units
          </span>
        </div>
      ),
      sortValue: (c) => c.destination_product_name,
    },
    {
      key: 'conversion_ratio',
      header: 'Ratio',
      accessor: (c) => (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-medium bg-kumo-tint border border-kumo-line text-kumo-strong">
          1 : {c.conversion_ratio}
        </span>
      ),
      sortValue: (c) => c.conversion_ratio,
    },
    {
      key: 'user_name',
      header: 'Authorized By',
      accessor: (c) => (
        <span className="text-xs text-kumo-subtle font-sans">
          {c.user_name}
        </span>
      ),
      sortValue: (c) => c.user_name,
    },
    {
      key: 'reason',
      header: 'Audit Notes',
      accessor: (c) => (
        <span className="text-xs text-kumo-subtle italic max-w-xs truncate block">
          {c.reason || 'Direct stock conversion'}
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-6 font-sans">
      <PageHeader
        title="Sales Inventory & Finished Goods"
        subtitle="Sales-ready smoked guinea fowls, 1-liter rice bowls, beef jerky, and fresh palm wine available for order fulfillment."
        actions={
          <div className="flex items-center gap-2">
            <ActionMenu
              label="Actions"
              size="md"
              items={[
                {
                  id: 'repackage',
                  label: 'Repackage / Convert Stock',
                  description: 'Convert whole units into packs or portions',
                  icon: <ArrowRightLeft className="w-4 h-4 text-[#c0201f]" />,
                  onClick: () => handleOpenConversionModal(),
                },
                ...(hasPermission('perm_sales_catalog')
                  ? [
                      {
                        id: 'manage-categories',
                        label: 'Manage Categories',
                        description: 'Add, rename, or organize storefront menu categories',
                        icon: <Tag className="w-4 h-4 text-[#c0201f]" />,
                        onClick: () => {
                          fetchCategories()
                          setIsCategoryModalOpen(true)
                        },
                      } as ActionMenuItem,
                    ]
                  : []),
                {
                  id: 'sync-backend',
                  label: isRefreshing ? 'Syncing Backend...' : 'Sync Backend',
                  description: 'Refresh live catalog & categories from Supabase',
                  icon: <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />,
                  disabled: isRefreshing,
                  onClick: () => {
                    fetchCategories()
                    fetchLiveProducts(true)
                    if (activeTab === 'daily') {
                      setDailySalesFetchNonce(n => n + 1)
                    }
                  },
                },
              ]}
            />
            {hasPermission('perm_sales_catalog') && (
              <Button
                variant="primary"
                size="md"
                onClick={() => handleOpenEdit()}
                leftIcon={<Plus className="w-4 h-4" />}
              >
                Add Sales Product
              </Button>
            )}
          </div>
        }
      />

      {/* KPI Stat Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        <MetricCard
          title="Total Finished Products"
          value={totalSKUs}
          description="Finished menu items"
          icon={<Package className="w-4 h-4 text-primary" />}
        />
        <MetricCard
          title="Physical Valuation"
          value={formatNaira(totalValuation)}
          description="Ready physical on-hand"
          icon={<DollarSign className="w-4 h-4 text-emerald-500" />}
        />
        <MetricCard
          title="In-Oven Buffer"
          value={`+${totalIncomingUnits} units`}
          description="Active & scheduled batch feed"
          icon={<Flame className="w-4 h-4 text-amber-500" />}
        />
        <MetricCard
          title={activeTab === 'daily' ? 'Units Sold' : 'Units Sold Today'}
          value={`${totalUnitsSoldKPI.toLocaleString()} units`}
          description={activeTab === 'daily' ? `${activeDailyRangeLabel} · Orders & POS` : 'Orders & POS sales today'}
          icon={<ShoppingCart className="w-4 h-4 text-blue-500" />}
        />
        <MetricCard
          title={activeTab === 'daily' ? 'Gross Sales' : 'Gross Sales Today'}
          value={formatNaira(totalRealizationKPI)}
          description={activeTab === 'daily' ? `${activeDailyRangeLabel} · Daily realization` : 'Today sales realization'}
          icon={<TrendingUp className="w-4 h-4 text-emerald-600" />}
        />
      </div>

      {/* Filter Tabs */}
      <div className="py-1 max-w-full overflow-x-auto [scrollbar-width:none]">
        <KumoTabs
          activeTab={activeTab}
          onChange={(val) => setActiveTab(val as any)}
          tabs={[
            { id: 'inventory', label: 'In Stock', badge: displayProducts.length },
            { id: 'daily', label: 'Daily Sales' },
            { id: 'conversions', label: 'Repackaging History', badge: stockConversions.length },
          ]}
        />
      </div>

      {/* Tables */}
      <div>
        {activeTab === 'inventory' ? (
          <DataTable
            data={groupedInventoryTableRows}
            columns={inventoryColumns}
            searchable={true}
            searchPlaceholder="Search parent product, variant, finished food item or SKU..."
            searchFilter={(item, query) => {
              const q = query.toLowerCase().trim()
              if (
                item.name.toLowerCase().includes(q) ||
                item.sku.toLowerCase().includes(q) ||
                (item.variantSummaryText && item.variantSummaryText.toLowerCase().includes(q))
              ) {
                return true
              }
              if (item.variants && item.variants.length > 0) {
                return item.variants.some(
                  v =>
                    v.name.toLowerCase().includes(q) ||
                    v.sku.toLowerCase().includes(q) ||
                    v.variant_label.toLowerCase().includes(q)
                )
              }
              return false
            }}
            title="Sales Product"
            exportFilename="smokey-sales-inventory"
            isRowExpandable={(p) => Boolean(p.isParentGroupRow && p.variants && p.variants.length > 0)}
            isRowExpanded={(p) => Boolean(p.parent_group_key && expandedParents[p.parent_group_key] !== false)}
            onToggleExpand={(p) => {
              if (p.parent_group_key) toggleParentGroup(p.parent_group_key)
            }}
            getSubRows={(p) => p.variants}
            onRowClick={(p) => {
              if (p.isParentGroupRow && p.parent_group_key) {
                toggleParentGroup(p.parent_group_key)
                return
              }
              handleOpenDetails(p)
            }}
          />
        ) : activeTab === 'daily' ? (
          <DataTable
            data={dailySalesRows}
            keyExtractor={(d) => d.id || `${d.sale_date}::${d.sku}::${d.product_name}`}
            columns={dailyColumns}
            searchable={true}
            searchPlaceholder="Search date, product, SKU, or channel..."
            searchFilter={(d, q) => {
              const dtLabel = parseLocalYMD(d.sale_date)?.toLocaleDateString('en-GB', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              }).toLowerCase() || ''
              return (
                d.sale_date.toLowerCase().includes(q) ||
                dtLabel.includes(q) ||
                d.product_name.toLowerCase().includes(q) ||
                d.sku.toLowerCase().includes(q) ||
                d.channel_breakdown.toLowerCase().includes(q)
              )
            }}
            dateRange={dailyDateRange}
            onDateRangeChange={(range) => setDailyDateRange(range)}
            externalDateFilter={true}
            initialSortKey="sale_date"
            initialSortDirection="desc"
            isLoading={isDailySalesLoading}
            tableId="sales_daily_breakdown_table"
            title="Daily Sales Ledger"
            exportFilename="smokey-daily-sales-breakdown"
            emptyMessage={`No confirmed sales found for ${activeDailyRangeLabel}. Try selecting another date or expanding the date range.`}
          />
        ) : (
          <DataTable
            data={stockConversions}
            columns={conversionColumns}
            searchable={true}
            searchPlaceholder="Search conversion ref, product or reason..."
            title="Stock Repackaging Record"
            dateField={(r) => r.created_at}
            exportFilename="smokey-repackaging-history"
          />
        )}
      </div>

      {/* Adjust Modal */}
      <Dialog
        isOpen={isAdjustModalOpen}
        onClose={() => setIsAdjustModalOpen(false)}
        title={`Adjust Stock: ${selectedProduct?.name}`}
        description="Manual finished stock intake or inventory reconciliation."
        maxWidth="lg"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="secondary" size="md" type="button" onClick={() => setIsAdjustModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="md" type="submit" form="sales-adjust-form">
              Save Adjustment
            </Button>
          </div>
        }
      >
        <form id="sales-adjust-form" onSubmit={handleConfirmAdjust} className="space-y-4">
          <div className="p-3 bg-kumo-surface border border-kumo-line rounded-lg text-xs space-y-1.5 font-sans">
            {selectedProduct?.variant_label && (
              <div className="flex justify-between items-center">
                <span className="text-kumo-subtle font-medium">Parent / Variant:</span>
                <span className="font-semibold text-kumo-strong text-xs">
                  {selectedProduct.parent_name} — {selectedProduct.variant_label}
                </span>
              </div>
            )}
            <div className="flex justify-between items-center">
              <span className="text-kumo-subtle font-medium">Current Stock:</span>
              <span className="font-semibold text-kumo-strong text-xs">{selectedProduct?.stock_qty} {selectedProduct?.unit}s</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-kumo-subtle font-medium">Selling Price:</span>
              <span className="font-semibold text-kumo-strong font-sans text-xs">{formatNaira(selectedProduct?.selling_price || 0)}</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-kumo-strong block">Adjustment Mode</label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setAdjustMode('add')}
                className={cn(
                  'py-2 px-3 rounded-lg text-xs font-semibold border transition-all',
                  adjustMode === 'add'
                    ? 'bg-emerald-500/10 border-emerald-500 text-emerald-700 dark:text-emerald-400'
                    : 'bg-kumo-surface border-kumo-line text-kumo-subtle hover:text-kumo-strong'
                )}
              >
                + Add Stock
              </button>
              <button
                type="button"
                onClick={() => setAdjustMode('set')}
                className={cn(
                  'py-2 px-3 rounded-lg text-xs font-semibold border transition-all',
                  adjustMode === 'set'
                    ? 'bg-blue-500/10 border-blue-500 text-blue-700 dark:text-blue-400'
                    : 'bg-kumo-surface border-kumo-line text-kumo-subtle hover:text-kumo-strong'
                )}
              >
                = Set Exact Stock
              </button>
              <button
                type="button"
                onClick={() => setAdjustMode('deduct')}
                className={cn(
                  'py-2 px-3 rounded-lg text-xs font-semibold border transition-all',
                  adjustMode === 'deduct'
                    ? 'bg-rose-500/10 border-rose-500 text-rose-700 dark:text-rose-400'
                    : 'bg-kumo-surface border-kumo-line text-kumo-subtle hover:text-kumo-strong'
                )}
              >
                − Deduct Stock
              </button>
            </div>
          </div>

          <UnitInput
            label={
              adjustMode === 'set'
                ? 'New Exact On-Hand Quantity'
                : adjustMode === 'deduct'
                  ? 'Quantity to Deduct'
                  : 'Quantity to Add'
            }
            value={adjustDelta}
            onChangeValue={setAdjustDelta}
            unit={selectedProduct?.unit || 'packs'}
            min={0}
            helperText={`Projected Balance: ${
              adjustMode === 'set'
                ? Math.max(0, Number(adjustDelta) || 0)
                : adjustMode === 'deduct'
                  ? Math.max(0, (selectedProduct?.stock_qty || 0) - Math.max(0, Number(adjustDelta) || 0))
                  : (selectedProduct?.stock_qty || 0) + Math.max(0, Number(adjustDelta) || 0)
            } ${selectedProduct?.unit || 'packs'}`}
            required
          />

          <Input
            label="Reason for Adjustment & Sign-off"
            value={adjustNotes}
            onChange={(e) => setAdjustNotes(e.target.value)}
            placeholder="e.g. Batch yield intake, damaged packs, or count correction"
            required
          />
        </form>
      </Dialog>

      {/* Edit/Create Modal */}
      <Dialog
        isOpen={isProductModalOpen}
        onClose={() => {
          setIsBadgeStudioOpen(false)
          setIsProductModalOpen(false)
        }}
        title={selectedProduct ? `Edit Product: ${selectedProduct.name}` : 'Register New Sales Product'}
        description="Configure product image, holding inventory, commercial pricing, and storefront availability."
        maxWidth="lg"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="secondary" size="md" type="button" onClick={() => setIsProductModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              type="submit"
              form="sales-product-form"
              disabled={isUploadingImage || isSavingProduct}
            >
              {isUploadingImage
                ? 'Uploading image...'
                : isSavingProduct
                  ? 'Saving...'
                  : selectedProduct
                    ? 'Update Product'
                    : 'Create Product'}
            </Button>
          </div>
        }
      >
        <form id="sales-product-form" onSubmit={handleConfirmProduct} className="space-y-4 text-xs font-sans">
          {/* Section 1: Product Media & Identity */}
          <div className="space-y-2">
            <label className="text-[12px] font-semibold text-kumo-strong block">
              Product Photo & Menu Imagery
            </label>
            <FileUpload
              value={productForm.image || ''}
              onChange={(newUrl) => setProductForm(prev => ({ ...prev, image: newUrl }))}
              onFilesAccepted={handleProductImageFilesAccepted}
              title={isUploadingImage ? 'Uploading image to CDN...' : 'Click to upload or drop product photo'}
              description="PNG, JPG, or WEBP up to 5MB (Square or 4:3 recommended)"
              browseLabel={isUploadingImage ? 'Uploading...' : 'Browse image'}
              draggingLabel="Drop product image"
              accept="image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp"
              showBorderBeam={true}
              showFileList={true}
            />
            <span className="text-[11px] text-kumo-subtle block">
              Photo renders on the Sales Inventory catalog and storefront digital menu.
            </span>
          </div>

          <Input
            label="Product Title"
            placeholder="e.g. Full Smokey Guineafowl (Chopped)"
            value={productForm.name}
            onChange={(e) => setProductForm(prev => ({ ...prev, name: e.target.value }))}
            required
            autoFocus
          />

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[12px] font-medium text-kumo-strong">
                Menu Category (Storefront)
              </label>
              {hasPermission('perm_sales_catalog') && (
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(true)}
                  className="text-[11px] font-medium text-[#c0201f] hover:underline cursor-pointer"
                >
                  + Manage Categories
                </button>
              )}
            </div>
            <Select
              value={productForm.category_id}
              onChange={(e) => setProductForm(prev => ({ ...prev, category_id: e.target.value }))}
              helperText={
                !productForm.category_id
                  ? 'Currently Uncategorized — choose a category above or assign one later.'
                  : undefined
              }
              options={[
                ...orderedCategories.map(c => ({ value: c.id, label: formatCategoryPath(c.id) || c.label })),
                { value: '', label: 'Uncategorized (No Category Assigned)' },
              ]}
            />
          </div>

          <Input
            label="Short Description"
            placeholder="e.g. Firewood smoked whole bird with signature dry pepper rub"
            value={productForm.short_desc}
            onChange={(e) => setProductForm(prev => ({ ...prev, short_desc: e.target.value }))}
          />

          {/* Section 2: SKU Code & Unit of Measure */}
          <div className="space-y-2">
            <Input
              label={
                !selectedProduct && !isVariantMode
                  ? 'SKU Code (Auto-generated)'
                  : 'SKU Code'
              }
              placeholder="e.g. SMK-0074"
              value={productForm.sku}
              onChange={(e) => setProductForm(prev => ({ ...prev, sku: e.target.value }))}
              readOnly={!selectedProduct && !isVariantMode}
              disabled={!selectedProduct && !isVariantMode}
              helperText={
                !selectedProduct && !isVariantMode
                  ? 'Automatically assigned to prevent collisions with existing products or variants.'
                  : !selectedProduct && isVariantMode
                    ? 'Variant mode enabled: enter or match the SKU of the product variant you are linking.'
                    : 'Unique internal product identifier.'
              }
              required
            />
            {!selectedProduct && (
              <div className="flex items-center justify-between rounded-lg border border-kumo-line bg-kumo-canvas/50 px-3 py-2">
                <div>
                  <span className="text-[11px] font-medium text-kumo-strong block">
                    Add as variant of an existing product
                  </span>
                  <span className="text-[10.5px] text-kumo-subtle block">
                    Turn on only if you want to edit the SKU manually to match an existing variant.
                  </span>
                </div>
                <Toggle
                  checked={isVariantMode}
                  onCheckedChange={(checked) => {
                    setIsVariantMode(checked)
                    if (!checked) {
                      setProductForm(prev => ({ ...prev, sku: getNextAvailableSku(displayProducts) }))
                    }
                  }}
                />
              </div>
            )}
          </div>

          <Select
            label="Unit of Measure"
            value={productForm.unit}
            onChange={(e) => setProductForm(prev => ({ ...prev, unit: e.target.value }))}
            options={[
              { value: 'portion', label: 'Portions / Single Servings' },
              { value: 'unit', label: 'Whole Birds / Whole Units' },
              { value: 'pack', label: 'Takeout Packs & Food Bowls' },
              { value: 'piece', label: 'Pieces' },
              { value: 'bottle', label: 'Bottles / Cans' },
            ]}
          />

          {/* Section 3: Physical Stock On-Hand & Reorder Alert */}
          <Input
            label="Physical Stock (On-Hand)"
            type="number"
            min="0"
            value={productForm.stock_qty}
            onChange={(e) => setProductForm(prev => ({ ...prev, stock_qty: Number(e.target.value) }))}
            required
          />

          <Input
            label="Reorder Alert Threshold"
            type="number"
            min="0"
            value={productForm.reorder_level}
            onChange={(e) => setProductForm(prev => ({ ...prev, reorder_level: Number(e.target.value) }))}
            required
          />

          {/* Section 4: Commercial Pricing & Benchmark */}
          <Input
            label="Customer Selling Price (₦)"
            type="number"
            min="0"
            value={productForm.selling_price}
            onChange={(e) => setProductForm(prev => ({ ...prev, selling_price: Number(e.target.value) }))}
            required
          />

          <Input
            label="Original / Compare-At Price (₦ — Optional)"
            type="number"
            min="0"
            placeholder="e.g. 25000 (leave empty for no % Off discount badge)"
            value={productForm.compare_price}
            onChange={(e) => setProductForm(prev => ({ ...prev, compare_price: e.target.value }))}
            helperText={
              Number(productForm.compare_price) > Number(productForm.selling_price) && Number(productForm.compare_price) > 0
                ? `Storefront will show ${Math.round(((Number(productForm.compare_price) - Number(productForm.selling_price)) / Number(productForm.compare_price)) * 100)}% OFF discount badge`
                : 'Must be higher than selling price to display a storefront % OFF discount ribbon.'
            }
          />

          <Input
            label="Unit Cost Benchmark (₦)"
            type="number"
            min="0"
            value={productForm.unit_cost}
            onChange={(e) => setProductForm(prev => ({ ...prev, unit_cost: Number(e.target.value) }))}
            required
          />

          {/* Live Commercial Valuation & Gross Margin Preview Card */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 shadow-2xs font-sans">
            <div className="p-3 space-y-1">
              <span className="block text-xs text-zinc-500 dark:text-zinc-400 font-normal">
                Estimated Gross Margin
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 text-[13px]">
                  {formatNaira(Math.max(0, Number(productForm.selling_price) - Number(productForm.unit_cost)))}
                </span>
                <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                  ({productForm.selling_price > 0 ? Math.round(((Number(productForm.selling_price) - Number(productForm.unit_cost)) / Number(productForm.selling_price)) * 100) : 0}% margin)
                </span>
              </div>
            </div>
            <div className="p-3 space-y-1">
              <span className="block text-xs text-zinc-500 dark:text-zinc-400 font-normal">
                Initial Retail Valuation
              </span>
              <span className="block font-mono font-semibold text-zinc-900 dark:text-zinc-100 text-[13px]">
                {formatNaira(Number(productForm.stock_qty || 0) * Number(productForm.selling_price || 0))}
              </span>
            </div>
          </div>

          {/* Section 5: Online Storefront Visibility, Promo Badge & Cutoff */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 shadow-2xs font-sans">
            <div className="p-3.5 flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Publish to Web Storefront
                </span>
                <span className="block text-[11px] text-zinc-500 dark:text-zinc-400 leading-tight">
                  Product will be visible and available for online orders when in-stock or baking
                </span>
              </div>
              <Toggle
                checked={productForm.is_active}
                onChange={(checked) => setProductForm(prev => ({ ...prev, is_active: checked }))}
                size="md"
              />
            </div>

            <div className="p-3.5">
              {(() => {
                const normCfg = normalizeProductBadgeConfig(productForm.badge_config)
                const discountPct = computeDiscountPct(
                  Number(productForm.selling_price || 0),
                  productForm.compare_price
                )
                const hasCustom = normCfg.custom.enabled
                const hasDiscount = normCfg.discount.enabled && (discountPct > 0 || normCfg.discount.mode === 'svg')

                return (
                  <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
                    <StorefrontProductCardPreview
                      productName={productForm.name}
                      productImage={productForm.image}
                      sellingPrice={Number(productForm.selling_price || 0)}
                      comparePrice={productForm.compare_price}
                      unit={productForm.unit}
                      badgeConfig={productForm.badge_config}
                      size="compact"
                      onCardClick={() => setIsBadgeStudioOpen(true)}
                    />

                    <div className="flex-1 min-w-0 space-y-3 w-full">
                      <div className="space-y-0.5">
                        <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          Storefront Card Preview &amp; Badges
                        </span>
                        <span className="block text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          This is how the product card appears live on the storefront. Open Badge Studio to toggle badges, customize shapes or upload an SVG, and drag them into place.
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span
                          className={cn(
                            'px-2 py-0.5 rounded-md border font-medium',
                            hasCustom
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : 'border-kumo-line bg-kumo-canvas text-kumo-subtle'
                          )}
                        >
                          Custom Badge:{' '}
                          {hasCustom
                            ? (normCfg.custom.name?.trim() ||
                                (normCfg.custom.mode === 'svg' ? 'SVG Active' : normCfg.custom.text || 'On'))
                            : 'Off'}
                        </span>
                        <span
                          className={cn(
                            'px-2 py-0.5 rounded-md border font-medium',
                            hasDiscount
                              ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                              : 'border-kumo-line bg-kumo-canvas text-kumo-subtle'
                          )}
                        >
                          Discount % OFF:{' '}
                          {hasDiscount
                            ? (normCfg.discount.name?.trim() || (discountPct > 0 ? `${discountPct}% OFF` : 'SVG Active'))
                            : 'Off'}
                        </span>
                      </div>

                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        leftIcon={<Palette className="w-3.5 h-3.5 text-[#c0201f]" />}
                        onClick={() => setIsBadgeStudioOpen(true)}
                      >
                        Open Badge Studio
                      </Button>
                    </div>
                  </div>
                )
              })()}
            </div>

            <div className="p-3.5 space-y-1">
              <TimePicker
                label="Same-Day Order Cutoff (Lagos Time)"
                placeholder="Select cutoff time (default 3:00 PM for Rice)..."
                value={productForm.same_day_cutoff}
                onChange={(val) => setProductForm(prev => ({ ...prev, same_day_cutoff: val }))}
              />
              <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                Leave empty for default (Rice defaults to 15:00 / 3:00 PM daily).
              </span>
            </div>
          </div>

          {/* Section 5b: Free Shipping & Location Eligibility */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 shadow-2xs font-sans">
            <div className="p-3.5 flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Free Shipping
                </span>
                <span className="block text-[11px] text-zinc-500 dark:text-zinc-400 leading-tight">
                  Waive delivery fee when this item qualifies or is featured in a promo
                </span>
              </div>
              <Toggle
                checked={productForm.free_shipping}
                onChange={(checked) => setProductForm(prev => ({ ...prev, free_shipping: checked }))}
                size="md"
              />
            </div>

            {productForm.free_shipping && (
              <div className="p-3.5 space-y-4">
                <div className="pb-3.5 flex items-center justify-between gap-4 border-b border-kumo-line">
                  <div className="space-y-0.5">
                    <span className="block text-[12px] font-semibold text-kumo-strong">
                      Allow with Mixed Cart
                    </span>
                    <span className="block text-[11px] text-kumo-subtle leading-tight">
                      Keep free or reduced delivery active even when other non-free-delivery items are added to the same cart
                    </span>
                  </div>
                  <Toggle
                    checked={productForm.free_shipping_allow_mixed_cart}
                    onChange={(checked) => setProductForm(prev => ({ ...prev, free_shipping_allow_mixed_cart: checked }))}
                    size="sm"
                  />
                </div>

                <Select
                  label="Delivery Location Scope"
                  size="md"
                  value={productForm.free_shipping_zone_mode}
                  onChange={(e) =>
                    setProductForm(prev => ({
                      ...prev,
                      free_shipping_zone_mode: e.target.value as 'all' | 'exclude' | 'include',
                    }))
                  }
                  helperText={
                    productForm.free_shipping_zone_mode === 'all'
                      ? 'Free delivery applies to every active Lagos delivery location.'
                      : undefined
                  }
                  options={[
                    {
                      value: 'all',
                      label: 'All Lagos delivery locations',
                      description: 'Free delivery applies everywhere',
                    },
                    {
                      value: 'exclude',
                      label: 'All locations except selected',
                      description: 'Exclude specific areas or pricing zones',
                    },
                    {
                      value: 'include',
                      label: 'Selected locations only',
                      description: 'Limit free delivery to chosen areas or zones',
                    },
                  ]}
                />

                {productForm.free_shipping_zone_mode !== 'all' && (
                  <DeliveryLocationPicker
                    mode={productForm.free_shipping_zone_mode}
                    zones={deliveryZones}
                    areas={allDeliveryAreas}
                    selectedZoneIds={productForm.free_shipping_zone_ids}
                    selectedAreas={productForm.free_shipping_areas}
                    onChange={({ zoneIds, areas }) =>
                      setProductForm(prev => ({
                        ...prev,
                        free_shipping_zone_ids: zoneIds,
                        free_shipping_areas: areas,
                      }))
                    }
                  />
                )}

                <div className="pt-4 border-t border-kumo-line space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-0.5">
                      <span className="block text-[12px] font-semibold text-kumo-strong leading-4">
                        Custom Delivery Fee Overrides
                      </span>
                      <span className="block text-[11px] text-kumo-subtle leading-tight">
                        Charge a custom flat fee instead of Free or standard rates for selected locations.
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      leftIcon={<Plus className="w-3.5 h-3.5" />}
                      onClick={() =>
                        setProductForm(prev => ({
                          ...prev,
                          free_shipping_fee_overrides: [
                            ...prev.free_shipping_fee_overrides,
                            { fee: '', zone_ids: [], areas: [] },
                          ],
                        }))
                      }
                    >
                      Add Fee Rule
                    </Button>
                  </div>

                  {productForm.free_shipping_fee_overrides.length > 0 && (
                    <div className="space-y-3">
                      {productForm.free_shipping_fee_overrides.map((rule, ruleIdx) => {
                        const parsedFee = Number(rule.fee)
                        const hasValidFee = rule.fee.trim() !== '' && Number.isFinite(parsedFee) && parsedFee >= 0
                        return (
                          <div
                            key={`fee-override-rule-${ruleIdx}`}
                            className="rounded-lg border border-kumo-line bg-kumo-canvas/50 p-3 space-y-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[12px] font-semibold text-kumo-strong">
                                {hasValidFee
                                  ? `Rule ${ruleIdx + 1} · ${formatNaira(parsedFee)} flat delivery fee`
                                  : `Custom Fee Rule ${ruleIdx + 1}`}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setProductForm(prev => ({
                                    ...prev,
                                    free_shipping_fee_overrides: prev.free_shipping_fee_overrides.filter(
                                      (_, i) => i !== ruleIdx
                                    ),
                                  }))
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-kumo-subtle hover:text-[#c0201f] transition-colors bg-transparent border-0 p-0 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Remove
                              </button>
                            </div>

                            <Input
                              label="Custom Delivery Fee (₦)"
                              type="number"
                              min="0"
                              placeholder="e.g. 500"
                              value={rule.fee}
                              onChange={(e) => {
                                const val = e.target.value
                                setProductForm(prev => ({
                                  ...prev,
                                  free_shipping_fee_overrides: prev.free_shipping_fee_overrides.map((item, i) =>
                                    i === ruleIdx ? { ...item, fee: val } : item
                                  ),
                                }))
                              }}
                            />

                            <DeliveryLocationPicker
                              mode="custom"
                              label="Applies to Locations"
                              helperText="Customers in these zones or areas pay this flat fee instead of Free or the standard zone fee."
                              zones={deliveryZones}
                              areas={allDeliveryAreas}
                              selectedZoneIds={rule.zone_ids}
                              selectedAreas={rule.areas}
                              onChange={({ zoneIds, areas }) =>
                                setProductForm(prev => ({
                                  ...prev,
                                  free_shipping_fee_overrides: prev.free_shipping_fee_overrides.map((item, i) =>
                                    i === ruleIdx ? { ...item, zone_ids: zoneIds, areas } : item
                                  ),
                                }))
                              }
                            />
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Section 6: Pre-Order Configuration */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 shadow-2xs font-sans">
            <div className="p-3.5 flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Enable Pre-Order
                </span>
                <span className="block text-[11px] text-zinc-500 dark:text-zinc-400 leading-tight">
                  Accept advance orders with pre-order open, close, and fulfillment release dates
                </span>
              </div>
              <Toggle
                checked={productForm.preorder_enabled}
                onChange={(checked) => setProductForm(prev => ({ ...prev, preorder_enabled: checked }))}
                size="md"
              />
            </div>

            {productForm.preorder_enabled && (
              <div className="p-3.5 space-y-4">
                <DateTimePicker
                  label="Pre-Order Begins (Open Date & Time)"
                  placeholder="Select pre-order open date and time..."
                  value={productForm.preorder_open_at}
                  onChange={(val) => setProductForm(prev => ({ ...prev, preorder_open_at: val }))}
                />
                <DateTimePicker
                  label="Pre-Order Closes (End Date & Time)"
                  placeholder="Select pre-order close date and time..."
                  value={productForm.preorder_close_at}
                  onChange={(val) => setProductForm(prev => ({ ...prev, preorder_close_at: val }))}
                />
                <SingleDatePicker
                  label="Ready / Fulfillment Date"
                  placeholder="Select ready / fulfillment date..."
                  value={productForm.preorder_release_date}
                  onChange={(val) => setProductForm(prev => ({ ...prev, preorder_release_date: val }))}
                />
                <Select
                  label="Pre-Order Status"
                  value={productForm.preorder_status}
                  onChange={(e) => setProductForm(prev => ({ ...prev, preorder_status: e.target.value }))}
                  options={[
                    { value: 'open', label: 'Open' },
                    { value: 'scheduled', label: 'Scheduled' },
                    { value: 'closed', label: 'Closed' },
                    { value: 'completed', label: 'Completed' },
                  ]}
                />
                <Select
                  label="Delivery Scheduling Mode"
                  value={productForm.preorder_scheduling_mode}
                  onChange={(e) => setProductForm(prev => ({ ...prev, preorder_scheduling_mode: e.target.value }))}
                  options={[
                    { value: 'schedule_after_release', label: 'Schedule after release date' },
                    { value: 'schedule_at_checkout', label: 'Require delivery date at checkout' },
                  ]}
                />
                <Input
                  label="Max Pre-Order Capacity"
                  type="number"
                  min="0"
                  placeholder="Unlimited"
                  value={productForm.preorder_max_capacity}
                  onChange={(e) => setProductForm(prev => ({ ...prev, preorder_max_capacity: e.target.value }))}
                />
                <Input
                  label="Customer Pre-Order Note"
                  value={productForm.preorder_message}
                  onChange={(e) => setProductForm(prev => ({ ...prev, preorder_message: e.target.value }))}
                  placeholder="e.g. Freshly smoked & ready for dispatch on release date"
                />
                <div className="pt-3 flex items-center justify-between gap-4 border-t border-zinc-100 dark:border-zinc-800">
                  <div className="space-y-0.5">
                    <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Feature in Homepage Pre-Order Spotlight
                    </span>
                    <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                      Highlights this pre-order on the storefront Home screen
                    </span>
                  </div>
                  <Toggle
                    checked={productForm.homepage_promo_enabled}
                    onChange={(checked) => setProductForm(prev => ({ ...prev, homepage_promo_enabled: checked }))}
                    size="sm"
                  />
                </div>
                {productForm.homepage_promo_enabled && (
                  <div className="space-y-4 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                    <Input
                      label="Spotlight Headline"
                      value={productForm.homepage_promo_headline}
                      onChange={(e) => setProductForm(prev => ({ ...prev, homepage_promo_headline: e.target.value }))}
                      placeholder="e.g. Early Bird Festive Pre-Order"
                    />
                    <Input
                      label="Spotlight Description"
                      value={productForm.homepage_promo_description}
                      onChange={(e) => setProductForm(prev => ({ ...prev, homepage_promo_description: e.target.value }))}
                      placeholder="Short promotional copy for the home spotlight card"
                    />
                    <Input
                      label="Spotlight CTA Button Label"
                      value={productForm.homepage_promo_cta_label}
                      onChange={(e) => setProductForm(prev => ({ ...prev, homepage_promo_cta_label: e.target.value }))}
                      placeholder="Pre-order Now"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Section 7: Dispatch Capacity Surcharge */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 shadow-2xs font-sans">
            <div className="p-3.5 flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Dispatch Capacity Surcharge
                </span>
                <span className="block text-[11px] text-zinc-500 dark:text-zinc-400 leading-tight">
                  Apply extra dispatch fee when large quantities exceed standard rider box capacity
                </span>
              </div>
              <Toggle
                checked={productForm.dispatch_surcharge_enabled}
                onChange={(checked) => setProductForm(prev => ({ ...prev, dispatch_surcharge_enabled: checked }))}
                size="md"
              />
            </div>

            {productForm.dispatch_surcharge_enabled && (
              <div className="p-3.5 space-y-4">
                <Select
                  label="Trigger Condition"
                  value={productForm.dispatch_threshold_operator}
                  onChange={(e) => setProductForm(prev => ({ ...prev, dispatch_threshold_operator: e.target.value }))}
                  options={[
                    { value: 'gt', label: 'Greater than (>)' },
                    { value: 'gte', label: 'At least (>=)' },
                  ]}
                />
                <Input
                  label="Threshold Quantity"
                  type="number"
                  min="1"
                  value={productForm.dispatch_threshold_qty}
                  onChange={(e) => setProductForm(prev => ({ ...prev, dispatch_threshold_qty: e.target.value }))}
                />
                <Input
                  label="Fee Multiplier"
                  type="number"
                  min="1"
                  step="0.5"
                  value={productForm.dispatch_fee_multiplier}
                  onChange={(e) => setProductForm(prev => ({ ...prev, dispatch_fee_multiplier: e.target.value }))}
                />
                <Input
                  label="Fixed Surcharge (₦)"
                  type="number"
                  min="0"
                  value={productForm.dispatch_fixed_surcharge}
                  onChange={(e) => setProductForm(prev => ({ ...prev, dispatch_fixed_surcharge: e.target.value }))}
                />
                <Input
                  label="Customer Surcharge Notice"
                  value={productForm.dispatch_customer_message}
                  onChange={(e) => setProductForm(prev => ({ ...prev, dispatch_customer_message: e.target.value }))}
                  placeholder="Dedicated rider dispatch applies for large orders"
                />
              </div>
            )}
          </div>
        </form>
      </Dialog>

      {/* Nested Storefront Badge Customizer Studio Modal (overlays Edit Product modal) */}
      <BadgeStudioModal
        isOpen={isProductModalOpen && isBadgeStudioOpen}
        onClose={() => setIsBadgeStudioOpen(false)}
        productName={productForm.name}
        productImage={productForm.image}
        sellingPrice={Number(productForm.selling_price || 0)}
        comparePrice={productForm.compare_price}
        unit={productForm.unit}
        badgeConfig={productForm.badge_config}
        canSaveLive={Boolean(selectedProduct?.id)}
        isSavingLive={isSavingBadgeStudioLive}
        onApply={({ badge, badge_config }) => {
          setProductForm((prev) => ({
            ...prev,
            badge,
            badge_config,
          }))
        }}
        onSaveLive={handleSaveBadgeStudioLive}
      />

      {/* Dish Details Modal — Desaturated Grey Layout with Clean Aligned Rows matching Website Orders */}
      {selectedDetailsProduct && (() => {
        const p = selectedDetailsProduct
        const incomingInfo = incomingByDish[String(p.id)] || incomingByDish[p.name.toLowerCase().trim()]
        const incomingQty = incomingInfo ? incomingInfo.qty : (p.estimated_incoming_qty || 0)
        const allocated = p.qty_allocated || 0
        const sellable = Math.max(0, p.stock_qty + incomingQty - allocated)
        const unitMargin = p.selling_price - p.unit_cost
        const marginPct = p.selling_price > 0 ? Math.round((unitMargin / p.selling_price) * 100) : 0
        const activeBatches = incomingInfo?.batches || []

        return (
          <Dialog
            isOpen={isDetailsModalOpen}
            onClose={() => setIsDetailsModalOpen(false)}
            title={`Product Details: ${p.name}`}
            description="Physical holding inventory, active oven batches, and storefront availability."
            maxWidth="2xl"
            footer={
              <div className="flex items-center justify-between w-full">
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => setIsDetailsModalOpen(false)}
                >
                  Close
                </Button>
                {hasPermission('perm_sales_catalog') && (
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="md"
                      onClick={() => {
                        setIsDetailsModalOpen(false)
                        handleOpenAdjust(p)
                      }}
                      leftIcon={<SlidersHorizontal className="w-3.5 h-3.5" />}
                    >
                      Adjust Stock
                    </Button>
                    <Button
                      variant="primary"
                      size="md"
                      onClick={() => {
                        setIsDetailsModalOpen(false)
                        handleOpenEdit(p)
                      }}
                      leftIcon={<Plus className="w-3.5 h-3.5" />}
                    >
                      Edit Product & Pricing
                    </Button>
                  </div>
                )}
              </div>
            }
          >
            <div className="space-y-4 font-sans text-xs">
              {/* Master Divided Card Container (Desaturated Grey matching Website Orders modal) */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800 shadow-2xs">
                
                {/* Section 1: Three-Tier Inventory & Availability */}
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                      Inventory Availability & Pipeline
                    </span>
                  </div>

                  <div className="space-y-2.5 pt-1">
                    <div className="flex items-start text-[13px]">
                      <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Physical (On-Hand)</span>
                      <div className="flex items-center gap-2">
                        <span className="text-zinc-900 dark:text-zinc-100 font-bold">
                          {formatQuantity(p.stock_qty)} {p.unit}s
                        </span>
                        <span className="text-xs text-zinc-500 dark:text-zinc-400 font-normal">
                          (Ready in holding warmer / chiller)
                        </span>
                      </div>
                    </div>

                    <div className="flex items-start text-[13px]">
                      <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Estimated (In-Oven)</span>
                      <div className="flex items-center gap-2">
                        <span className="text-zinc-900 dark:text-zinc-100 font-semibold">
                          +{formatQuantity(incomingQty)} {p.unit}s
                        </span>
                        <span className="text-xs text-zinc-500 dark:text-zinc-400 font-normal">
                          (Active oven & next shift runs)
                        </span>
                      </div>
                    </div>

                    <div className="flex items-start text-[13px]">
                      <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Packaging Allocation</span>
                      <div className="flex items-center gap-2">
                        <span className="text-zinc-900 dark:text-zinc-100 font-medium">
                          {allocated} {p.unit}s
                        </span>
                        <span className="text-xs text-zinc-500 dark:text-zinc-400 font-normal">
                          (Locked for active orders being packed)
                        </span>
                      </div>
                    </div>

                    <div className="flex items-start text-[13px]">
                      <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Total Sellable (Online)</span>
                      <div className="flex items-center gap-2">
                        <span className="text-zinc-900 dark:text-zinc-100 font-bold text-sm">
                          {formatQuantity(sellable)} {p.unit}s
                        </span>
                        <span className="text-xs text-zinc-500 dark:text-zinc-400 font-normal">
                          (Formula: Physical + Estimated - Allocated)
                        </span>
                      </div>
                    </div>

                    <div className="flex items-start text-[13px]">
                      <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Storefront Status</span>
                      <div>
                        {p.is_active === 0 ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-zinc-100 text-zinc-600 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700">
                            Hidden from Storefront
                          </span>
                        ) : p.stock_qty > 0 ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-zinc-100 text-zinc-800 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700">
                            In Stock Ready
                          </span>
                        ) : incomingQty > 0 ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-zinc-100 text-zinc-800 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700">
                            Pre-Order (Baking in Oven)
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-zinc-100 text-zinc-800 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700">
                            Sold Out
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-start text-[13px]">
                      <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Reorder Threshold</span>
                      <span className="text-zinc-900 dark:text-zinc-100 font-medium">
                        Alert triggers when stock drops below {p.reorder_level} {p.unit}s
                      </span>
                    </div>
                  </div>
                </div>

                {/* Section 2: Commercial Pricing & Valuation */}
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                      Commercial & Cost Profile
                    </span>
                  </div>

                  <div className="space-y-2.5 pt-1">
                    <div className="flex items-start text-[13px]">
                      <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">SKU Reference</span>
                      <span className="text-zinc-900 dark:text-zinc-100 font-mono font-semibold">{p.sku}</span>
                    </div>

                    <div className="flex items-start text-[13px]">
                      <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Customer Selling Price</span>
                      <span className="text-zinc-900 dark:text-zinc-100 font-semibold">{formatNaira(p.selling_price)}</span>
                    </div>

                    <div className="flex items-start text-[13px]">
                      <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Production Cost Benchmark</span>
                      <span className="text-zinc-900 dark:text-zinc-100 font-medium">{formatNaira(p.unit_cost)}</span>
                    </div>

                    <div className="flex items-start text-[13px]">
                      <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">Unit Gross Margin</span>
                      <div className="flex items-center gap-2">
                        <span className="text-zinc-900 dark:text-zinc-100 font-medium">{formatNaira(unitMargin)}</span>
                        <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-mono font-semibold bg-zinc-100 text-zinc-800 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700">
                          {marginPct}% margin
                        </span>
                      </div>
                    </div>

                    <div className="flex items-start text-[13px]">
                      <span className="w-40 sm:w-52 shrink-0 text-zinc-500 dark:text-zinc-400 font-normal">On-Hand Physical Valuation</span>
                      <span className="text-zinc-900 dark:text-zinc-100 font-semibold">{formatNaira(p.stock_qty * p.selling_price)}</span>
                    </div>
                  </div>
                </div>

                {/* Section 3: Active Batches Feeding This Dish */}
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                      In-Flight Oven Batches Feeding This Product
                    </span>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400 font-normal">
                      {activeBatches.length} active run{activeBatches.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  {activeBatches.length === 0 ? (
                    <div className="py-4 text-center text-xs text-zinc-500 dark:text-zinc-400 italic">
                      No active oven batches currently feeding this item.
                    </div>
                  ) : (
                    <div className="space-y-2 pt-1">
                      {activeBatches.map(b => (
                        <div
                          key={b.id}
                          className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/30 flex items-center justify-between flex-wrap gap-2 text-xs"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">{b.batch_ref}</span>
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-zinc-100 text-zinc-800 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700 capitalize">
                                {b.status === 'in_production' ? 'Cooking in Oven' : 'Queued Prep'}
                              </span>
                            </div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              Schedule: {b.batch_schedule === 'tomorrow_morning' ? 'Tomorrow Morning Run' : 'Today Oven Run'} • Target: {b.estimated_ready_time || 'Pending'}
                            </div>
                          </div>
                          <div className="text-right">
                            <span className="font-bold text-zinc-900 dark:text-zinc-100 text-xs">
                              +{b.expected_output} {p.unit}s
                            </span>
                            <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">
                              Buffered online
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

              </div>
            </div>
          </Dialog>
        )
      })()}

      {/* Stock Conversion & Product Repackaging Modal */}
      <Dialog
        isOpen={isConversionModalOpen}
        onClose={() => {
          setIsConversionModalOpen(false)
          setConversionError(null)
        }}
        title="Inventory Stock Conversion & Repackaging"
        description="Convert stock between compatible sales formats without generating false physical stock or disturbing incoming oven buffers."
        maxWidth="2xl"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button
              variant="secondary"
              size="md"
              type="button"
              onClick={() => {
                setIsConversionModalOpen(false)
                setConversionError(null)
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              type="submit"
              form="stock-conversion-form"
              disabled={
                !conversionSourceId ||
                !conversionDestId ||
                !conversionQty ||
                Number(conversionQty) <= 0 ||
                Number(conversionQty) > selectedSourceAvailable ||
                Boolean(selectedConversionRule?.requires_processing)
              }
            >
              Confirm Repackaging
            </Button>
          </div>
        }
      >
        <form id="stock-conversion-form" onSubmit={handleConfirmConversion} className="space-y-4 font-sans text-xs">
          {/* Informational Guidance Alert */}
          <div className="p-3.5 rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50/70 dark:bg-blue-950/40 text-blue-950 dark:text-blue-100 flex items-start gap-2.5">
            <div className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-xs shrink-0 select-none mt-0.5">
              !
            </div>
            <div className="space-y-0.5 text-xs leading-relaxed">
              <span className="font-semibold block">Stock Repackaging / Format Allocation</span>
              <span>
                Converts existing on-hand physical stock into compatible retail formats. Total underlying physical units remain conserved.
              </span>
            </div>
          </div>

          {conversionError && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{conversionError}</span>
            </div>
          )}

          {/* Source Product Selector */}
          <div className="space-y-1.5">
            <label className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100 block">
              Source Product (Format to Deduct)
            </label>
            <Select
              value={conversionSourceId}
              onChange={(e) => {
                const val = e.target.value === '' ? '' : Number(e.target.value)
                setConversionSourceId(val)
                setConversionDestId('')
                setConversionQty('')
                setConversionError(null)
              }}
              options={[
                { value: '', label: 'Select source product...' },
                ...displayProducts.map(p => ({
                  value: p.id,
                  label: `${p.name} (${p.stock_qty} ${p.unit} in store, ${Math.max(0, p.stock_qty - (p.qty_allocated || 0))} available)`
                }))
              ]}
              size="md"
            />
            {selectedSourceProd && (
              <div className="flex items-center justify-between text-[11px] text-kumo-subtle pt-0.5 px-1">
                <span>
                  Physical On-Hand: <strong className="font-mono text-kumo-strong">{selectedSourceProd.stock_qty} {selectedSourceProd.unit}</strong>
                </span>
                <span>
                  Allocated: <strong className="font-mono text-amber-600">{selectedSourceProd.qty_allocated || 0}</strong> &bull; Available to Repackage:{' '}
                  <strong className="font-mono text-emerald-600 dark:text-emerald-400">{selectedSourceAvailable} {selectedSourceProd.unit}</strong>
                </span>
              </div>
            )}
          </div>

          {/* Destination Product Selector */}
          <div className="space-y-1.5">
            <label className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100 block">
              Destination Product (Target Format to Receive)
            </label>
            <Select
              value={conversionDestId}
              onChange={(e) => {
                const val = e.target.value === '' ? '' : Number(e.target.value)
                setConversionDestId(val)
                setConversionError(null)
              }}
              options={[
                { value: '', label: conversionSourceId ? 'Select destination product format...' : 'Select source product first...' },
                ...compatibleRules.map(r => ({
                  value: r.destination_product_id,
                  label: `${r.destination_product_name} (${r.requires_processing ? 'Requires Kitchen Processing' : `Ratio 1 : ${r.conversion_ratio}`})`
                }))
              ]}
              disabled={!conversionSourceId || compatibleRules.length === 0}
              size="md"
            />
            {conversionSourceId && compatibleRules.length === 0 && (
              <span className="text-[11px] text-amber-600 italic block px-1">
                No configured conversion rules for this item. Only products with pre-mapped conversion ratios can be repackaged.
              </span>
            )}
          </div>

          {/* If Transformation Requires Processing: Display Guardrail Alert */}
          {selectedConversionRule?.requires_processing && (
            <div className="rounded-2xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/70 dark:bg-rose-950/40 p-4 space-y-2.5 text-xs text-rose-900 dark:text-rose-200">
              <div className="flex items-center gap-2.5 font-semibold text-[13px]">
                <div className="w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center font-bold text-xs shrink-0 select-none">
                  !
                </div>
                <span>Physical Kitchen Processing Required</span>
              </div>
              <p className="leading-relaxed text-xs">
                Converting <strong>{selectedSourceProd?.name}</strong> into <strong>{selectedDestProd?.name}</strong> alters the physical product state (requires cutting, drying, or secondary smoking). Direct inventory conversion is prohibited to preserve inventory integrity.
              </p>
              <div className="pt-1">
                <Button
                  variant="primary"
                  size="sm"
                  type="button"
                  onClick={() => {
                    setIsConversionModalOpen(false)
                    navigate('/production/batches')
                  }}
                  leftIcon={<Flame className="w-3.5 h-3.5" />}
                >
                  Go to Kitchen Production Batches
                </Button>
              </div>
            </div>
          )}

          {/* Direct Repackaging Fields (When processing is NOT required) */}
          {selectedConversionRule && !selectedConversionRule.requires_processing && selectedDestProd && (
            <div className="space-y-4 pt-2">
              {/* Ratio Badge */}
              <div className="p-3 rounded-xl border border-kumo-line bg-kumo-base flex items-center justify-between text-xs">
                <span className="text-kumo-subtle font-medium">Configured Repackage Ratio:</span>
                <span className="font-mono font-bold text-kumo-strong text-sm">
                  1 {selectedSourceProd?.unit} = {selectedConversionRule.conversion_ratio} {selectedDestProd.unit}s
                </span>
              </div>

              {/* Quantity to Convert Input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100 block">
                    Quantity of Source to Deduct ({selectedSourceProd?.unit}s)
                  </label>
                  <span className="text-[11px] text-kumo-subtle">
                    Max: <strong className="font-mono text-kumo-strong">{selectedSourceAvailable}</strong>
                  </span>
                </div>
                <div className="flex items-center rounded-lg border border-kumo-line bg-kumo-base overflow-hidden h-10 shadow-2xs focus-within:ring-2 focus-within:ring-primary focus-within:border-primary">
                  <input
                    type="number"
                    step="1"
                    min="1"
                    max={selectedSourceAvailable}
                    value={conversionQty === '' ? '' : conversionQty}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => {
                      const val = e.target.value
                      setConversionQty(val === '' ? '' : Number(val))
                      setConversionError(null)
                    }}
                    onWheel={(e) => e.currentTarget.blur()}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                        e.preventDefault()
                      }
                    }}
                    className="flex-1 min-w-0 h-full px-3 text-[13px] font-sans text-kumo-strong bg-transparent focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    placeholder="e.g. 2"
                  />
                  <span className="w-20 shrink-0 h-full flex items-center justify-center text-center px-1 text-[11px] font-medium text-kumo-subtle bg-kumo-tint/60 border-l border-kumo-line select-none lowercase">
                    {selectedSourceProd?.unit}s
                  </span>
                </div>
                {Number(conversionQty) > selectedSourceAvailable && (
                  <span className="text-[11px] text-rose-600 block px-1">
                    Cannot convert more than available {selectedSourceAvailable} {selectedSourceProd?.unit}s.
                  </span>
                )}
              </div>

              {/* Live Before / After Calculation Card */}
              {Number(conversionQty) > 0 && (
                <div className="p-3.5 rounded-xl border border-kumo-line bg-kumo-base shadow-2xs space-y-3 font-sans">
                  <span className="text-[11px] font-bold text-kumo-strong uppercase tracking-wider block">
                    Live Stock Movement Preview
                  </span>

                  <div className="divide-y divide-kumo-line/50 text-xs">
                    {/* Source deduction */}
                    <div className="py-2 flex items-center justify-between">
                      <div>
                        <span className="font-semibold text-kumo-strong block">{selectedSourceProd?.name}</span>
                        <span className="text-[11px] text-kumo-subtle font-mono">Deducting from on-hand</span>
                      </div>
                      <div className="text-right font-mono">
                        <span className="text-rose-600 dark:text-rose-400 font-bold block">
                          -{conversionQty} {selectedSourceProd?.unit}s
                        </span>
                        <span className="text-[11px] text-kumo-subtle">
                          New Stock: {Math.max(0, (selectedSourceProd?.stock_qty || 0) - Number(conversionQty))}
                        </span>
                      </div>
                    </div>

                    {/* Destination receipt */}
                    <div className="py-2 flex items-center justify-between">
                      <div>
                        <span className="font-semibold text-kumo-strong block">{selectedDestProd.name}</span>
                        <span className="text-[11px] text-kumo-subtle font-mono">Receiving into ready stock</span>
                      </div>
                      <div className="text-right font-mono">
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold block">
                          +{Number(conversionQty) * selectedConversionRule.conversion_ratio} {selectedDestProd.unit}s
                        </span>
                        <span className="text-[11px] text-kumo-subtle">
                          New Stock: {selectedDestProd.stock_qty + (Number(conversionQty) * selectedConversionRule.conversion_ratio)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-kumo-line/60 flex items-center gap-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>
                      Physical Stock Conserved: Net physical units remain exactly identical before and after.
                    </span>
                  </div>
                </div>
              )}

              {/* Audit Reason Input */}
              <Input
                label="Repackaging Reason / Audit Note"
                placeholder="e.g. Broken down for weekend individual order fulfillment"
                value={conversionReason}
                onChange={(e) => setConversionReason(e.target.value)}
              />
            </div>
          )}
        </form>
      </Dialog>

      {/* Manage Product Categories Modal */}
      <Dialog
        isOpen={isCategoryModalOpen}
        onClose={() => {
          setIsCategoryModalOpen(false)
          setEditingCategoryId(null)
          setConfirmDeleteCategoryId(null)
        }}
        title="Manage Product Categories"
        description="Add, rename, or remove storefront categories. Deleting a category preserves all products inside it as Uncategorized until reassigned."
        maxWidth="lg"
        footer={
          <div className="flex items-center justify-end w-full">
            <Button
              variant="secondary"
              size="md"
              type="button"
              onClick={() => {
                setIsCategoryModalOpen(false)
                setEditingCategoryId(null)
                setConfirmDeleteCategoryId(null)
              }}
            >
              Done
            </Button>
          </div>
        }
      >
        <div className="space-y-5 text-xs font-sans">
          {/* Add New Category Card — one field per line */}
          <form
            onSubmit={handleCreateCategory}
            className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Add New Category
              </span>
              {newCategoryName.trim() && (
                <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                  slug: {buildUniqueCategorySlug(newCategoryName)}
                </span>
              )}
            </div>

            <Input
              label="Category Name"
              placeholder="e.g. Buka Rice"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              required
            />

            <Select
              label="Parent Category (Optional)"
              value={newCategoryParentId}
              onChange={(e) => setNewCategoryParentId(e.target.value)}
              options={[
                { value: '', label: 'None (Top-Level Category)' },
                ...orderedCategories
                  .filter(c => !c.parent_id)
                  .map(c => ({ value: c.id, label: c.label })),
              ]}
            />

            <Input
              label="Description (Optional)"
              placeholder="e.g. Signature buka rice dishes & bowls"
              value={newCategoryDesc}
              onChange={(e) => setNewCategoryDesc(e.target.value)}
            />

            <div className="flex justify-end pt-1">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={isSavingCategory}
                disabled={isSavingCategory || !newCategoryName.trim()}
                leftIcon={<FolderPlus className="w-3.5 h-3.5" />}
              >
                Add Category
              </Button>
            </div>
          </form>

          {/* Existing Storefront Categories */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Active Storefront Categories ({categories.length})
              </span>
              {categoryProductCounts.uncategorized > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-900/20 dark:text-amber-300 dark:border-amber-800/60">
                  {categoryProductCounts.uncategorized} Uncategorized Product{categoryProductCounts.uncategorized === 1 ? '' : 's'}
                </span>
              )}
            </div>

            {categories.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 text-center text-xs text-zinc-500 dark:text-zinc-400">
                No categories configured yet. Add a category above to organize storefront products.
              </div>
            ) : (
              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                {orderedCategories.map((cat) => {
                  const assignedCount = categoryProductCounts.byCategory[cat.id] || 0
                  const isEditing = editingCategoryId === cat.id
                  const isConfirmingDelete = confirmDeleteCategoryId === cat.id
                  const parentLabel = cat.parent_id ? categories.find(p => p.id === cat.parent_id)?.label : null

                  return (
                    <div
                      key={cat.id}
                      className={cn(
                        'p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-2.5',
                        cat.parent_id && 'ml-5 border-l-2 border-l-[#c0201f]/40'
                      )}
                    >
                      {isEditing ? (
                        <div className="space-y-3">
                          <Input
                            label="Category Name"
                            value={editingCategoryName}
                            onChange={(e) => setEditingCategoryName(e.target.value)}
                            autoFocus
                          />
                          <Select
                            label="Parent Category (Optional)"
                            value={editingCategoryParentId}
                            onChange={(e) => setEditingCategoryParentId(e.target.value)}
                            options={[
                              { value: '', label: 'None (Top-Level Category)' },
                              ...orderedCategories
                                .filter(c => c.id !== cat.id && c.parent_id !== cat.id)
                                .map(c => ({ value: c.id, label: formatCategoryPath(c.id) || c.label })),
                            ]}
                          />
                          <Input
                            label="Description (Optional)"
                            value={editingCategoryDesc}
                            onChange={(e) => setEditingCategoryDesc(e.target.value)}
                            placeholder="Optional short category description"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setEditingCategoryId(null)}
                              disabled={isSavingCategory}
                            >
                              Cancel
                            </Button>
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              isLoading={isSavingCategory}
                              disabled={isSavingCategory || !editingCategoryName.trim()}
                              onClick={() => handleSaveCategoryEdit(cat.id)}
                            >
                              Save Changes
                            </Button>
                          </div>
                        </div>
                      ) : isConfirmingDelete ? (
                        <div className="space-y-2.5 rounded-lg bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 p-3">
                          <p className="text-xs text-zinc-800 dark:text-zinc-200 leading-relaxed">
                            Remove <span className="font-semibold">{cat.label}</span>?{' '}
                            {assignedCount > 0 ? (
                              <>
                                The <span className="font-semibold">{assignedCount}</span> product{assignedCount === 1 ? '' : 's'} under it will{' '}
                                <span className="font-semibold text-zinc-900 dark:text-white">NOT</span> be deleted — they will stay in Inventory as{' '}
                                <span className="font-semibold text-amber-700 dark:text-amber-300">Uncategorized</span> until you assign a new category.
                              </>
                            ) : (
                              <>No products are currently assigned to this category.</>
                            )}
                          </p>
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => setConfirmDeleteCategoryId(null)}
                              disabled={isSavingCategory}
                            >
                              Cancel
                            </Button>
                            <Button
                              type="button"
                              variant="destructive"
                              size="xs"
                              isLoading={isSavingCategory}
                              disabled={isSavingCategory}
                              onClick={() => handleDeleteCategory(cat)}
                            >
                              Confirm Remove
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              {parentLabel && (
                                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                                  {parentLabel} &gt;
                                </span>
                              )}
                              <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                                {cat.label}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
                                {cat.id}
                              </span>
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                                {assignedCount} item{assignedCount === 1 ? '' : 's'}
                              </span>
                            </div>
                            {cat.description && (
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                {cat.description}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => handleStartEditCategory(cat)}
                              leftIcon={<Pencil className="w-3 h-3" />}
                            >
                              Edit
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => {
                                setEditingCategoryId(null)
                                setConfirmDeleteCategoryId(cat.id)
                              }}
                              leftIcon={<Trash2 className="w-3 h-3 text-rose-600" />}
                              className="text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                            >
                              Remove
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </Dialog>
    </div>
  )
}
export default SalesInventoryPage
