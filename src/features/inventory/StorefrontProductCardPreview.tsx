import React, { useRef, useState } from 'react'
import { BadgeLayerConfig, BadgeShape, ProductBadgeConfig } from '@/lib/smokeyData'
import { cn, formatNaira } from '@/lib/utils'
import { Plus, Utensils } from 'lucide-react'

export type BadgeLayerKey = 'custom' | 'discount'

const VALID_SHAPES: BadgeShape[] = ['pill', 'rounded', 'sharp', 'slant', 'ribbon', 'burst']

export const DEFAULT_CUSTOM_LAYER: BadgeLayerConfig = {
  enabled: false,
  mode: 'shape',
  name: '',
  text: '',
  bgColor: '#c0201f',
  textColor: '#ffffff',
  shape: 'pill',
  svgMarkup: '',
  svgSizePct: 36,
  svgColorMap: {},
  x: 6,
  y: 6,
}

export const DEFAULT_DISCOUNT_LAYER: BadgeLayerConfig = {
  enabled: false,
  mode: 'shape',
  name: '',
  bgColor: '#feb012',
  textColor: '#1c1917',
  shape: 'ribbon',
  svgMarkup: '',
  svgSizePct: 34,
  svgColorMap: {},
  x: 94,
  y: 0,
}

function clampCoord(val: unknown, fallback: number): number {
  const num = Number(val)
  if (!Number.isFinite(num)) return fallback
  return Math.round(Math.min(100, Math.max(0, num)) * 10) / 10
}

function clampSizePct(val: unknown, fallback: number): number {
  const num = Number(val)
  if (!Number.isFinite(num)) return fallback
  return Math.round(Math.min(68, Math.max(18, num)))
}

export function normalizeHexColor(val: unknown, fallback: string): string {
  const raw = String(val || '').trim()
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toLowerCase()
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`.toLowerCase()
  }
  return fallback
}

export function sanitizeSvgMarkup(raw: unknown): string {
  const str = String(raw || '').trim()
  if (!str || str.length > 32768) return ''
  if (!/<svg[\s>]/i.test(str) || !/<\/svg>/i.test(str)) return ''

  let cleaned = str
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:xlink:)?href\s*=\s*["']\s*(?:javascript:|data:text\/html)[^"']*["']/gi, '')
    .trim()

  if (!/\sxmlns\s*=/i.test(cleaned)) {
    cleaned = cleaned.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"')
  }

  return cleaned
}

const NAMED_SVG_HEX: Record<string, string> = {
  white: '#ffffff',
  black: '#000000',
}

function parseColorTokenToHex(token: string): string {
  const t = String(token || '').trim().toLowerCase()
  if (NAMED_SVG_HEX[t]) return NAMED_SVG_HEX[t]
  return normalizeHexColor(t, '')
}

export function sanitizeSvgColorMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const targetHex = normalizeHexColor(v, '')
    if (!targetHex) continue
    if (k === '__default__') {
      out['__default__'] = targetHex
    } else {
      const srcHex = normalizeHexColor(k, '')
      if (srcHex && srcHex !== targetHex) {
        out[srcHex] = targetHex
      }
    }
  }
  return out
}

export function extractSvgColors(svgMarkup: string): string[] {
  const cleaned = sanitizeSvgMarkup(svgMarkup)
  if (!cleaned) return []
  const found: string[] = []
  const seen = new Set<string>()
  const regex = /(?:fill|stroke|stop-color)\s*(?:=\s*["']|:\s*)(#[0-9a-fA-F]{3,6}|white|black)\b/gi
  let m: RegExpExecArray | null
  while ((m = regex.exec(cleaned)) !== null) {
    const hex = parseColorTokenToHex(m[1])
    if (hex && !seen.has(hex)) {
      seen.add(hex)
      found.push(hex)
      if (found.length >= 8) break
    }
  }
  return found
}

export function applySvgColorMap(
  svgMarkup: string,
  colorMap?: Record<string, string> | null
): string {
  const cleaned = sanitizeSvgMarkup(svgMarkup)
  if (!cleaned) return ''

  const normalizedMap = sanitizeSvgColorMap(colorMap)
  if (Object.keys(normalizedMap).length === 0) return cleaned

  let result = cleaned.replace(
    /((?:fill|stroke|stop-color)\s*(?:=\s*["']|:\s*))(#[0-9a-fA-F]{3,6}|white|black)\b/gi,
    (full, prefix, token) => {
      const srcHex = parseColorTokenToHex(token)
      const mapped = srcHex ? normalizedMap[srcHex] : ''
      return mapped ? `${prefix}${mapped}` : full
    }
  )

  if (normalizedMap['__default__']) {
    const defHex = normalizedMap['__default__']
    result = result.replace(
      /<(path|rect|circle|ellipse|polygon|polyline)\b([^>]*?)(\/?)>/gi,
      (_m, tag, attrs, selfClose) => {
        const a = String(attrs || '')
        if (/\bfill\s*=/i.test(a) || /\bfill\s*:/i.test(a)) {
          return `<${tag}${a}${selfClose}>`
        }
        return `<${tag}${a} fill="${defHex}"${selfClose}>`
      }
    )
  }

  return result
}

export function svgMarkupToDataUri(
  svgMarkup: string,
  colorMap?: Record<string, string> | null
): string {
  const colored = applySvgColorMap(svgMarkup, colorMap)
  if (!colored) return ''
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(colored)}`
}

