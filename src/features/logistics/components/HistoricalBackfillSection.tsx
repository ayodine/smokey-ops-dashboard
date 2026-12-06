import React from 'react'
import { AlertCircle, CalendarClock, ShieldCheck } from 'lucide-react'
import { DateTimePicker } from '@/components/ui/DateTimePicker'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Toggle } from '@/components/ui/Toggle'
import { formatLagosBackfillDisplay, getTodayLagosDate } from '@/lib/backfillDelivery'

export interface HistoricalBackfillSectionProps {
  enabled: boolean
  onEnabledChange: (enabled: boolean) => void
  date: string
  time: string
  onDateChange: (date: string) => void
  onTimeChange: (time: string) => void
  variant: 'dispatch' | 'external_transfer' | 'external_handover'
  markDelivered?: boolean
  onMarkDeliveredChange?: (delivered: boolean) => void
  reason?: string
  onReasonChange?: (reason: string) => void
  error?: string
}

export const HistoricalBackfillSection: React.FC<HistoricalBackfillSectionProps> = ({
  enabled,
  onEnabledChange,
  date,
  time,
  onDateChange,
  onTimeChange,
  variant,
  markDelivered = true,
  onMarkDeliveredChange,
  reason = '',
  onReasonChange,
  error,
}) => {
  const today = getTodayLagosDate()

  const subtitle =
    variant === 'external_handover'
      ? "Stamp handover & payout to an earlier day so today's totals stay untouched."
      : variant === 'external_transfer'
        ? "Stamp transfer date to an earlier day without affecting today's orders."
        : "Record this assignment under an earlier day without affecting today's orders."

  const dateTimeLabel =
    variant === 'external_handover' ? 'Handover Date & Time (WAT)' : 'Backfill Date & Time (WAT)'

  return (
    <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 overflow-hidden">
      <div className="px-3.5 py-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Historical Backfill
            </span>
            <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300">
              <ShieldCheck className="w-3 h-3 text-zinc-500 dark:text-zinc-400 shrink-0" />
              Super Admin
            </span>
          </div>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug mt-0.5">
            {subtitle}
          </p>
        </div>

        <Toggle
          checked={enabled}
          onCheckedChange={onEnabledChange}
          ariaLabel="Enable historical backfill"
        />
      </div>

      {enabled && (
        <div className="px-3.5 pb-3.5 pt-3 border-t border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950/50 space-y-3">
          <DateTimePicker
            label={dateTimeLabel}
            value={`${date} ${time}`}
            maxDate={today}
            required
            confirmLabel="Apply"
            onChange={(_, details) => {
              if (details?.date) onDateChange(details.date)
              if (details?.time24) onTimeChange(details.time24)
            }}
          />

          {variant === 'dispatch' && onMarkDeliveredChange && (
            <Select
              label="Delivery Outcome"
              value={markDelivered ? 'delivered' : 'in_transit'}
              onChange={(e) => onMarkDeliveredChange(e.target.value === 'delivered')}
              onValueChange={(val) => onMarkDeliveredChange(String(val) === 'delivered')}
              options={[
                { value: 'delivered', label: 'Mark as Delivered (Stamp delivery on backfill date)' },
                { value: 'in_transit', label: 'In-Transit Only (Backfill dispatch without marking delivered)' },
              ]}
            />
          )}

          {onReasonChange && (
            <Input
              label="Audit Note (Optional)"
              value={reason}
              onChange={(e) => onReasonChange(e.target.value)}
              placeholder="e.g. Backfilled missed dispatch from earlier day"
            />
          )}

          <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            <CalendarClock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span>
              Stamps to{' '}
              <strong className="font-medium text-zinc-800 dark:text-zinc-200">
                {formatLagosBackfillDisplay(date, time)}
              </strong>{' '}
              — today&apos;s metrics stay untouched.
            </span>
          </div>

          {error && (
            <div className="flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 px-2.5 py-2 text-xs text-[#c0201f] dark:text-red-400 font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default HistoricalBackfillSection
