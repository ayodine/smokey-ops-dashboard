import React, { useState, useRef, useCallback } from 'react'
import { cn } from '@/lib/utils'

export interface CardSize {
  width?: number
  height?: number
}

/**
 * Manages pointer-drag resize state and localStorage persistence for ResizableKpiCard grids,
 * matching the Home Overview Analytics drag-resize interaction.
 */
export function useResizableCards(storageKey: string) {
  const [cardSizes, setCardSizes] = useState<Record<string, CardSize>>(() => {
    try {
      const raw = typeof window !== 'undefined' ? localStorage.getItem(storageKey) : null
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed === 'object') return parsed
      }
    } catch {
      // ignore localStorage read errors
    }
    return {}
  })

  const [resizingId, setResizingId] = useState<string | null>(null)
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({})

  const persistSizes = useCallback(
    (next: Record<string, CardSize>) => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(next))
      } catch {
        // ignore localStorage write errors
      }
    },
    [storageKey]
  )

  const handleResizeStart = useCallback(
    (id: string, e: React.PointerEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const cardEl = cardRefs.current[id]
      if (!cardEl) return

      const handleEl = e.currentTarget as HTMLElement
      try {
        handleEl.setPointerCapture(e.pointerId)
      } catch {
        // fallback when pointer capture unavailable
      }

      const rect = cardEl.getBoundingClientRect()
      const startX = e.clientX
      const startY = e.clientY
      const startW = rect.width
      const startH = rect.height

      setResizingId(id)
      document.body.style.cursor = 'se-resize'
      document.body.style.userSelect = 'none'

      const onPointerMove = (moveEv: PointerEvent) => {
        moveEv.preventDefault()
        const deltaX = moveEv.clientX - startX
        const deltaY = moveEv.clientY - startY
        const newWidth = Math.max(220, Math.min(1200, Math.round(startW + deltaX)))
        const newHeight = Math.max(165, Math.min(560, Math.round(startH + deltaY)))

        cardEl.style.width = `${newWidth}px`
        cardEl.style.flex = `0 0 ${newWidth}px`
        cardEl.style.height = `${newHeight}px`
      }

      const onPointerUp = (upEv: PointerEvent) => {
        try {
          handleEl.releasePointerCapture(upEv.pointerId)
        } catch {
          // fallback
        }
        setResizingId(null)
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', onPointerUp)

        const finalRect = cardEl.getBoundingClientRect()
        setCardSizes(prev => {
          const next = {
            ...prev,
            [id]: {
              width: Math.round(finalRect.width),
              height: Math.round(finalRect.height),
            },
          }
          persistSizes(next)
          return next
        })
      }

      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', onPointerUp)
    },
    [persistSizes]
  )

  const handleResetSize = useCallback(
    (id: string) => {
      const cardEl = cardRefs.current[id]
      if (cardEl) {
        cardEl.style.width = ''
        cardEl.style.flex = ''
        cardEl.style.height = ''
      }
      setCardSizes(prev => {
        const next = { ...prev }
        delete next[id]
        persistSizes(next)
        return next
      })
    },
    [persistSizes]
  )

  const handleResetAll = useCallback(() => {
    Object.values(cardRefs.current).forEach(el => {
      if (!el) return
      el.style.width = ''
      el.style.flex = ''
      el.style.height = ''
    })
    setCardSizes({})
    try {
      localStorage.removeItem(storageKey)
    } catch {
      // ignore
    }
  }, [storageKey])

  const registerCardRef = useCallback(
    (id: string) => (el: HTMLDivElement | null) => {
      cardRefs.current[id] = el
    },
    []
  )

  const hasCustomSizes = Object.keys(cardSizes).length > 0

  return {
    cardSizes,
    resizingId,
    cardRefs,
    registerCardRef,
    handleResizeStart,
    handleResetSize,
    handleResetAll,
    hasCustomSizes,
  }
}

export interface ResizableKpiCardProps {
  id: string
  title: string
  icon?: React.ReactNode
  value: React.ReactNode
  subValue?: React.ReactNode
  rightMeta?: React.ReactNode
  children?: React.ReactNode
  defaultFlexBasis?: string
  minWidth?: number
  minHeight?: number
  size?: CardSize
  isResizing?: boolean
  cardRef?: (el: HTMLDivElement | null) => void
  onResizeStart: (id: string, e: React.PointerEvent) => void
  onResetSize: (id: string) => void
  className?: string
  onClick?: () => void
}

export const ResizableKpiCard: React.FC<ResizableKpiCardProps> = ({
  id,
  title,
  icon,
  value,
  subValue,
  rightMeta,
  children,
  defaultFlexBasis = '1 1 calc(25% - 12px)',
  minWidth = 225,
  minHeight = 175,
  size,
  isResizing = false,
  cardRef,
  onResizeStart,
  onResetSize,
  className,
  onClick,
}) => {
  return (
    <div
      ref={cardRef}
      onClick={onClick}
      style={{
        flex: size?.width ? `0 0 ${size.width}px` : defaultFlexBasis,
        width: size?.width ? `${size.width}px` : undefined,
        height: size?.height ? `${size.height}px` : undefined,
        minWidth: `${minWidth}px`,
        minHeight: `${minHeight}px`,
      }}
      className={cn(
        'relative group rounded-xl border border-[#e4e4e7] dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-2xs hover:border-[#d4d4d8] dark:hover:border-zinc-700 transition-[border-color,box-shadow] flex flex-col justify-between overflow-visible',
        isResizing && 'ring-2 ring-[#0051c3] border-[#0051c3]',
        onClick && 'cursor-pointer',
        className
      )}
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] text-[#71717a] dark:text-zinc-400 font-normal flex items-center gap-1.5 truncate">
            {icon}
            <span className="truncate">{title}</span>
          </span>
          {rightMeta && <div className="shrink-0">{rightMeta}</div>}
        </div>

        <div className="mt-1.5 flex items-baseline justify-between gap-2">
          <span className="text-[28px] font-semibold tracking-tight text-[#18181b] dark:text-zinc-100 leading-none truncate">
            {value}
          </span>
        </div>

        {subValue && (
          <div className="mt-1.5 text-xs text-[#71717a] dark:text-zinc-400 truncate">
            {subValue}
          </div>
        )}
      </div>

      {children && (
        <div className="relative w-full flex-1 min-h-[48px] mt-3 flex items-center">
          {children}
        </div>
      )}

      {/* Subtle Drag Resize Handle matching Home Overview Analytics */}
      <div
        role="button"
        tabIndex={0}
        aria-label={`Resize ${title} card (double-click to reset)`}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => onResizeStart(id, e)}
        onDoubleClick={(e) => {
          e.stopPropagation()
          onResetSize(id)
        }}
        title="Drag to resize • Double-click to reset"
        className="absolute bottom-0 right-0 w-7 h-7 flex items-end justify-end p-1 cursor-se-resize text-[#a1a1aa] dark:text-zinc-500 opacity-40 group-hover:opacity-100 hover:text-[#0051c3] dark:hover:text-blue-400 rounded-tl transition-all select-none z-20 touch-none"
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M11 3L3 11M11 7L7 11M11 11L11 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  )
}

export default ResizableKpiCard
