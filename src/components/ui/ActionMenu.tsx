import React, { useEffect, useRef, useState } from 'react'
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
  align?: 'left' | 'right'
  className?: string
}

export const ActionMenu: React.FC<ActionMenuProps> = ({
  label = 'Actions',
  items,
  size = 'md',
  align = 'right',
  className,
}) => {
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!isOpen) return
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  if (!items || items.length === 0) return null

  return (
    <div ref={containerRef} className={cn('relative inline-block font-sans', className)}>
      <Button
        type="button"
        variant="secondary"
        size={size}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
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

      {isOpen && (
        <div
          role="menu"
          className={cn(
            'absolute top-full mt-1.5 z-50 min-w-[230px] rounded-xl border border-kumo-line bg-kumo-base shadow-[0_12px_32px_rgba(0,0,0,0.12)] py-1.5 animate-in fade-in zoom-in-95 duration-100',
            align === 'right' ? 'right-0' : 'left-0'
          )}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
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
        </div>
      )}
    </div>
  )
}
