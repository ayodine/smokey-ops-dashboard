import React, { useState } from 'react'
import { Image as ImageIcon, Monitor, Smartphone, X } from 'lucide-react'
import type { AdPlacement } from './PopupBannersPage'

export interface AdPlacementPreviewProps {
  placement: AdPlacement
  imageUrl?: string
  mobileImageUrl?: string | null
  ctaLabel?: string
  title?: string
  inlineAfterRow?: number
  device: 'mobile_pwa' | 'desktop'
  onDeviceChange?: (device: 'mobile_pwa' | 'desktop') => void
  compact?: boolean
}

const PLACEMENT_LABEL: Record<AdPlacement, string> = {
  popup_overlay: 'Pop-up Overlay',
  heading_banner: 'Heading Banner',
  inline_product: 'Inline Product Banner',
}

function FlyerVisual({
  src,
  alt,
  className = '',
  compact = false,
  placeholderHint,
  onDimensions,
}: {
  src?: string
  alt?: string
  className?: string
  compact?: boolean
  placeholderHint?: string
  onDimensions?: (w: number, h: number) => void
}) {
  if (src) {
    return (
      <img
        src={src}
        alt={alt || 'Ad flyer preview'}
        onLoad={(e) => {
          const w = e.currentTarget.naturalWidth
          const h = e.currentTarget.naturalHeight
          if (w > 0 && h > 0) onDimensions?.(w, h)
        }}
        className={`w-full h-full block ${className}`}
      />
    )
  }

  return (
    <div
      className={`w-full h-full flex flex-col items-center justify-center text-center bg-gradient-to-br from-[#9f1312] via-[#c31c1a] to-[#e03532] text-white px-3 ${
        compact ? 'py-3' : 'py-5'
      } ${className}`}
    >
      <ImageIcon className="w-5 h-5 opacity-85 mb-1 shrink-0" />
      <span className="text-[10.5px] font-semibold tracking-tight leading-tight">
        {placeholderHint || 'Your uploaded flyer appears here'}
      </span>
      <span className="text-[9.5px] text-white/80 mt-0.5 leading-tight">
        Upload artwork in Tab 1 to preview it live
      </span>
    </div>
  )
}

function MiniProductTiles({ count, cols }: { count: number; cols: 3 | 4 }) {
  return (
    <div className={`grid gap-1.5 ${cols === 3 ? 'grid-cols-3' : 'grid-cols-4'}`}>
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="space-y-1">
          <div className="h-9 rounded-[6px] bg-zinc-200/80 dark:bg-zinc-800" />
          <div className="h-1.5 w-4/5 rounded bg-zinc-200 dark:bg-zinc-700" />
          <div className="h-1.5 w-1/2 rounded bg-zinc-100 dark:bg-zinc-800" />
        </div>
      ))}
    </div>
  )
}

