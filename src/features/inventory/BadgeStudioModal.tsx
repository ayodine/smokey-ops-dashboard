import React, { useEffect, useRef, useState } from 'react'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Toggle } from '@/components/ui/Toggle'
import { BadgeLayerConfig, BadgeRenderMode, BadgeShape, ProductBadgeConfig } from '@/lib/smokeyData'
import { cn } from '@/lib/utils'
import {
  Check,
  Code2,
  Move,
  RotateCcw,
  Sparkles,
  Trash2,
  Type,
  Upload,
} from 'lucide-react'
import {
  BadgeLayerKey,
  computeDiscountPct,
  DEFAULT_CUSTOM_LAYER,
  DEFAULT_DISCOUNT_LAYER,
  extractSvgColors,
  normalizeHexColor,
  normalizeProductBadgeConfig,
  sanitizeProductBadgeConfigForSave,
  sanitizeSvgMarkup,
  STARBURST_POLYGON,
  StorefrontProductCardPreview,
  svgMarkupToDataUri,
} from './StorefrontProductCardPreview'

const BG_SWATCHES = ['#c0201f', '#15803d', '#feb012', '#1c1917', '#ffffff']
const TEXT_SWATCHES = ['#ffffff', '#1c1917', '#fef08a']

const SHAPE_OPTIONS: Array<{ id: BadgeShape; label: string }> = [
  { id: 'pill', label: 'Pill' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'sharp', label: 'Sharp' },
  { id: 'slant', label: 'Slant' },
  { id: 'ribbon', label: 'Ribbon' },
  { id: 'burst', label: 'Burst' },
]

export interface BadgeStudioModalProps {
  isOpen: boolean
  onClose: () => void
  productName: string
  productImage: string
  sellingPrice: number
  comparePrice: string
  unit: string
  badgeConfig: ProductBadgeConfig
  canSaveLive?: boolean
  isSavingLive?: boolean
  onApply: (payload: {
    badge: string
    badge_config: ProductBadgeConfig
  }) => void
  onSaveLive?: (payload: {
    badge: string
    badge_config: ProductBadgeConfig
  }) => Promise<void> | void
}