export function normalizeProductBadgeConfig(raw: any): Required<Pick<ProductBadgeConfig, 'custom' | 'discount'>> & { version: 2 } {
  const cfg = raw && typeof raw === 'object' ? raw : {}

  // Seamless support for v2 structure
  if (cfg.version === 2 || cfg.custom || (cfg.discount && typeof cfg.discount.enabled === 'boolean')) {
    const rawCustom = cfg.custom && typeof cfg.custom === 'object' ? cfg.custom : {}
    const rawDiscount = cfg.discount && typeof cfg.discount === 'object' ? cfg.discount : {}
    const customSvg = sanitizeSvgMarkup(rawCustom.svgMarkup)
    const discountSvg = sanitizeSvgMarkup(rawDiscount.svgMarkup)

    return {
      version: 2,
      custom: {
        enabled: Boolean(rawCustom.enabled),
        mode: rawCustom.mode === 'svg' ? 'svg' : 'shape',
        name: typeof rawCustom.name === 'string' ? rawCustom.name : '',
        text: typeof rawCustom.text === 'string' ? rawCustom.text : '',
        bgColor: normalizeHexColor(rawCustom.bgColor, DEFAULT_CUSTOM_LAYER.bgColor!),
        textColor: normalizeHexColor(rawCustom.textColor, DEFAULT_CUSTOM_LAYER.textColor!),
        shape: VALID_SHAPES.includes(rawCustom.shape) ? rawCustom.shape : 'pill',
        svgMarkup: customSvg,
        svgSizePct: clampSizePct(rawCustom.svgSizePct, 36),
        svgColorMap: sanitizeSvgColorMap(rawCustom.svgColorMap),
        x: clampCoord(rawCustom.x, DEFAULT_CUSTOM_LAYER.x),
        y: clampCoord(rawCustom.y, DEFAULT_CUSTOM_LAYER.y),
      },
      discount: {
        enabled: Boolean(rawDiscount.enabled),
        mode: rawDiscount.mode === 'svg' ? 'svg' : 'shape',
        name: typeof rawDiscount.name === 'string' ? rawDiscount.name : '',
        bgColor: normalizeHexColor(rawDiscount.bgColor, DEFAULT_DISCOUNT_LAYER.bgColor!),
        textColor: normalizeHexColor(rawDiscount.textColor, DEFAULT_DISCOUNT_LAYER.textColor!),
        shape: VALID_SHAPES.includes(rawDiscount.shape) ? rawDiscount.shape : 'ribbon',
        svgMarkup: discountSvg,
        svgSizePct: clampSizePct(rawDiscount.svgSizePct, 34),
        svgColorMap: sanitizeSvgColorMap(rawDiscount.svgColorMap),
        x: clampCoord(rawDiscount.x, DEFAULT_DISCOUNT_LAYER.x),
        y: clampCoord(rawDiscount.y, DEFAULT_DISCOUNT_LAYER.y),
      },
    }
  }

  return {
    version: 2,
    custom: { ...DEFAULT_CUSTOM_LAYER },
    discount: { ...DEFAULT_DISCOUNT_LAYER },
  }
}

