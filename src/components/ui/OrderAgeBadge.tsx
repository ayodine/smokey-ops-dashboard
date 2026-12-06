import React, { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import {
  computeOrderSla,
  computeScheduleCountdown,
  type SlaQueueKind,
  type SlaSeverity,
} from '@/lib/orderSla'

/**
 * Shared ticking hook so SLA age indicators stay live without per-row timers.
 */
export function useNowTick(intervalMs: number = 30_000): number {
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now())
    }, intervalMs)
    return () => window.clearInterval(id)
  }, [intervalMs])

  return nowMs
}

const DOT_STYLES: Record<SlaSeverity, string> = {
  normal: 'bg-zinc-400/80 dark:bg-zinc-500',
  warning: 'bg-amber-500',
  urgent: 'bg-red-500',
}

const TEXT_STYLES: Record<SlaSeverity, string> = {
  normal: 'text-kumo-subtle',
  warning: 'text-amber-700 dark:text-amber-400',
  urgent: 'text-red-600 dark:text-red-400 font-semibold',
}

interface OrderAgeBadgeProps {
  timestamp?: string | null
  queue: SlaQueueKind
  nowMs?: number
  className?: string
}

export const OrderAgeBadge: React.FC<OrderAgeBadgeProps> = ({
  timestamp,
  queue,
  nowMs,
  className,
}) => {
  const status = computeOrderSla(timestamp, queue, nowMs)
  if (!status) return null

  const isHistoricalAge = status.elapsedMinutes >= 24 * 60
  const visualSeverity: SlaSeverity = isHistoricalAge ? 'normal' : status.severity
  const displayLabel = isHistoricalAge ? `${status.label} ago` : status.label

  return (
    <span
      title={`Elapsed: ${status.label}${status.isOverdue && !isHistoricalAge ? ' (SLA Breached)' : ''}`}
      className={cn(
        'inline-flex items-center gap-1.5 text-[11px] font-medium font-sans tabular-nums whitespace-nowrap',
        TEXT_STYLES[visualSeverity],
        className
      )}
    >
      <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', DOT_STYLES[visualSeverity])} />
      <span>{displayLabel}</span>
    </span>
  )
}

interface ScheduleCountdownBadgeProps {
  scheduledAt?: string | null
  nowMs?: number
  className?: string
}

export const ScheduleCountdownBadge: React.FC<ScheduleCountdownBadgeProps> = ({
  scheduledAt,
  nowMs,
  className,
}) => {
  const countdown = computeScheduleCountdown(scheduledAt, nowMs)
  if (!countdown) return null

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-[11px] font-medium font-sans tabular-nums whitespace-nowrap',
        TEXT_STYLES[countdown.severity],
        className
      )}
    >
      <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', DOT_STYLES[countdown.severity])} />
      <span>{countdown.label}</span>
    </span>
  )
}