export const BadgeStudioModal: React.FC<BadgeStudioModalProps> = ({
  isOpen,
  onClose,
  productName,
  productImage,
  sellingPrice,
  comparePrice,
  unit,
  badgeConfig,
  canSaveLive = false,
  isSavingLive = false,
  onApply,
  onSaveLive,
}) => {
  const [draft, setDraft] = useState(() => normalizeProductBadgeConfig(badgeConfig))
  const [selectedLayer, setSelectedLayer] = useState<BadgeLayerKey>('custom')
  const [svgError, setSvgError] = useState<string | null>(null)
  const [showSvgCodeBox, setShowSvgCodeBox] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const discountPct = computeDiscountPct(sellingPrice, comparePrice)

  useEffect(() => {
    if (!isOpen) return
    const norm = normalizeProductBadgeConfig(badgeConfig)
    setDraft(norm)
    setSvgError(null)
    setShowSvgCodeBox(false)
    if (norm.custom.enabled) setSelectedLayer('custom')
    else if (norm.discount.enabled) setSelectedLayer('discount')
    else setSelectedLayer('custom')
  }, [isOpen, badgeConfig])

  const activeLayer: BadgeLayerConfig = draft[selectedLayer]

  const patchLayer = (key: BadgeLayerKey, patch: Partial<BadgeLayerConfig>) => {
    setDraft((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        ...patch,
      },
    }))
  }

  const handleToggleLayer = (key: BadgeLayerKey, enabled: boolean) => {
    setDraft((prev) => {
      const nextLayer = { ...prev[key], enabled }
      if (key === 'custom' && enabled && !nextLayer.text?.trim() && nextLayer.mode === 'shape') {
        nextLayer.text = 'Promo'
      }
      return {
        ...prev,
        [key]: nextLayer,
      }
    })
    if (enabled) {
      setSelectedLayer(key)
    }
  }

  const handleSvgFileUpload = async (file: File | null | undefined) => {
    if (!file) return
    setSvgError(null)
    if (!file.name.toLowerCase().endsWith('.svg') && file.type !== 'image/svg+xml') {
      setSvgError('Please upload a valid .svg file.')
      return
    }
    if (file.size > 32768) {
      setSvgError('SVG file is too large (max 32 KB).')
      return
    }
    try {
      const rawText = await file.text()
      const cleaned = sanitizeSvgMarkup(rawText)
      if (!cleaned) {
        setSvgError('Could not parse valid <svg> markup from this file.')
        return
      }
      const suggestedName = file.name
        .replace(/\.svg$/i, '')
        .replace(/[-_]+/g, ' ')
        .trim()
        .replace(/\b\w/g, (ch) => ch.toUpperCase())
      patchLayer(selectedLayer, {
        enabled: true,
        mode: 'svg',
        svgMarkup: cleaned,
        svgColorMap: {},
        ...(!activeLayer.name?.trim() && suggestedName ? { name: suggestedName } : {}),
      })
    } catch {
      setSvgError('Failed to read SVG file.')
    }
  }

  const handleResetAll = () => {
    setDraft({
      version: 2,
      custom: { ...DEFAULT_CUSTOM_LAYER },
      discount: { ...DEFAULT_DISCOUNT_LAYER },
    })
    setSvgError(null)
  }

  const handleResetPosition = () => {
    const def = selectedLayer === 'discount' ? DEFAULT_DISCOUNT_LAYER : DEFAULT_CUSTOM_LAYER
    patchLayer(selectedLayer, { x: def.x, y: def.y })
  }

  const buildPayload = () => {
    const cleaned = sanitizeProductBadgeConfigForSave(draft)
    const syncedBadgeText =
      cleaned.custom?.enabled && cleaned.custom.mode === 'shape'
        ? (cleaned.custom.text || '').trim()
        : ''
    return {
      badge: syncedBadgeText,
      badge_config: cleaned,
    }
  }

  const handlePrimarySave = async () => {
    const payload = buildPayload()
    onApply(payload)
    if (canSaveLive && onSaveLive) {
      await onSaveLive(payload)
    }
    onClose()
  }

  const currentSvgPreviewUri =
    activeLayer.mode === 'svg' && activeLayer.svgMarkup
      ? svgMarkupToDataUri(activeLayer.svgMarkup, activeLayer.svgColorMap)
      : ''

  const detectedSvgColors =
    activeLayer.mode === 'svg' && activeLayer.svgMarkup
      ? extractSvgColors(activeLayer.svgMarkup)
      : []

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      zIndex="z-[70]"
      maxWidth="3xl"
      title="Badge Studio"
      description="Turn badges on, choose a standard shape or upload an SVG, and drag into position on the card."
      footer={
        <div className="flex items-center justify-between gap-2.5 w-full">
          <Button
            type="button"
            variant="tertiary"
            size="sm"
            leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
            onClick={handleResetAll}
          >
            Reset
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="md" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="md"
              isLoading={isSavingLive}
              leftIcon={canSaveLive ? <Sparkles className="w-3.5 h-3.5" /> : undefined}
              onClick={handlePrimarySave}
            >
              {canSaveLive ? 'Save & Publish Live' : 'Apply Badge'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start font-sans">
        {/* LEFT: Clean Interactive Storefront Card Canvas */}
        <div className="md:col-span-5 rounded-xl border border-kumo-line bg-kumo-canvas/60 p-4 flex flex-col items-center gap-3">
          <div className="w-full flex items-center justify-between">
            <span className="text-[11px] font-semibold text-kumo-subtle flex items-center gap-1.5">
              <Move className="w-3.5 h-3.5 text-[#c0201f]" />
              Drag to position
            </span>
            {activeLayer.enabled && (
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-mono text-kumo-subtle bg-kumo-base px-1.5 py-0.5 rounded border border-kumo-line">
                  {Math.round(activeLayer.x)}%, {Math.round(activeLayer.y)}%
                </span>
                <button
                  type="button"
                  onClick={handleResetPosition}
                  title="Reset badge position"
                  className="p-1 rounded text-kumo-subtle hover:text-kumo-strong hover:bg-kumo-tint transition-colors cursor-pointer bg-transparent border-0"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>

          <StorefrontProductCardPreview
            productName={productName}
            productImage={productImage}
            sellingPrice={sellingPrice}
            comparePrice={comparePrice}
            unit={unit}
            badgeConfig={draft}
            interactive
            size="canvas"
            selectedLayer={selectedLayer}
            onSelectLayer={setSelectedLayer}
            onMoveLayer={(key, x, y) => patchLayer(key, { x, y })}
          />

          <p className="text-[11px] text-kumo-subtle text-center leading-snug m-0">
            {draft.custom.enabled || draft.discount.enabled
              ? 'Click or drag any badge directly on the product image.'
              : 'Turn on Custom Badge or Discount % OFF on the right to preview.'}
          </p>
        </div>

        {/* RIGHT: Simple 2-Step Customization Controls */}
        <div className="md:col-span-7 space-y-4">
          {/* Step 1: Turn Badges On / Off */}
          <div className="rounded-xl border border-kumo-line bg-kumo-base divide-y divide-kumo-line overflow-hidden">
            {/* Row 1: Custom Badge */}
            <div
              onClick={() => setSelectedLayer('custom')}
              className={cn(
                'px-3.5 py-3 flex items-center justify-between gap-3 cursor-pointer transition-colors',
                selectedLayer === 'custom' ? 'bg-kumo-tint/60' : 'hover:bg-kumo-tint/30'
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={cn(
                    'w-2 h-2 rounded-full shrink-0',
                    selectedLayer === 'custom' ? 'bg-[#c0201f]' : 'bg-zinc-300 dark:bg-zinc-600'
                  )}
                />
                <div className="min-w-0">
                  <span className="block text-[12.5px] font-semibold text-kumo-strong leading-tight">
                    Custom Badge
                  </span>
                  <span className="block text-[11px] text-kumo-subtle truncate">
                    Promo, Free Delivery, or custom SVG
                  </span>
                </div>
              </div>
              <div onClick={(e) => e.stopPropagation()}>
                <Toggle
                  checked={draft.custom.enabled}
                  onChange={(checked) => handleToggleLayer('custom', checked)}
                  size="sm"
                />
              </div>
            </div>

            {/* Row 2: Discount % OFF */}
            <div
              onClick={() => setSelectedLayer('discount')}
              className={cn(
                'px-3.5 py-3 flex items-center justify-between gap-3 cursor-pointer transition-colors',
                selectedLayer === 'discount' ? 'bg-kumo-tint/60' : 'hover:bg-kumo-tint/30'
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={cn(
                    'w-2 h-2 rounded-full shrink-0',
                    selectedLayer === 'discount' ? 'bg-[#c0201f]' : 'bg-zinc-300 dark:bg-zinc-600'
                  )}
                />
                <div className="min-w-0">
                  <span className="block text-[12.5px] font-semibold text-kumo-strong leading-tight">
                    Discount Badge (% OFF)
                  </span>
                  <span className="block text-[11px] text-kumo-subtle truncate">
                    {discountPct > 0
                      ? `Shows ${discountPct}% OFF from Compare-at Price`
                      : 'Set Compare-at Price > Selling Price to auto-calculate % OFF'}
                  </span>
                </div>
              </div>
              <div onClick={(e) => e.stopPropagation()}>
                <Toggle
                  checked={draft.discount.enabled}
                  onChange={(checked) => handleToggleLayer('discount', checked)}
                  size="sm"
                />
              </div>
            </div>
          </div>

          {/* Step 2: Style Controls for Selected Layer */}
          {activeLayer.enabled ? (
            <div className="rounded-xl border border-kumo-line bg-kumo-base p-4 space-y-4">
              {/* 2-Option Segmented Mode Switcher */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-kumo-canvas border border-kumo-line">
                {(
                  [
                    { id: 'shape' as BadgeRenderMode, label: 'Standard Badge', icon: Type },
                    { id: 'svg' as BadgeRenderMode, label: 'SVG Import', icon: Upload },
                  ]
                ).map((opt) => {
                  const Icon = opt.icon
                  const isActive = activeLayer.mode === opt.id
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setSvgError(null)
                        patchLayer(selectedLayer, { mode: opt.id })
                      }}
                      className={cn(
                        'py-1.5 px-3 rounded-md text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer border-0',
                        isActive
                          ? 'bg-kumo-base text-kumo-strong shadow-2xs ring-1 ring-kumo-line'
                          : 'bg-transparent text-kumo-subtle hover:text-kumo-strong'
                      )}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {opt.label}
                    </button>
                  )
                })}
              </div>

              {activeLayer.mode === 'shape' ? (
                <div className="space-y-4">
                  {/* Text Input for Custom Badge */}
                  {selectedLayer === 'custom' && (
                    <Input
                      label="Badge Text"
                      value={activeLayer.text || ''}
                      onChange={(e) => patchLayer('custom', { text: e.target.value })}
                      placeholder="e.g. Free Delivery, Promo, Hot Deal"
                    />
                  )}

                  {selectedLayer === 'discount' && discountPct <= 0 && (
                    <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-[11.5px] text-amber-800 dark:text-amber-300">
                      Add a Compare-at Price higher than Selling Price in Edit Product to display the calculated % OFF badge.
                    </div>
                  )}

                  {/* Shape Selector */}
                  <div className="space-y-2">
                    <span className="block text-[12px] font-semibold text-kumo-strong">Shape</span>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                      {SHAPE_OPTIONS.map((opt) => {
                        const selected = (activeLayer.shape || 'pill') === opt.id
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => patchLayer(selectedLayer, { shape: opt.id })}
                            className={cn(
                              'py-2 px-1.5 rounded-lg border flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer',
                              selected
                                ? 'border-[#c0201f] bg-[#c0201f]/8 text-kumo-strong ring-1 ring-[#c0201f]'
                                : 'border-kumo-line bg-kumo-canvas/40 text-kumo-subtle hover:text-kumo-strong hover:bg-kumo-tint'
                            )}
                          >
                            <div className="h-4 flex items-center justify-center">
                              {opt.id === 'pill' && <span className="w-7 h-3 rounded-full bg-current opacity-85 block" />}
                              {opt.id === 'rounded' && <span className="w-7 h-3 rounded-[3px] bg-current opacity-85 block" />}
                              {opt.id === 'sharp' && <span className="w-7 h-3 rounded-[1px] bg-current opacity-85 block" />}
                              {opt.id === 'slant' && (
                                <span
                                  className="w-7 h-3 rounded-[2px] bg-current opacity-85 block"
                                  style={{ transform: 'skewX(-14deg)' }}
                                />
                              )}
                              {opt.id === 'ribbon' && (
                                <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current opacity-85">
                                  <path d="M5 2h14v19l-7-4.5L5 21V2z" />
                                </svg>
                              )}
                              {opt.id === 'burst' && (
                                <svg viewBox="0 0 64 64" className="w-4 h-4 fill-current opacity-85">
                                  <polygon points={STARBURST_POLYGON} />
                                </svg>
                              )}
                            </div>
                            <span className="text-[10.5px] font-semibold leading-none">{opt.label}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* Background & Text Color Controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                    {/* Background Color */}
                    <div className="space-y-2">
                      <span className="block text-[12px] font-semibold text-kumo-strong">
                        Background Color
                      </span>
                      <div className="flex items-center gap-1.5">
                        <label className="relative w-7 h-7 rounded-md border border-kumo-line overflow-hidden cursor-pointer shrink-0">
                          <input
                            type="color"
                            aria-label="Background color"
                            value={normalizeHexColor(activeLayer.bgColor, '#c0201f')}
                            onChange={(e) => patchLayer(selectedLayer, { bgColor: e.target.value })}
                            className="absolute inset-[-6px] w-10 h-10 cursor-pointer border-0 p-0"
                          />
                        </label>
                        <input
                          type="text"
                          aria-label="Background hex color"
                          value={activeLayer.bgColor || '#c0201f'}
                          onChange={(e) => {
                            if (/^#[0-9a-fA-F]{0,6}$/.test(e.target.value)) {
                              patchLayer(selectedLayer, { bgColor: e.target.value })
                            }
                          }}
                          onBlur={(e) =>
                            patchLayer(selectedLayer, {
                              bgColor: normalizeHexColor(e.target.value, '#c0201f'),
                            })
                          }
                          className="w-[78px] h-7 px-2 rounded-md border border-kumo-line bg-kumo-canvas text-[11px] font-mono text-kumo-strong uppercase focus:outline-none focus:ring-1 focus:ring-[#c0201f]"
                        />
                        <div className="flex items-center gap-1 ml-1">
                          {BG_SWATCHES.map((hex) => {
                            const selected = (activeLayer.bgColor || '').toLowerCase() === hex
                            return (
                              <button
                                key={hex}
                                type="button"
                                aria-label={`Background ${hex}`}
                                onClick={() => patchLayer(selectedLayer, { bgColor: hex })}
                                style={{ backgroundColor: hex }}
                                className={cn(
                                  'w-5 h-5 rounded-full border flex items-center justify-center cursor-pointer',
                                  hex === '#ffffff' ? 'border-zinc-300' : 'border-black/15',
                                  selected && 'ring-2 ring-[#c0201f] ring-offset-1'
                                )}
                              >
                                {selected && (
                                  <Check
                                    className={cn(
                                      'w-3 h-3',
                                      hex === '#ffffff' || hex === '#feb012' ? 'text-zinc-900' : 'text-white'
                                    )}
                                    strokeWidth={3}
                                  />
                                )}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Text Color */}
                    <div className="space-y-2">
                      <span className="block text-[12px] font-semibold text-kumo-strong">
                        Text Color
                      </span>
                      <div className="flex items-center gap-1.5">
                        <label className="relative w-7 h-7 rounded-md border border-kumo-line overflow-hidden cursor-pointer shrink-0">
                          <input
                            type="color"
                            aria-label="Text color"
                            value={normalizeHexColor(activeLayer.textColor, '#ffffff')}
                            onChange={(e) => patchLayer(selectedLayer, { textColor: e.target.value })}
                            className="absolute inset-[-6px] w-10 h-10 cursor-pointer border-0 p-0"
                          />
                        </label>
                        <input
                          type="text"
                          aria-label="Text hex color"
                          value={activeLayer.textColor || '#ffffff'}
                          onChange={(e) => {
                            if (/^#[0-9a-fA-F]{0,6}$/.test(e.target.value)) {
                              patchLayer(selectedLayer, { textColor: e.target.value })
                            }
                          }}
                          onBlur={(e) =>
                            patchLayer(selectedLayer, {
                              textColor: normalizeHexColor(e.target.value, '#ffffff'),
                            })
                          }
                          className="w-[78px] h-7 px-2 rounded-md border border-kumo-line bg-kumo-canvas text-[11px] font-mono text-kumo-strong uppercase focus:outline-none focus:ring-1 focus:ring-[#c0201f]"
                        />
                        <div className="flex items-center gap-1 ml-1">
                          {TEXT_SWATCHES.map((hex) => {
                            const selected = (activeLayer.textColor || '').toLowerCase() === hex
                            return (
                              <button
                                key={hex}
                                type="button"
                                aria-label={`Text ${hex}`}
                                onClick={() => patchLayer(selectedLayer, { textColor: hex })}
                                style={{ backgroundColor: hex }}
                                className={cn(
                                  'w-5 h-5 rounded-full border flex items-center justify-center cursor-pointer',
                                  hex === '#ffffff' || hex === '#fef08a' ? 'border-zinc-300' : 'border-black/15',
                                  selected && 'ring-2 ring-[#c0201f] ring-offset-1'
                                )}
                              >
                                {selected && (
                                  <Check
                                    className={cn(
                                      'w-3 h-3',
                                      hex === '#ffffff' || hex === '#fef08a' ? 'text-zinc-900' : 'text-white'
                                    )}
                                    strokeWidth={3}
                                  />
                                )}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                /* Option 2: SVG Import */
                <div className="space-y-3.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".svg,image/svg+xml"
                    className="hidden"
                    onChange={(e) => {
                      handleSvgFileUpload(e.target.files?.[0])
                      e.target.value = ''
                    }}
                  />

                  {currentSvgPreviewUri ? (
                    <div className="rounded-lg border border-kumo-line bg-kumo-canvas/50 p-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-12 h-12 rounded-lg border border-kumo-line bg-white dark:bg-zinc-900 p-1.5 flex items-center justify-center shrink-0">
                          <img
                            src={currentSvgPreviewUri}
                            alt="Uploaded SVG badge"
                            className="max-w-full max-h-full object-contain"
                          />
                        </div>
                        <div className="min-w-0">
                          <span className="block text-[12px] font-semibold text-kumo-strong">
                            Custom SVG Loaded
                          </span>
                          <span className="block text-[11px] text-kumo-subtle">
                            Drag on the card to position or resize below.
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          variant="secondary"
                          size="xs"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          Replace
                        </Button>
                        <button
                          type="button"
                          aria-label="Remove SVG"
                          onClick={() => patchLayer(selectedLayer, { svgMarkup: '' })}
                          className="p-1.5 rounded-md text-kumo-subtle hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer bg-transparent border-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => fileInputRef.current?.click()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          fileInputRef.current?.click()
                        }
                      }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault()
                        handleSvgFileUpload(e.dataTransfer.files?.[0])
                      }}
                      className="rounded-lg border-2 border-dashed border-kumo-line hover:border-[#c0201f]/60 bg-kumo-canvas/40 p-5 text-center cursor-pointer transition-colors"
                    >
                      <Upload className="w-5 h-5 mx-auto text-kumo-subtle mb-1.5" />
                      <span className="block text-[12.5px] font-semibold text-kumo-strong">
                        Click or drop an SVG badge file
                      </span>
                      <span className="block text-[11px] text-kumo-subtle mt-0.5">
                        Supports .svg files up to 32 KB (auto-sanitized)
                      </span>
                    </div>
                  )}

                  {svgError && (
                    <p className="text-[11.5px] text-red-600 dark:text-red-400 m-0">{svgError}</p>
                  )}

                  {/* Direct In-SVG Color Palette Customization */}
                  {activeLayer.svgMarkup && (() => {
                    const colorMap = activeLayer.svgColorMap || {}
                    const hasCustomColors = Object.keys(colorMap).length > 0
                    const paletteSlots =
                      detectedSvgColors.length > 0
                        ? detectedSvgColors.map((srcHex, idx) => ({
                            key: srcHex,
                            label: `Color ${idx + 1}`,
                            currentHex: colorMap[srcHex] || srcHex,
                            originalHex: srcHex,
                          }))
                        : [
                            {
                              key: '__default__',
                              label: 'SVG Color',
                              currentHex: colorMap['__default__'] || '#1c1917',
                              originalHex: '#1c1917',
                            },
                          ]

                    return (
                      <div className="space-y-2 rounded-lg border border-kumo-line bg-kumo-canvas/40 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] font-semibold text-kumo-strong">
                            SVG Colors
                          </span>
                          {hasCustomColors && (
                            <button
                              type="button"
                              onClick={() => patchLayer(selectedLayer, { svgColorMap: {} })}
                              className="text-[11px] font-medium text-kumo-subtle hover:text-kumo-strong bg-transparent border-0 p-0 cursor-pointer"
                            >
                              Reset to Original
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {paletteSlots.map((slot) => (
                            <div
                              key={slot.key}
                              className="flex items-center justify-between gap-2 rounded-md border border-kumo-line bg-kumo-base px-2.5 py-1.5"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <label className="relative w-6 h-6 rounded border border-kumo-line overflow-hidden cursor-pointer shrink-0">
                                  <input
                                    type="color"
                                    aria-label={`Customize ${slot.label}`}
                                    value={normalizeHexColor(slot.currentHex, slot.originalHex)}
                                    onChange={(e) =>
                                      patchLayer(selectedLayer, {
                                        svgColorMap: {
                                          ...(activeLayer.svgColorMap || {}),
                                          [slot.key]: e.target.value.toLowerCase(),
                                        },
                                      })
                                    }
                                    className="absolute inset-[-6px] w-9 h-9 cursor-pointer border-0 p-0"
                                  />
                                </label>
                                <span className="text-[11.5px] font-medium text-kumo-strong truncate">
                                  {slot.label}
                                </span>
                              </div>
                              <input
                                type="text"
                                aria-label={`${slot.label} hex`}
                                value={slot.currentHex}
                                onChange={(e) => {
                                  if (/^#[0-9a-fA-F]{0,6}$/.test(e.target.value)) {
                                    patchLayer(selectedLayer, {
                                      svgColorMap: {
                                        ...(activeLayer.svgColorMap || {}),
                                        [slot.key]: e.target.value,
                                      },
                                    })
                                  }
                                }}
                                onBlur={(e) => {
                                  const nextHex = normalizeHexColor(e.target.value, slot.originalHex)
                                  const nextMap = { ...(activeLayer.svgColorMap || {}) }
                                  if (slot.key !== '__default__' && nextHex === slot.originalHex) {
                                    delete nextMap[slot.key]
                                  } else {
                                    nextMap[slot.key] = nextHex
                                  }
                                  patchLayer(selectedLayer, { svgColorMap: nextMap })
                                }}
                                className="w-[74px] h-6 px-1.5 rounded border border-kumo-line bg-kumo-canvas text-[10.5px] font-mono text-kumo-strong uppercase focus:outline-none focus:ring-1 focus:ring-[#c0201f]"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )
                  })()}

                  {/* SVG Size Slider */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-semibold text-kumo-strong">Badge Size</span>
                      <span className="font-mono text-[11px] text-kumo-subtle">
                        {activeLayer.svgSizePct || 36}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={18}
                      max={68}
                      step={2}
                      value={activeLayer.svgSizePct || 36}
                      onChange={(e) =>
                        patchLayer(selectedLayer, { svgSizePct: Number(e.target.value) })
                      }
                      className="w-full accent-[#c0201f] cursor-pointer"
                    />
                  </div>

                  {/* Optional Paste SVG Code Toggle */}
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowSvgCodeBox((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11.5px] font-medium text-kumo-subtle hover:text-kumo-strong bg-transparent border-0 p-0 cursor-pointer"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      {showSvgCodeBox ? 'Hide SVG code' : 'Or paste raw <svg> code'}
                    </button>
                    {showSvgCodeBox && (
                      <textarea
                        rows={4}
                        value={activeLayer.svgMarkup || ''}
                        onChange={(e) => {
                          const raw = e.target.value
                          if (!raw.trim()) {
                            setSvgError(null)
                            patchLayer(selectedLayer, { svgMarkup: '' })
                            return
                          }
                          const cleaned = sanitizeSvgMarkup(raw)
                          if (!cleaned) {
                            setSvgError('Paste valid <svg>...</svg> markup (max 32 KB).')
                          } else {
                            setSvgError(null)
                            patchLayer(selectedLayer, { svgMarkup: cleaned })
                          }
                        }}
                        placeholder='<svg viewBox="0 0 64 24" ...>...</svg>'
                        className="mt-2 w-full rounded-lg border border-kumo-line bg-kumo-canvas p-2.5 text-[11px] font-mono text-kumo-strong focus:outline-none focus:ring-1 focus:ring-[#c0201f]"
                      />
                    )}
                  </div>
                </div>
              )}

              {/* Badge Name (for Sales Inventory Table Identification) */}
              <div className="pt-3.5 border-t border-kumo-line space-y-1">
                <Input
                  label="Badge Name (Table Label)"
                  value={activeLayer.name || ''}
                  onChange={(e) => patchLayer(selectedLayer, { name: e.target.value })}
                  placeholder={
                    selectedLayer === 'discount'
                      ? 'e.g. 15% Off Ribbon, Weekend Discount'
                      : 'e.g. Free Delivery, Promo Tag, Hot Deal'
                  }
                />
                <span className="block text-[11px] text-kumo-subtle">
                  Displayed in the Sales Inventory table Badges column to identify this badge (not overlaid on the image).
                </span>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-kumo-line bg-kumo-canvas/40 p-6 text-center space-y-1">
              <span className="block text-[12.5px] font-semibold text-kumo-strong">
                {selectedLayer === 'custom' ? 'Custom Badge is off' : 'Discount Badge is off'}
              </span>
              <span className="block text-[11.5px] text-kumo-subtle">
                Toggle it on above to style colors, shapes, or upload a custom SVG.
              </span>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  )
}