export function sanitizeProductBadgeConfigForSave(raw: ProductBadgeConfig | null | undefined): ProductBadgeConfig {
  const norm = normalizeProductBadgeConfig(raw)
  if (!norm.custom.enabled && !norm.discount.enabled) {
    return {}
  }
  return {
    version: 2,
    custom: {
      enabled: norm.custom.enabled,
      mode: norm.custom.mode,
      ...(norm.custom.name?.trim() ? { name: norm.custom.name.trim() } : {}),
      text: (norm.custom.text || '').trim(),
      bgColor: norm.custom.bgColor,
      textColor: norm.custom.textColor,
      shape: norm.custom.shape,
      ...(norm.custom.mode === 'svg' && norm.custom.svgMarkup
        ? {
            svgMarkup: norm.custom.svgMarkup,
            svgSizePct: norm.custom.svgSizePct,
            ...(Object.keys(sanitizeSvgColorMap(norm.custom.svgColorMap)).length > 0
              ? { svgColorMap: sanitizeSvgColorMap(norm.custom.svgColorMap) }
              : {}),
          }
        : {}),
      x: norm.custom.x,
      y: norm.custom.y,
    },
    discount: {
      enabled: norm.discount.enabled,
      mode: norm.discount.mode,
      ...(norm.discount.name?.trim() ? { name: norm.discount.name.trim() } : {}),
      bgColor: norm.discount.bgColor,
      textColor: norm.discount.textColor,
      shape: norm.discount.shape,
      ...(norm.discount.mode === 'svg' && norm.discount.svgMarkup
        ? {
            svgMarkup: norm.discount.svgMarkup,
            svgSizePct: norm.discount.svgSizePct,
            ...(Object.keys(sanitizeSvgColorMap(norm.discount.svgColorMap)).length > 0
              ? { svgColorMap: sanitizeSvgColorMap(norm.discount.svgColorMap) }
              : {}),
          }
        : {}),
      x: norm.discount.x,
      y: norm.discount.y,
    },
  }
}

function buildStarburstPoints(points = 12, outerR = 30.5, innerR = 24.5, cx = 32, cy = 32): string {
  const coords: string[] = []
  const totalVertices = points * 2
  for (let i = 0; i < totalVertices; i++) {
    const angle = (i * Math.PI) / points - Math.PI / 2
    const r = i % 2 === 0 ? outerR : innerR
    coords.push(`${(cx + r * Math.cos(angle)).toFixed(2)},${(cy + r * Math.sin(angle)).toFixed(2)}`)
  }
  return coords.join(' ')
}

export const STARBURST_POLYGON = buildStarburstPoints()

export function computeDiscountPct(sellingPrice: number, comparePrice: string | number | null | undefined): number {
  const selling = Number(sellingPrice || 0)
  const compare = Number(comparePrice || 0)
  if (compare > selling && selling > 0) {
    return Math.round(((compare - selling) / compare) * 100)
  }
  return 0
}

