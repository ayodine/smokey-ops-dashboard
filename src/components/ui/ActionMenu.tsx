import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'

export interface ActionMenuItem {
  id: string
  label: string
  description?: string
  icon?: React.ReactNode
  onClick: () => void
  disabled?: boolean
  danger?: boolean
}

export interface ActionMenuProps {
  label?: string
  items: ActionMenuItem[]
  size?: 'xs' | 'sm' | 'md' | 'lg'
  variant?: 'primary' | 'secondary' | 'outline' | 'tertiary'
  align?: 'left' | 'right'
  icon?: React.ReactNode
  buttonClassName?: string
  className?: string
}

export const ActionMenu: React.FC<ActionMenuProps> = ({
  label = 'Actions',
  items,
  size = 'md',
  variant = 'secondary',
  align = 'right',
  icon,
  buttonClassName,
  className,
}) => {
  const [isOpen, setIsOpen] = useState(false)
  const [coords, setCoords] = useState<{ top: number; left: number; ready: boolean }>({
    top: 0,
    left: 0,
    ready: false,
  })
  const containerRef = useRef<HTMLDivElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  const updateCoords = () => {
    const trigger = containerRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const menuEl = menuRef.current
    const menuWidth = menuEl?.offsetWidth || 256
    const menuHeight = menuEl?.offsetHeight || Math.max(88, items.length * 56 + 16)
    const gap = 6

    const spaceBelow = window.innerHeight - rect.bottom
    const openUpward = spaceBelow < menuHeight + gap + 8 && rect.top > menuHeight + gap + 8
    const top = openUpward
      ? Math.max(8, rect.top - menuHeight - gap)
      : Math.min(window.innerHeight - menuHeight - 8, rect.bottom + gap)

    const rawLeft = align === 'right' ? rect.right - menuWidth : rect.left
    const left = Math.max(8, Math.min(rawLeft, window.innerWidth - menuWidth - 8))

    setCoords({ top, left, ready: true })
  }

  useLayoutEffect(() => {
    if (!isOpen) {
      setCoords((prev) => (prev.ready ? { ...prev, ready: false } : prev))
      return
    }
    updateCoords()
    const frame = window.requestAnimationFrame(updateCoords)
    return () => window.cancelAnimationFrame(frame)
  }, [isOpen, align, items.length])

  useEffect(() => {
    if (!isOpen) return
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node
      const insideTrigger = containerRef.current?.contains(target)
      const insideMenu = menuRef.current?.contains(target)
      if (!insideTrigger && !insideMenu) {
        setIsOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setIsOpen(false)
      }
    }
    const handleReposition = () => updateCoords()

    document.addEventListener('mousedown', handleClickOutside)
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('resize', handleReposition)
    window.addEventListener('scroll', handleReposition, true)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('resize', handleReposition)
      window.removeEventListener('scroll', handleReposition, true)
    }
  }, [isOpen, align, items.length])

  if (!items || items.length === 0) return null

  return (
    <div ref={containerRef} className={cn('relative inline-block font-sans', className)}>
      <Button
        type="button"
        variant={variant}
        size={size}
        onClick={(e) => {
          e.stopPropagation()
          setIsOpen((prev) => !prev)
        }}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        leftIcon={icon}
        className={buttonClassName}
        rightIcon={
          <ChevronDown
            className={cn(
              'w-3.5 h-3.5 text-kumo-subtle transition-transform duration-150',
              isOpen && 'rotate-180'
            )}
          />
        }
      >
        {label}
      </Button>

      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              visibility: coords.ready ? 'visible' : 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
            className="z-[140] min-w-[248px] max-w-[300px] rounded-xl border border-kumo-line bg-kumo-base shadow-[0_12px_32px_rgba(0,0,0,0.14)] py-1.5 font-sans"
          >
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={(e) => {
                  e.stopPropagation()
                  if (item.disabled) return
                  setIsOpen(false)
                  item.onClick()
                }}
                className={cn(
                  'w-full px-3 py-2 text-left flex items-start gap-2.5 transition-colors border-0 bg-transparent',
                  item.disabled
                    ? 'opacity-50 cursor-not-allowed'
                    : 'cursor-pointer hover:bg-kumo-tint/80',
                  item.danger ? 'text-red-600 dark:text-red-400' : 'text-kumo-strong'
                )}
              >
                {item.icon && (
                  <span className="mt-0.5 shrink-0 text-kumo-subtle">{item.icon}</span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block text-[12.5px] font-semibold leading-tight">
                    {item.label}
                  </span>
                  {item.description && (
                    <span className="block text-[11px] text-kumo-subtle leading-snug mt-0.5">
                      {item.description}
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>,
          document.body
        )}
    </div>
  )
}