export const AdPlacementPreview: React.FC<AdPlacementPreviewProps> = ({
  placement,
  imageUrl,
  mobileImageUrl,
  ctaLabel,
  title,
  inlineAfterRow = 2,
  device,
  onDeviceChange,
  compact = false,
}) => {
  const [imgDimsBySrc, setImgDimsBySrc] = useState<Record<string, { w: number; h: number }>>({})

  const resolvedSrc =
    device === 'mobile_pwa' && mobileImageUrl ? mobileImageUrl : imageUrl
  const isMobile = device === 'mobile_pwa'
  const gridCols: 3 | 4 = isMobile ? 3 : 4
  const previewRowsAbove = Math.min(2, Math.max(1, Number(inlineAfterRow) || 2))
  const cleanCta = String(ctaLabel || '').trim()

  const loadedDims = resolvedSrc ? imgDimsBySrc[resolvedSrc] ?? null : null
  const popupMaxW = isMobile ? 196 : 280
  const popupMaxH = isMobile ? (compact ? 175 : 215) : compact ? 175 : 220
  const popupRatio = loadedDims && loadedDims.h > 0 ? loadedDims.w / loadedDims.h : 0.8
  const popupPreviewWidth = Math.max(96, Math.round(Math.min(popupMaxW, popupMaxH * popupRatio)))

  const framingBadgeLabel =
    placement === 'popup_overlay'
      ? loadedDims
        ? `Dynamic · ${loadedDims.w}×${loadedDims.h}`
        : 'Dynamic frame'
      : placement === 'heading_banner'
        ? isMobile
          ? 'Landscape · 16:9'
          : 'Landscape · 21:9'
        : isMobile
          ? 'Landscape · 2:1'
          : 'Landscape · 3:1'

  const handleDimensions = (w: number, h: number) => {
    if (!resolvedSrc) return
    setImgDimsBySrc((prev) =>
      prev[resolvedSrc]?.w === w && prev[resolvedSrc]?.h === h
        ? prev
        : { ...prev, [resolvedSrc]: { w, h } }
    )
  }

  return (
    <div className="rounded-xl border border-kumo-line bg-zinc-100/80 dark:bg-zinc-950/60 p-3.5 space-y-3">
      {/* Preview Toolbar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-bold uppercase tracking-wider text-kumo-strong">
            Live Preview
          </span>
          <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-kumo-base text-kumo-default border border-kumo-line">
            {PLACEMENT_LABEL[placement]}
            {placement === 'inline_product' ? ` · After Row ${Math.max(1, Number(inlineAfterRow) || 2)}` : ''}
          </span>
          <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-kumo-base text-kumo-subtle border border-kumo-line">
            {framingBadgeLabel}
          </span>
        </div>

        {onDeviceChange && (
          <div className="inline-flex items-center rounded-lg border border-kumo-line bg-kumo-base p-0.5">
            <button
              type="button"
              onClick={() => onDeviceChange('mobile_pwa')}
              className={`h-6 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                isMobile ? 'bg-[#c0201f] text-white' : 'text-kumo-subtle hover:text-kumo-strong'
              }`}
            >
              <Smartphone className="w-3 h-3" />
              <span>Mobile PWA</span>
            </button>
            <button
              type="button"
              onClick={() => onDeviceChange('desktop')}
              className={`h-6 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                !isMobile ? 'bg-[#c0201f] text-white' : 'text-kumo-subtle hover:text-kumo-strong'
              }`}
            >
              <Monitor className="w-3 h-3" />
              <span>Desktop</span>
            </button>
          </div>
        )}
      </div>

      {/* Storefront Device Frame */}
      <div
        className={`mx-auto bg-white dark:bg-zinc-900 overflow-hidden transition-all ${
          isMobile
            ? 'w-[248px] rounded-[22px] border-[3px] border-zinc-800 shadow-lg'
            : 'w-full max-w-[460px] rounded-xl border border-zinc-300 dark:border-zinc-700 shadow-md'
        }`}
      >
        {/* Top Browser / App Chrome */}
        {isMobile ? (
          <div className="px-3 pt-2.5 pb-2 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2 bg-white dark:bg-zinc-900">
            <div className="flex items-center gap-1.5">
              <span className="w-4 h-4 rounded-full bg-[#ffefe9] inline-flex items-center justify-center">
                <span className="w-1.5 h-1.5 rounded-full bg-[#c31c1a]" />
              </span>
              <div className="h-2.5 w-16 rounded-full bg-zinc-200 dark:bg-zinc-700" />
            </div>
            <div className="flex items-center gap-1">
              <span className="w-4 h-4 rounded-full bg-zinc-100 dark:bg-zinc-800" />
              <span className="w-4 h-4 rounded-full bg-zinc-100 dark:bg-zinc-800" />
            </div>
          </div>
        ) : (
          <div className="px-3.5 py-2 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between bg-white dark:bg-zinc-900">
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-[#c31c1a]" />
              <div className="h-2.5 w-16 rounded-full bg-zinc-800 dark:bg-zinc-200" />
            </div>
            <div className="flex items-center gap-2">
              <div className="h-2 w-10 rounded-full bg-zinc-200 dark:bg-zinc-700" />
              <div className="h-2 w-10 rounded-full bg-zinc-200 dark:bg-zinc-700" />
              <div className="h-4 w-12 rounded-full bg-[#c31c1a]" />
            </div>
          </div>
        )}

        {/* Frame Body */}
        <div className="relative bg-white dark:bg-zinc-900">
          {/* 1. POP-UP OVERLAY PLACEMENT */}
          {placement === 'popup_overlay' && (
            <div className={`relative p-3 ${compact ? 'min-h-[280px]' : 'min-h-[320px]'}`}>
              {/* Blurred background storefront skeleton */}
              <div className="space-y-2.5 opacity-35 blur-[1px] pointer-events-none select-none">
                <div className="h-6 rounded-full bg-zinc-200 dark:bg-zinc-800" />
                <div className="h-14 rounded-lg bg-zinc-200 dark:bg-zinc-800" />
                <MiniProductTiles count={gridCols * 2} cols={gridCols} />
              </div>

              {/* Dimmed Backdrop + Centered Dynamic Flyer Card & Below-Image CTA */}
              <div className="absolute inset-0 bg-black/60 backdrop-blur-[1.5px] flex items-center justify-center p-3">
                <div style={{ width: `${popupPreviewWidth}px` }} className="flex flex-col">
                  <div
                    style={{
                      aspectRatio: loadedDims ? `${loadedDims.w} / ${loadedDims.h}` : '4 / 5',
                    }}
                    className="relative w-full rounded-[14px] overflow-hidden shadow-2xl"
                  >
                    <span
                      aria-hidden="true"
                      className="absolute top-2 right-2 z-20 w-6 h-6 rounded-full bg-black/70 text-white border border-white/25 inline-flex items-center justify-center"
                    >
                      <X className="w-3.5 h-3.5" />
                    </span>

                    <FlyerVisual
                      src={resolvedSrc}
                      alt={title}
                      compact={compact}
                      placeholderHint="Dynamic frame — matches uploaded image"
                      onDimensions={handleDimensions}
                      className="object-contain"
                    />
                  </div>

                  {cleanCta && (
                    <div className="mt-2 w-full h-7 rounded-[8px] bg-[#c31c1a] text-white text-[10.5px] font-semibold flex items-center justify-center shadow">
                      {cleanCta}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 2. HEADING BANNER PLACEMENT */}
          {placement === 'heading_banner' && (
            <div className="p-3 space-y-2.5">
              {isMobile && <div className="h-5 rounded-full bg-zinc-100 dark:bg-zinc-800" />}

              <div className="flex flex-col gap-1.5">
                <div
                  className={`w-full rounded-[10px] overflow-hidden border border-zinc-200/80 dark:border-zinc-700/80 shadow-xs ${
                    isMobile ? 'aspect-[16/9]' : 'aspect-[21/9]'
                  }`}
                >
                  <FlyerVisual
                    src={resolvedSrc}
                    alt={title}
                    compact
                    onDimensions={handleDimensions}
                    className="object-cover"
                  />
                </div>
                {cleanCta && (
                  <div
                    className={`h-6 rounded-[7px] bg-[#c31c1a] text-white text-[9.5px] font-semibold flex items-center justify-center shadow-xs ${
                      isMobile ? 'w-full' : 'self-end px-3'
                    }`}
                  >
                    {cleanCta}
                  </div>
                )}
              </div>

              <div className="space-y-1.5 pt-0.5">
                <div className="h-2.5 w-24 rounded bg-zinc-200 dark:bg-zinc-700" />
                <MiniProductTiles count={gridCols} cols={gridCols} />
              </div>
            </div>
          )}

          {/* 3. INLINE PRODUCT GRID PLACEMENT */}
          {placement === 'inline_product' && (
            <div className="p-3 space-y-2">
              {inlineAfterRow > 2 && (
                <div className="text-[9.5px] font-medium text-zinc-400 text-center">
                  ↑ Rows 1–{inlineAfterRow} of products above
                </div>
              )}

              <MiniProductTiles count={gridCols * previewRowsAbove} cols={gridCols} />

              <div className="flex flex-col gap-1.5 my-1">
                <div
                  className={`w-full rounded-[10px] overflow-hidden border border-zinc-200/80 dark:border-zinc-700/80 shadow-xs ${
                    isMobile ? 'aspect-[2/1]' : 'aspect-[3/1]'
                  }`}
                >
                  <FlyerVisual
                    src={resolvedSrc}
                    alt={title}
                    compact
                    onDimensions={handleDimensions}
                    className="object-cover"
                  />
                </div>
                {cleanCta && (
                  <div
                    className={`h-6 rounded-[7px] bg-[#c31c1a] text-white text-[9.5px] font-semibold flex items-center justify-center shadow-xs ${
                      isMobile ? 'w-full' : 'self-end px-3'
                    }`}
                  >
                    {cleanCta}
                  </div>
                )}
              </div>

              <MiniProductTiles count={gridCols} cols={gridCols} />
            </div>
          )}

          {/* Mobile Bottom Nav Capsule Chrome */}
          {isMobile && (
            <div className="px-4 pb-2 pt-1 flex justify-center">
              <div className="w-full h-7 rounded-full bg-[#f5f5f4] border border-[#e7e5e4] p-0.5 flex items-center gap-1">
                <span className="flex-1 h-full rounded-full bg-[#c31c1a]" />
                <span className="flex-1 h-full rounded-full" />
                <span className="flex-1 h-full rounded-full" />
                <span className="flex-1 h-full rounded-full" />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default AdPlacementPreview