const BadgeLayerVisual: React.FC<{
  layerKey: BadgeLayerKey
  layer: BadgeLayerConfig
  discountPct: number
  scale: 'compact' | 'canvas'
}> = ({ layerKey, layer, discountPct, scale }) => {
  const isCanvas = scale === 'canvas'

  if (layer.mode === 'svg') {
    const dataUri = svgMarkupToDataUri(layer.svgMarkup || '', layer.svgColorMap)
    if (!dataUri) return null

    return (
      <img
        src={dataUri}
        alt={layerKey === 'discount' ? `${discountPct}% OFF` : 'Custom badge'}
        draggable={false}
        className="w-full h-auto block pointer-events-none select-none drop-shadow-[0_2px_6px_rgba(0,0,0,0.2)]"
      />
    )
  }

  const bgColor = normalizeHexColor(
    layer.bgColor,
    layerKey === 'discount' ? DEFAULT_DISCOUNT_LAYER.bgColor! : DEFAULT_CUSTOM_LAYER.bgColor!
  )
  const textColor = normalizeHexColor(
    layer.textColor,
    layerKey === 'discount' ? DEFAULT_DISCOUNT_LAYER.textColor! : DEFAULT_CUSTOM_LAYER.textColor!
  )
  const shape = layer.shape && VALID_SHAPES.includes(layer.shape) ? layer.shape : 'pill'
  const label = layerKey === 'discount' ? `${discountPct}% OFF` : (layer.text || '').trim()

  if (!label) return null

  if (shape === 'ribbon') {
    const dims = isCanvas ? 'w-[58px] h-[58px] pt-[7px]' : 'w-[40px] h-[40px] pt-[5px]'
    return (
      <div className={cn('relative inline-flex flex-col items-center justify-start select-none', dims)}>
        <svg
          viewBox="0 0 58 58"
          aria-hidden="true"
          className="absolute inset-0 w-full h-full drop-shadow-[0_2px_6px_rgba(0,0,0,0.2)]"
        >
          <path
            d="M27.0626 57.5159L7.12854 44.7994C6.23993 44.2325 5.70205 43.2514 5.70205 42.1974V5.70204C5.70205 2.55289 3.14915 0 0 0H57.9014C54.6065 0 51.9355 2.67099 51.9355 5.96584V42.1892C51.9355 43.2477 51.3931 44.2323 50.4985 44.798L30.3718 57.5226C29.3607 58.1619 28.0712 58.1592 27.0626 57.5159Z"
            fill={bgColor}
          />
        </svg>
        <span
          className="relative z-[2] flex flex-col items-center text-center font-extrabold leading-[0.94] tracking-tight px-1"
          style={{ color: textColor }}
        >
          {layerKey === 'discount' ? (
            <>
              <strong className={isCanvas ? 'text-[15px]' : 'text-[11px]'}>{discountPct}%</strong>
              <span className={isCanvas ? 'text-[11px]' : 'text-[8px]'}>OFF</span>
            </>
          ) : (
            <span className={cn('line-clamp-2 break-words mt-0.5', isCanvas ? 'text-[10px]' : 'text-[7.5px]')}>
              {label}
            </span>
          )}
        </span>
      </div>
    )
  }

  if (shape === 'burst') {
    const dims = isCanvas ? 'w-[62px] h-[62px]' : 'w-[42px] h-[42px]'
    return (
      <div className={cn('relative inline-flex items-center justify-center select-none', dims)}>
        <svg
          viewBox="0 0 64 64"
          aria-hidden="true"
          className="absolute inset-0 w-full h-full drop-shadow-[0_2px_6px_rgba(0,0,0,0.22)]"
        >
          <polygon points={STARBURST_POLYGON} fill={bgColor} />
        </svg>
        <span
          className="relative z-[2] flex flex-col items-center justify-center text-center font-extrabold leading-[0.94] tracking-tight px-1.5"
          style={{ color: textColor }}
        >
          {layerKey === 'discount' ? (
            <>
              <strong className={isCanvas ? 'text-[14px]' : 'text-[10px]'}>{discountPct}%</strong>
              <span className={isCanvas ? 'text-[10px]' : 'text-[7.5px]'}>OFF</span>
            </>
          ) : (
            <span className={cn('line-clamp-2 break-words', isCanvas ? 'text-[9.5px]' : 'text-[7px]')}>
              {label}
            </span>
          )}
        </span>
      </div>
    )
  }

  const radiusClass =
    shape === 'pill'
      ? 'rounded-full'
      : shape === 'rounded'
        ? isCanvas
          ? 'rounded-[8px]'
          : 'rounded-[5px]'
        : shape === 'sharp'
          ? 'rounded-[2px]'
          : 'rounded-[4px]'

  const textSizeClass = isCanvas
    ? 'px-[11px] py-[5px] text-[13px] max-w-[175px]'
    : 'px-[7px] py-[3px] text-[9.5px] max-w-[116px]'

  return (
    <span className="relative inline-flex items-center justify-center select-none">
      <span
        aria-hidden="true"
        className={cn('absolute inset-0 shadow-[0_2px_6px_rgba(0,0,0,0.22)]', radiusClass)}
        style={{
          backgroundColor: bgColor,
          transform: shape === 'slant' ? 'skewX(-11deg)' : undefined,
        }}
      />
      <span
        className={cn(
          'relative z-[1] inline-flex items-center font-bold leading-none tracking-[-0.01em] whitespace-nowrap truncate',
          textSizeClass
        )}
        style={{ color: textColor }}
      >
        {label}
      </span>
    </span>
  )
}

export interface StorefrontProductCardPreviewProps {
  productName: string
  productImage: string
  sellingPrice: number
  comparePrice?: string | number | null
  unit?: string
  badgeConfig: ProductBadgeConfig | null | undefined
  interactive?: boolean
  size?: 'compact' | 'canvas'
  selectedLayer?: BadgeLayerKey | null
  onSelectLayer?: (key: BadgeLayerKey) => void
  onMoveLayer?: (key: BadgeLayerKey, x: number, y: number) => void
  onCardClick?: () => void
}

