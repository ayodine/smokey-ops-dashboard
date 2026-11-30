import React, { useState, useRef, useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { cn, formatTime12h } from '@/lib/utils'
import { Clock, X } from 'lucide-react'

export interface TimePickerProps {
  label?: string
  value?: string // "HH:mm", "HH:mm:ss", or "h:mm AM/PM"
  onChange?: (time24h: string) => void
  placeholder?: string
  timeSlots?: string[]
  required?: boolean
  disabled?: boolean
  className?: string
  helperText?: string
  confirmLabel?: string
}

const DEFAULT_TIME_SLOTS = [
  '08:00', '08:30', '09:00', '09:15', '09:30', '09:45',
  '10:00', '10:15', '10:30', '11:00', '11:30', '12:00',
  '12:30', '13:00', '13:30', '14:00', '14:30', '15:00',
  '15:30', '16:00', '16:30', '17:00', '17:30', '18:00',
  '18:30', '19:00', '19:30', '20:00', '20:30', '21:00',
]

function normalizeTimeTo24h(raw?: string): string {
  if (!raw || typeof raw !== 'string') return ''
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i)
  if (!match) return ''
  let hours = parseInt(match[1], 10)
  const minutes = match[2]
  const mer = match[3]?.toUpperCase()
  if (mer === 'PM' && hours < 12) hours += 12
  if (mer === 'AM' && hours === 12) hours = 0
  if (hours < 0 || hours > 23) return ''
  return `${String(hours).padStart(2, '0')}:${minutes}`
}

export const TimePicker: React.FC<TimePickerProps> = ({
  label,
  value,
  onChange,
  placeholder = 'Select time...',
  timeSlots = DEFAULT_TIME_SLOTS,
  required = false,
  disabled = false,
  className,
  helperText,
  confirmLabel = 'Continue',
}) => {
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const timeListRef = useRef<HTMLDivElement>(null)
  const [popoverCoords, setPopoverCoords] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 300,
  })

  const parsedTime = useMemo(() => normalizeTimeTo24h(value), [value])
  const [selectedTime, setSelectedTime] = useState<string>(() => parsedTime || '15:00')

  useEffect(() => {
    if (parsedTime) {
      setSelectedTime(parsedTime)
    } else {
      setSelectedTime('15:00')
    }
  }, [parsedTime])

  // Position popover
  useEffect(() => {
    if (!isOpen || !containerRef.current) return
    const updatePosition = () => {
      if (!containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const calWidth = Math.min(Math.max(rect.width, 280), window.innerWidth - 24)
      const calHeight = 320
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - calWidth - 12))
      const top = rect.bottom + 6 + calHeight > window.innerHeight
        ? Math.max(12, rect.top - calHeight - 6)
        : rect.bottom + 6
      setPopoverCoords({ top, left, width: calWidth })
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [isOpen])

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isOpen])

  // Scroll active time into view on open
  useEffect(() => {
    if (isOpen && timeListRef.current) {
      const activeTimeBtn = timeListRef.current.querySelector('[data-active="true"]') as HTMLElement | null
      if (activeTimeBtn) {
        activeTimeBtn.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }
    }
  }, [isOpen])

  const handleApply = () => {
    onChange?.(selectedTime)
    setIsOpen(false)
  }

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation()
    setSelectedTime('15:00')
    onChange?.('')
  }

  return (
    <div ref={containerRef} className={cn('relative font-sans select-none', className)}>
      {label && (
        <label className="block text-xs font-medium text-kumo-default mb-1">
          {label}
          {required && <span className="text-kumo-danger ml-0.5">*</span>}
        </label>
      )}

      {/* Trigger Button matching DateTimePicker */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen((prev) => !prev)}
        className={cn(
          'w-full h-10 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-850 text-xs sm:text-[13px] text-zinc-900 dark:text-zinc-100 flex items-center justify-between gap-2 cursor-pointer transition-colors shadow-2xs font-sans',
          isOpen && 'ring-2 ring-zinc-400/20 border-zinc-400 dark:border-zinc-600',
          disabled && 'opacity-50 cursor-not-allowed bg-zinc-100 dark:bg-zinc-800'
        )}
      >
        <div className="flex items-center gap-2 truncate">
          <Clock className="w-4 h-4 text-zinc-400 shrink-0" />
          <span className={cn('truncate', !parsedTime && 'text-zinc-400 font-normal')}>
            {parsedTime ? formatTime12h(parsedTime) : placeholder}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {parsedTime && !required && !disabled && (
            <span
              onClick={handleClear}
              className="p-1 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 transition-colors"
              title="Clear time"
            >
              <X className="w-3.5 h-3.5" />
            </span>
          )}
          <Clock className="w-3.5 h-3.5 text-zinc-400" />
        </div>
      </button>

      {helperText && (
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">{helperText}</p>
      )}

      {/* Popover Card matching DateTimePicker */}
      {isOpen && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          style={{ top: popoverCoords.top, left: popoverCoords.left, width: popoverCoords.width }}
          className="fixed rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xl p-0 font-sans z-[100] animate-in fade-in zoom-in-95 select-none overflow-hidden"
        >
          <div
            ref={timeListRef}
            className="p-3 max-h-[260px] overflow-y-auto space-y-1.5 [scrollbar-width:thin]"
          >
            {timeSlots.map((time) => {
              const isTimeActive = time === selectedTime
              const displayTime = formatTime12h(time)
              return (
                <button
                  key={time}
                  type="button"
                  data-active={isTimeActive}
                  onClick={() => setSelectedTime(time)}
                  className={cn(
                    'w-full py-2 px-3 text-xs font-medium rounded-lg border text-center transition-all cursor-pointer font-sans',
                    isTimeActive
                      ? 'bg-[#c0201f] text-white border-[#c0201f] font-semibold shadow-xs'
                      : 'bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-850'
                  )}
                >
                  {displayTime}
                </button>
              )
            })}
          </div>

          <div className="p-3.5 bg-zinc-50/70 dark:bg-zinc-850/60 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
            <div className="text-xs text-zinc-600 dark:text-zinc-300 truncate">
              Selected for <strong className="text-zinc-900 dark:text-zinc-100">{formatTime12h(selectedTime)}</strong>
            </div>
            <button
              type="button"
              onClick={handleApply}
              className="px-4 py-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-700 rounded-lg shadow-2xs transition-colors cursor-pointer shrink-0"
            >
              {confirmLabel}
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}

export default TimePicker
