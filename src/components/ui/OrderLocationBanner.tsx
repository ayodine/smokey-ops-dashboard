import React from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Store,
  Package,
  Truck,
  CalendarDays,
  AlertCircle,
  Navigation,
  ArrowRight,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import type { OrderLocationResolution } from '@/lib/orderLocationResolver'
import { cn } from '@/lib/utils'

export interface OrderLocationBannerProps {
  resolution: OrderLocationResolution | null
  onNavigate?: (targetRoute: string) => void
  onSamePageAction?: (resolution: OrderLocationResolution) => void
  extraAction?: React.ReactNode
  onDismiss?: () => void
  className?: string
}

const getIconAndTone = (resolution: OrderLocationResolution) => {
  if (resolution.stageTone === 'danger') {
    return {
      icon: <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />,
      iconWrap: 'bg-rose-50 border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/60',
      badge: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900/60',
    }
  }

  switch (resolution.targetPage) {
    case 'store_pickup':
      return {
        icon: <Store className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />,
        iconWrap: 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-900/60',
        badge: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900/60',
      }
    case 'packaging':
      return {
        icon: <Package className="w-4 h-4 text-amber-700 dark:text-amber-400" />,
        iconWrap: 'bg-amber-50 border-amber-200 dark:bg-amber-950/40 dark:border-amber-900/60',
        badge: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900/60',
      }
    case 'external_third_party':
      return {
        icon: <Truck className="w-4 h-4 text-amber-700 dark:text-amber-400" />,
        iconWrap: 'bg-amber-50 border-amber-200 dark:bg-amber-950/40 dark:border-amber-900/60',
        badge: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900/60',
      }
    case 'delivery_schedule':
      return {
        icon: <CalendarDays className="w-4 h-4 text-blue-700 dark:text-blue-400" />,
        iconWrap: 'bg-blue-50 border-blue-200 dark:bg-blue-950/40 dark:border-blue-900/60',
        badge: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-900/60',
      }
    case 'third_party':
    case 'dispatch_board':
      return {
        icon: <Navigation className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />,
        iconWrap: 'bg-zinc-100 border-zinc-200 dark:bg-zinc-800 dark:border-zinc-700',
        badge: 'bg-zinc-100 text-zinc-800 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700',
      }
    default:
      return {
        icon: <AlertCircle className="w-4 h-4 text-zinc-600 dark:text-zinc-300" />,
        iconWrap: 'bg-zinc-100 border-zinc-200 dark:bg-zinc-800 dark:border-zinc-700',
        badge: 'bg-zinc-100 text-zinc-800 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700',
      }
  }
}

export const OrderLocationBanner: React.FC<OrderLocationBannerProps> = ({
  resolution,
  onNavigate,
  onSamePageAction,
  extraAction,
  onDismiss,
  className,
}) => {
  const navigate = useNavigate()
  if (!resolution) return null

  const { icon, iconWrap, badge } = getIconAndTone(resolution)

  const handlePrimaryOrNavClick = () => {
    if (resolution.isSamePage) {
      onSamePageAction?.(resolution)
      return
    }
    if (onNavigate) {
      onNavigate(resolution.targetRoute)
      return
    }
    navigate(resolution.targetRoute)
  }

  return (
    <div
      role="status"
      className={cn(
        'rounded-xl border border-kumo-line bg-kumo-base shadow-xs px-4 py-3',
        'flex flex-col sm:flex-row sm:items-center justify-between gap-3 font-sans',
        className
      )}
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <div
          className={cn(
            'w-9 h-9 rounded-lg border flex items-center justify-center shrink-0',
            iconWrap
          )}
        >
          {icon}
        </div>
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[13px] font-semibold text-kumo-strong leading-snug">
              {resolution.title}
            </span>
            <span
              className={cn(
                'inline-flex items-center px-2 py-0.5 rounded-md border text-[10.5px] font-semibold leading-none tracking-tight',
                badge
              )}
            >
              {resolution.stageBadge}
            </span>
          </div>
          <p className="text-xs text-kumo-subtle leading-relaxed m-0">
            {resolution.description}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
        {extraAction}
        <Button
          type="button"
          variant={extraAction ? 'secondary' : 'primary'}
          size="sm"
          rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
          onClick={handlePrimaryOrNavClick}
        >
          {resolution.ctaLabel}
        </Button>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss order location hint"
            className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-kumo-subtle hover:text-kumo-strong hover:bg-kumo-tint transition-colors border-0 bg-transparent cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  )
}
