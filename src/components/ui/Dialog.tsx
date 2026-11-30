import React, { useEffect } from 'react'
import { cn } from '@/lib/utils'
import { X } from 'lucide-react'

export interface DialogProps {
  isOpen: boolean
  onClose: () => void
  title: string
  description?: string
  children: React.ReactNode
  footer?: React.ReactNode
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl' | '5xl' | '6xl'
  className?: string
  zIndex?: string
}

const openDialogStack: symbol[] = []

export const Dialog: React.FC<DialogProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  maxWidth = 'md',
  className,
  zIndex = 'z-50',
}) => {
  const onCloseRef = React.useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!isOpen) return

    const token = Symbol('dialog')
    openDialogStack.push(token)
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openDialogStack[openDialogStack.length - 1] === token) {
        e.stopPropagation()
        onCloseRef.current()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      const idx = openDialogStack.lastIndexOf(token)
      if (idx !== -1) openDialogStack.splice(idx, 1)
      if (openDialogStack.length === 0) {
        document.body.style.overflow = 'unset'
      }
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  if (!isOpen) return null

  const maxWidthStyles = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
    '3xl': 'max-w-3xl',
    '4xl': 'max-w-4xl',
    '5xl': 'max-w-5xl',
    '6xl': 'max-w-6xl',
  }

  return (
    <div className={cn("fixed inset-0 flex items-center justify-center p-3 sm:p-4 md:p-6 overflow-y-auto", zIndex)}>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-kumo-contrast/50 backdrop-blur-xs transition-opacity animate-in fade-in"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal Dialog Card */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        className={cn(
          'relative w-full max-h-[90vh] flex flex-col bg-kumo-base ring ring-kumo-line rounded-xl shadow-2xl transition-all overflow-hidden animate-in zoom-in-95',
          maxWidthStyles[maxWidth],
          className
        )}
      >
        {/* Header - scaled typography */}
        <div className="px-6 py-4 border-b border-kumo-line flex items-center justify-between shrink-0 bg-kumo-base">
          <div>
            <h3
              id="dialog-title"
              className="text-[18px] font-bold text-kumo-strong tracking-tight leading-snug"
            >
              {title}
            </h3>
            {description && (
              <p className="mt-0.5 text-[13px] text-kumo-subtle tracking-normal leading-relaxed">{description}</p>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg text-kumo-subtle hover:text-kumo-default hover:bg-kumo-tint transition-colors cursor-pointer shrink-0 ml-3"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body Content - standardized 13px body text */}
        <div className="px-6 py-5 overflow-y-auto flex-1 min-h-0 text-[13px] text-kumo-default [scrollbar-width:thin]">
          {children}
        </div>

        {/* Fixed Footer pinned to bottom */}
        {footer && (
          <div className="px-6 py-3.5 bg-kumo-base border-t border-kumo-line flex items-center justify-between gap-2.5 shrink-0 w-full">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}
