import React, { useState, useRef, useEffect, useMemo, useCallback, useId } from 'react'
import { createPortal } from 'react-dom'
import { cn, formatNaira } from '@/lib/utils'
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { Button } from './Button'

export interface DeliveryLocationZoneOption {
  id: number
  name: string
  price: number
}

export interface DeliveryLocationAreaOption {
  id: number
  key: string
  name: string
  zoneId: number
  zoneName: string
  price: number
}

export interface DeliveryLocationPickerProps {
  mode?: 'exclude' | 'include' | 'custom'
  label?: string
  helperText?: string
  zones: DeliveryLocationZoneOption[]
  areas: DeliveryLocationAreaOption[]
  selectedZoneIds: number[]
  selectedAreas: string[]
  onChange: (next: { zoneIds: number[]; areas: string[] }) => void
  disabled?: boolean
  className?: string
}

type PickerTab = 'areas' | 'zones'

export const DeliveryLocationPicker: React.FC<DeliveryLocationPickerProps> = ({
  mode = 'exclude',
  label,
  helperText,
  zones,
  areas,
  selectedZoneIds,
  selectedAreas,
  onChange,
  disabled = false,
  className,
}) => {
  const triggerId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const [isOpen, setIsOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<PickerTab>('areas')
  const [searchQuery, setSearchQuery] = useState('')
  const [popoverCoords, setPopoverCoords] = useState<{
    top: number
    left: number
    width: number
    maxHeight: number
  }>({
    top: 0,
    left: 0,
    width: 360,
    maxHeight: 360,
  })

  const updateCoords = useCallback(() => {
    if (!buttonRef.current) return
    const rect = buttonRef.current.getBoundingClientRect()
    const spaceBelow = window.innerHeight - rect.bottom
    const spaceAbove = rect.top
    const desiredHeight = 380
    const openUp = spaceBelow < 240 && spaceAbove > spaceBelow

    const targetWidth = Math.min(Math.max(rect.width, 320), window.innerWidth - 24)
    let left = rect.left
    if (left + targetWidth > window.innerWidth - 12) {
      left = Math.max(12, rect.right - targetWidth)
    }
    if (left < 12) left = 12

    const availableHeight = openUp
      ? Math.min(desiredHeight, spaceAbove - 16)
      : Math.min(desiredHeight, spaceBelow - 16)
    const clampedHeight = Math.max(220, availableHeight)
    const top = openUp
      ? Math.max(12, rect.top - clampedHeight - 6)
      : rect.bottom + 6

    setPopoverCoords({
      top,
      left,
      width: targetWidth,
      maxHeight: clampedHeight,
    })
  }, [])

  useEffect(() => {
    if (!isOpen) return
    updateCoords()
    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus()
    }, 10)

    const handleScroll = (e: Event) => {
      if (popoverRef.current && e.target instanceof Node && popoverRef.current.contains(e.target)) {
        return
      }
      updateCoords()
    }
    const handleResize = () => updateCoords()
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setIsOpen(false)
        setSearchQuery('')
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        setIsOpen(false)
        setSearchQuery('')
      }
    }

    window.addEventListener('scroll', handleScroll, true)
    window.addEventListener('resize', handleResize)
    document.addEventListener('mousedown', handleOutsideClick)
    window.addEventListener('keydown', handleKeyDown, true)

    return () => {
      window.clearTimeout(focusTimer)
      window.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('resize', handleResize)
      document.removeEventListener('mousedown', handleOutsideClick)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [isOpen, updateCoords])

  const areasByZoneId = useMemo(() => {
    const map = new Map<number, string[]>()
    for (const area of areas) {
      const existing = map.get(area.zoneId) || []
      existing.push(area.name)
      map.set(area.zoneId, existing)
    }
    return map
  }, [areas])

  const query = searchQuery.trim().toLowerCase()

  const filteredZones = useMemo(() => {
    if (!query) return zones
    return zones.filter((zone) => {
      if (zone.name.toLowerCase().includes(query)) return true
      const zoneAreas = areasByZoneId.get(zone.id) || []
      return zoneAreas.some((name) => name.toLowerCase().includes(query))
    })
  }, [zones, areasByZoneId, query])

  const filteredAreas = useMemo(() => {
    if (!query) return areas
    return areas.filter(
      (area) =>
        area.name.toLowerCase().includes(query) ||
        area.zoneName.toLowerCase().includes(query)
    )
  }, [areas, query])

  const toggleZoneId = (zoneId: number) => {
    const nextZones = selectedZoneIds.includes(zoneId)
      ? selectedZoneIds.filter((id) => id !== zoneId)
      : [...selectedZoneIds, zoneId]
    onChange({ zoneIds: nextZones, areas: selectedAreas })
  }

  const toggleAreaKey = (areaKey: string) => {
    const nextAreas = selectedAreas.includes(areaKey)
      ? selectedAreas.filter((k) => k !== areaKey)
      : [...selectedAreas, areaKey]
    onChange({ zoneIds: selectedZoneIds, areas: nextAreas })
  }

  const handleClearAll = () => {
    onChange({ zoneIds: [], areas: [] })
  }

  const totalSelected = selectedZoneIds.length + selectedAreas.length

  const triggerSummary = useMemo(() => {
    if (totalSelected === 0) return null
    const parts: string[] = []
    if (selectedZoneIds.length > 0) {
      parts.push(`${selectedZoneIds.length} pricing ${selectedZoneIds.length === 1 ? 'zone' : 'zones'}`)
    }
    if (selectedAreas.length > 0) {
      parts.push(`${selectedAreas.length} ${selectedAreas.length === 1 ? 'area' : 'areas'}`)
    }
    return `${parts.join(', ')} selected`
  }, [totalSelected, selectedZoneIds.length, selectedAreas.length])

  const renderZoneOption = (zone: DeliveryLocationZoneOption) => {
    const isChecked = selectedZoneIds.includes(zone.id)
    const zoneAreas = areasByZoneId.get(zone.id) || []
    const previewAreas = zoneAreas.slice(0, 3).join(', ')
    const extraCount = Math.max(0, zoneAreas.length - 3)
    const sublabel = zoneAreas.length === 0
      ? 'No active areas'
      : `${zoneAreas.length} ${zoneAreas.length === 1 ? 'area' : 'areas'} · ${previewAreas}${extraCount > 0 ? ` +${extraCount} more` : ''}`

    return (
      <button
        key={`zone-${zone.id}`}
        type="button"
        role="option"
        aria-selected={isChecked}
        onClick={() => toggleZoneId(zone.id)}
        className={cn(
          'group w-full flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-[13px] transition-colors cursor-pointer select-none font-sans focus:outline-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#c0201f]/50',
          isChecked ? 'bg-kumo-tint/60' : 'hover:bg-kumo-tint/50'
        )}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className={cn(
              'mt-0.5 w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors',
              isChecked
                ? 'bg-[#c0201f] border-[#c0201f] text-white'
                : 'bg-kumo-base border-kumo-interact group-hover:border-kumo-subtle'
            )}
          >
            {isChecked && <Check className="w-3 h-3 text-white stroke-[3]" />}
          </span>
          <div className="min-w-0">
            <span className="block text-[13px] font-medium text-kumo-strong leading-snug truncate">
              {zone.name}
            </span>
            <span className="block text-[11px] text-kumo-subtle leading-tight mt-0.5 truncate">
              {sublabel}
            </span>
          </div>
        </div>
        <span className="text-[12px] text-kumo-subtle tabular-nums shrink-0 font-normal">
          {formatNaira(zone.price)}
        </span>
      </button>
    )
  }

  const renderAreaOption = (area: DeliveryLocationAreaOption) => {
    const isChecked = selectedAreas.includes(area.key)
    const viaZone = selectedZoneIds.includes(area.zoneId)

    return (
      <button
        key={`area-${area.zoneId}-${area.id}-${area.key}`}
        type="button"
        role="option"
        aria-selected={isChecked}
        onClick={() => toggleAreaKey(area.key)}
        className={cn(
          'group w-full flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-[13px] transition-colors cursor-pointer select-none font-sans focus:outline-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#c0201f]/50',
          isChecked ? 'bg-kumo-tint/60' : 'hover:bg-kumo-tint/50'
        )}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className={cn(
              'mt-0.5 w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors',
              isChecked
                ? 'bg-[#c0201f] border-[#c0201f] text-white'
                : 'bg-kumo-base border-kumo-interact group-hover:border-kumo-subtle'
            )}
          >
            {isChecked && <Check className="w-3 h-3 text-white stroke-[3]" />}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[13px] font-normal text-kumo-strong leading-snug truncate">
                {area.name}
              </span>
              {viaZone && (
                <span className="px-1.5 py-0.2 rounded text-[10px] font-medium bg-kumo-tint text-kumo-subtle border border-kumo-line shrink-0">
                  Via zone
                </span>
              )}
            </div>
            <span className="block text-[11px] text-kumo-subtle leading-tight mt-0.5 truncate">
              {area.zoneName}
            </span>
          </div>
        </div>
        <span className="text-[12px] text-kumo-subtle tabular-nums shrink-0 font-normal">
          {formatNaira(area.price)}
        </span>
      </button>
    )
  }

  return (
    <div ref={containerRef} className={cn('w-full space-y-1.5 select-none font-sans', className)}>
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={triggerId}
          className="block text-[12px] font-semibold text-kumo-strong leading-4"
        >
          {label || (
            mode === 'exclude'
              ? 'Excluded Delivery Locations'
              : mode === 'include'
                ? 'Eligible Delivery Locations'
                : 'Applies to Locations'
          )}
        </label>
        {totalSelected > 0 && !disabled && (
          <button
            type="button"
            onClick={handleClearAll}
            className="text-[11px] font-medium text-kumo-subtle hover:text-kumo-strong transition-colors bg-transparent border-0 p-0 cursor-pointer"
          >
            Clear all
          </button>
        )}
      </div>

      <button
        ref={buttonRef}
        id={triggerId}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => {
          if (!disabled) {
            setIsOpen((prev) => {
              if (prev) setSearchQuery('')
              return !prev
            })
          }
        }}
        className={cn(
          'flex w-full h-10 items-center justify-between rounded-lg bg-kumo-base border border-kumo-line px-3.5 text-left text-[13px] shadow-2xs transition-colors cursor-pointer select-none font-sans',
          'hover:bg-kumo-canvas/40 focus:outline-none focus:border-kumo-brand focus:ring-1 focus:ring-kumo-brand',
          isOpen && 'border-kumo-brand ring-1 ring-kumo-brand',
          disabled && 'opacity-50 cursor-not-allowed bg-kumo-canvas/60'
        )}
      >
        <span
          className={cn(
            'truncate block font-normal',
            triggerSummary ? 'text-kumo-strong' : 'text-kumo-subtle'
          )}
        >
          {triggerSummary || 'Select areas or pricing zones...'}
        </span>
        <ChevronDown
          className={cn(
            'w-4 h-4 text-kumo-subtle shrink-0 transition-transform duration-200 ml-2.5 mr-0.5',
            isOpen && 'rotate-180 text-kumo-strong'
          )}
        />
      </button>

      {totalSelected > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {selectedZoneIds.map((zoneId) => {
            const zone = zones.find((z) => z.id === zoneId)
            const label = zone ? `Zone: ${zone.name} · ${formatNaira(zone.price)}` : `Zone #${zoneId}`
            return (
              <span
                key={`selected-zone-${zoneId}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12px] font-medium bg-kumo-tint text-kumo-strong border border-kumo-line"
              >
                <span className="truncate max-w-[220px]">{label}</span>
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => toggleZoneId(zoneId)}
                    aria-label={`Remove ${label}`}
                    className="text-kumo-subtle hover:text-kumo-strong bg-transparent border-0 p-0 cursor-pointer inline-flex items-center shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            )
          })}
          {selectedAreas.map((areaKey) => {
            const matched = areas.find((a) => a.key === areaKey)
            const label = matched?.name || areaKey
            return (
              <span
                key={`selected-area-${areaKey}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12px] font-medium bg-kumo-tint text-kumo-strong border border-kumo-line"
              >
                <span className="truncate max-w-[200px]">{label}</span>
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => toggleAreaKey(areaKey)}
                    aria-label={`Remove ${label}`}
                    className="text-kumo-subtle hover:text-kumo-strong bg-transparent border-0 p-0 cursor-pointer inline-flex items-center shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            )
          })}
        </div>
      )}

      {(helperText !== undefined || mode !== 'custom') && (
        <p className="text-[11px] text-kumo-subtle leading-snug">
          {helperText ?? (
            mode === 'exclude'
              ? 'Free delivery applies everywhere except the areas or pricing zones selected above.'
              : 'Free delivery applies only when the customer’s address matches a selected area or zone.'
          )}
        </p>
      )}

      {isOpen &&
        createPortal(
          <div
            ref={popoverRef}
            role="listbox"
            aria-multiselectable="true"
            style={{
              position: 'fixed',
              top: `${popoverCoords.top}px`,
              left: `${popoverCoords.left}px`,
              width: `${popoverCoords.width}px`,
              maxHeight: `${popoverCoords.maxHeight}px`,
              zIndex: 9999,
            }}
            className="flex flex-col rounded-xl border border-kumo-line bg-kumo-base shadow-xl animate-in fade-in zoom-in-95 font-sans overflow-hidden"
          >
            {/* Pinned Search & Tab Header */}
            <div className="shrink-0 p-2.5 border-b border-kumo-line/70 bg-kumo-base space-y-2">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-kumo-subtle pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  placeholder="Search areas or pricing zones..."
                  className="w-full h-9 pl-9 pr-8 text-[13px] bg-kumo-canvas/50 border border-kumo-line rounded-lg focus:outline-none focus:border-kumo-brand text-kumo-strong placeholder:text-kumo-subtle/70"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      setSearchQuery('')
                      searchInputRef.current?.focus()
                    }}
                    aria-label="Clear location search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-kumo-subtle hover:text-kumo-strong bg-transparent border-0 p-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {!query && (
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-kumo-tint border border-kumo-line/60">
                  <button
                    type="button"
                    onClick={() => setActiveTab('areas')}
                    className={cn(
                      'py-1.5 px-2.5 rounded-md text-[12px] font-medium transition-all cursor-pointer border-0',
                      activeTab === 'areas'
                        ? 'bg-kumo-base text-kumo-strong shadow-2xs'
                        : 'bg-transparent text-kumo-subtle hover:text-kumo-strong'
                    )}
                  >
                    Areas ({areas.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('zones')}
                    className={cn(
                      'py-1.5 px-2.5 rounded-md text-[12px] font-medium transition-all cursor-pointer border-0',
                      activeTab === 'zones'
                        ? 'bg-kumo-base text-kumo-strong shadow-2xs'
                        : 'bg-transparent text-kumo-subtle hover:text-kumo-strong'
                    )}
                  >
                    Pricing Zones ({zones.length})
                  </button>
                </div>
              )}
            </div>

            {/* Scrollable Options Container */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-1.5 [scrollbar-width:thin]">
              {query ? (
                filteredZones.length === 0 && filteredAreas.length === 0 ? (
                  <div className="px-4 py-6 text-[13px] text-kumo-subtle text-center">
                    No matching areas or zones found
                  </div>
                ) : (
                  <div className="divide-y divide-kumo-line/50 space-y-1">
                    {filteredZones.length > 0 && (
                      <div className="pb-1">
                        <div className="px-3 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-kumo-subtle select-none">
                          Pricing Zones
                        </div>
                        <div className="space-y-0.5">
                          {filteredZones.map(renderZoneOption)}
                        </div>
                      </div>
                    )}
                    {filteredAreas.length > 0 && (
                      <div className={filteredZones.length > 0 ? 'pt-1.5' : ''}>
                        <div className="px-3 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-kumo-subtle select-none">
                          Delivery Areas
                        </div>
                        <div className="space-y-0.5">
                          {filteredAreas.map(renderAreaOption)}
                        </div>
                      </div>
                    )}
                  </div>
                )
              ) : activeTab === 'zones' ? (
                filteredZones.length === 0 ? (
                  <div className="px-4 py-6 text-[13px] text-kumo-subtle text-center">
                    No pricing zones available
                  </div>
                ) : (
                  <div className="space-y-0.5">{filteredZones.map(renderZoneOption)}</div>
                )
              ) : filteredAreas.length === 0 ? (
                <div className="px-4 py-6 text-[13px] text-kumo-subtle text-center">
                  No delivery areas available
                </div>
              ) : (
                <div className="space-y-0.5">{filteredAreas.map(renderAreaOption)}</div>
              )}
            </div>

            {/* Pinned Footer */}
            <div className="shrink-0 px-3 py-2 border-t border-kumo-line bg-kumo-base flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 text-[12px]">
                <span className="text-kumo-subtle font-normal">
                  {totalSelected === 0 ? 'None selected' : `${totalSelected} selected`}
                </span>
                {totalSelected > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="text-[12px] font-medium text-kumo-subtle hover:text-kumo-strong bg-transparent border-0 p-0 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <Button
                type="button"
                variant="primary"
                size="xs"
                onClick={() => {
                  setIsOpen(false)
                  setSearchQuery('')
                }}
              >
                Done
              </Button>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}

DeliveryLocationPicker.displayName = 'DeliveryLocationPicker'
export default DeliveryLocationPicker