export const StorefrontProductCardPreview: React.FC<StorefrontProductCardPreviewProps> = ({
  productName,
  productImage,
  sellingPrice,
  comparePrice,
  unit = 'portion',
  badgeConfig,
  interactive = false,
  size = 'compact',
  selectedLayer = null,
  onSelectLayer,
  onMoveLayer,
  onCardClick,
}) => {
  const normalized = normalizeProductBadgeConfig(badgeConfig)
  const discountPct = computeDiscountPct(sellingPrice, comparePrice)
  const isCanvas = size === 'canvas'

  const stageRef = useRef<HTMLDivElement | null>(null)
  const nodeRefs = useRef<Record<BadgeLayerKey, HTMLDivElement | null>>({
    custom: null,
    discount: null,
  })
  const dragRef = useRef<{
    key: BadgeLayerKey
    grabOffsetX: number
    grabOffsetY: number
  } | null>(null)
  const [draggingKey, setDraggingKey] = useState<BadgeLayerKey | null>(null)

  const activeLayers: Array<{ key: BadgeLayerKey; layer: BadgeLayerConfig }> = []

  if (normalized.custom.enabled) {
    const hasContent =
      normalized.custom.mode === 'svg'
        ? Boolean(sanitizeSvgMarkup(normalized.custom.svgMarkup))
        : Boolean((normalized.custom.text || '').trim())
    if (hasContent) {
      activeLayers.push({ key: 'custom', layer: normalized.custom })
    }
  }

  if (normalized.discount.enabled && (discountPct > 0 || normalized.discount.mode === 'svg')) {
    const hasContent =
      normalized.discount.mode === 'svg'
        ? Boolean(sanitizeSvgMarkup(normalized.discount.svgMarkup))
        : discountPct > 0
    if (hasContent) {
      activeLayers.push({ key: 'discount', layer: normalized.discount })
    }
  }

  const handlePointerDown = (key: BadgeLayerKey, e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive) return
    e.preventDefault()
    e.stopPropagation()
    onSelectLayer?.(key)
    const el = nodeRefs.current[key]
    if (!el) return
    const rect = el.getBoundingClientRect()
    dragRef.current = {
      key,
      grabOffsetX: e.clientX - rect.left,
      grabOffsetY: e.clientY - rect.top,
    }
    setDraggingKey(key)
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (key: BadgeLayerKey, e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive) return
    const ctx = dragRef.current
    if (!ctx || ctx.key !== key) return
    const stageEl = stageRef.current
    const badgeEl = nodeRefs.current[key]
    if (!stageEl || !badgeEl) return

    const stageRect = stageEl.getBoundingClientRect()
    const badgeRect = badgeEl.getBoundingClientRect()
    const maxLeft = Math.max(1, stageRect.width - badgeRect.width)
    const maxTop = Math.max(1, stageRect.height - badgeRect.height)

    const nextLeftPx = Math.min(maxLeft, Math.max(0, e.clientX - stageRect.left - ctx.grabOffsetX))
    const nextTopPx = Math.min(maxTop, Math.max(0, e.clientY - stageRect.top - ctx.grabOffsetY))

    const nextX = Math.round((nextLeftPx / maxLeft) * 1000) / 10
    const nextY = Math.round((nextTopPx / maxTop) * 1000) / 10
    onMoveLayer?.(key, nextX, nextY)
  }

  const handlePointerUp = (key: BadgeLayerKey, e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.key === key) {
      dragRef.current = null
      setDraggingKey(null)
      try {
        e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {
        // Ignore if pointer capture already released
      }
    }
  }

  return (
    <div
      onClick={!interactive ? onCardClick : undefined}
      role={!interactive && onCardClick ? 'button' : undefined}
      tabIndex={!interactive && onCardClick ? 0 : undefined}
      onKeyDown={
        !interactive && onCardClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onCardClick()
              }
            }
          : undefined
      }
      className={cn(
        'bg-white dark:bg-zinc-900 border border-kumo-line select-none shrink-0',
        isCanvas
          ? 'w-[244px] rounded-[16px] p-2.5 shadow-sm'
          : 'w-[148px] rounded-[12px] p-2 shadow-2xs transition-shadow',
        !interactive && onCardClick && 'cursor-pointer hover:ring-2 hover:ring-[#c0201f]/40'
      )}
    >
      <div
        ref={stageRef}
        className={cn(
          'relative w-full aspect-[124/126] overflow-hidden bg-[#f5f5f4]',
          isCanvas ? 'rounded-[12px] touch-none' : 'rounded-[9px]'
        )}
      >
        {productImage ? (
          <img
            src={productImage}
            alt={productName || 'Product preview'}
            draggable={false}
            className="w-full h-full object-cover block pointer-events-none select-none"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-zinc-400 pointer-events-none">
            <Utensils className={isCanvas ? 'w-7 h-7' : 'w-5 h-5'} />
            <span className={isCanvas ? 'text-[11px] font-medium' : 'text-[9px] font-medium'}>
              No photo
            </span>
          </div>
        )}

        {/* Center alignment guides while dragging */}
        {interactive && draggingKey && (
          <div aria-hidden="true" className="absolute inset-0 pointer-events-none z-[2]">
            <div className="absolute inset-y-0 left-1/2 w-px bg-white/70 border-l border-dashed border-black/30" />
            <div className="absolute inset-x-0 top-1/2 h-px bg-white/70 border-t border-dashed border-black/30" />
            <div className="absolute inset-[6%] rounded-[8px] border border-dashed border-white/60" />
          </div>
        )}

        {/* Active Badges */}
        {activeLayers.map(({ key, layer }) => {
          const isSelected = interactive && selectedLayer === key
          const isDragging = draggingKey === key
          const isSvg = layer.mode === 'svg'

          return (
            <div
              key={key}
              ref={(el) => {
                nodeRefs.current[key] = el
              }}
              role={interactive ? 'button' : undefined}
              tabIndex={interactive ? 0 : undefined}
              aria-label={interactive ? `Drag ${key} badge` : undefined}
              onPointerDown={(e) => handlePointerDown(key, e)}
              onPointerMove={(e) => handlePointerMove(key, e)}
              onPointerUp={(e) => handlePointerUp(key, e)}
              onPointerCancel={(e) => handlePointerUp(key, e)}
              style={{
                left: `${layer.x}%`,
                top: `${layer.y}%`,
                transform: `translate(${-layer.x}%, ${-layer.y}%)`,
                width: isSvg ? `${layer.svgSizePct || 36}%` : undefined,
              }}
              className={cn(
                'absolute z-[5]',
                interactive
                  ? cn(
                      'touch-none transition-shadow',
                      isDragging ? 'cursor-grabbing z-[8] scale-[1.03]' : 'cursor-grab',
                      isSelected && 'ring-2 ring-white ring-offset-1 ring-offset-[#c0201f] rounded-md'
                    )
                  : 'pointer-events-none'
              )}
            >
              <BadgeLayerVisual
                layerKey={key}
                layer={layer}
                discountPct={discountPct}
                scale={size}
              />
            </div>
          )
        })}

        {/* Storefront Quick-Add + Button */}
        <div
          aria-hidden="true"
          className={cn(
            'absolute z-[3] rounded-full bg-white text-[#1c1917] shadow-[0_4px_12px_rgba(28,25,23,0.14)] inline-flex items-center justify-center pointer-events-none',
            isCanvas
              ? 'right-[12px] bottom-[12px] w-[42px] h-[42px]'
              : 'right-[7px] bottom-[7px] w-[28px] h-[28px]'
          )}
        >
          <Plus className={isCanvas ? 'w-5 h-5' : 'w-3.5 h-3.5'} strokeWidth={2.2} />
        </div>
      </div>

      {/* Storefront Card Title & Price */}
      <div className={cn(isCanvas ? 'pt-2.5 px-0.5 space-y-0.5' : 'pt-2 px-0.5 space-y-0.5')}>
        <div
          className={cn(
            'font-medium text-zinc-700 dark:text-zinc-300 leading-snug line-clamp-2',
            isCanvas ? 'text-[13px]' : 'text-[11.5px]'
          )}
        >
          {productName.trim() || 'Untitled Dish'}
        </div>
        <div
          className={cn(
            'font-semibold text-zinc-900 dark:text-zinc-100',
            isCanvas ? 'text-[14px]' : 'text-[12px]'
          )}
        >
          {formatNaira(Number(sellingPrice || 0))}{' '}
          <span className={cn('font-normal text-zinc-500', isCanvas ? 'text-[12px]' : 'text-[10.5px]')}>
            / {unit || 'portion'}
          </span>
        </div>
      </div>
    </div>
  )
}
