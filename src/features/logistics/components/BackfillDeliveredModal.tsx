import React, { useMemo, useState } from 'react'
import { ShieldCheck, CalendarClock, AlertCircle } from 'lucide-react'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { DateTimePicker } from '@/components/ui/DateTimePicker'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Toggle } from '@/components/ui/Toggle'
import { isRootSuperAdmin, useSmokeyOps } from '@/context/SmokeyOpsContext'
import {
  formatLagosBackfillDisplay,
  getTodayLagosDate,
  validateBackfillDeliveryInput,
} from '@/lib/backfillDelivery'

export interface BackfillModalTarget {
  orderRef: string
  customerName?: string | null
  currentStatus?: string | null
  assignedRider?: string | null
  assignedRiderId?: number | null
  riderType?: 'internal' | 'third_party' | 'external_third_party' | null
  defaultDate?: string | null
}

interface BackfillDeliveredModalProps {
  isOpen: boolean
  target: BackfillModalTarget | null
  onClose: () => void
  onSubmit: (payload: {
    deliveryDate: string
    deliveryTime: string
    reason: string
    syncScheduledDate: boolean
    riderId?: number | null
    riderName?: string | null
    riderType?: 'internal' | 'third_party' | null
  }) => Promise<boolean>
}

const getInitialDateForTarget = (target: BackfillModalTarget): string => {
  const today = getTodayLagosDate()
  const rawDate = String(target.defaultDate || '').trim().split('T')[0].split(' ')[0]
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    return rawDate > today ? today : rawDate
  }
  return today
}

interface BackfillDeliveredModalInnerProps {
  target: BackfillModalTarget
  onClose: () => void
  onSubmit: BackfillDeliveredModalProps['onSubmit']
}

const BackfillDeliveredModalInner: React.FC<BackfillDeliveredModalInnerProps> = ({
  target,
  onClose,
  onSubmit,
}) => {
  const { currentAccount, riders } = useSmokeyOps()
  const isSuperAdmin = isRootSuperAdmin(currentAccount)

  const hasAssignedRider = Boolean(
    target.assignedRider && target.assignedRider.trim() !== '' && target.assignedRider !== 'Unassigned'
  )
  const today = getTodayLagosDate()
  const [deliveryDate, setDeliveryDate] = useState<string>(() => getInitialDateForTarget(target))
  const [deliveryTime, setDeliveryTime] = useState<string>('18:00')
  const [selectedRiderKey, setSelectedRiderKey] = useState<string>(() => {
    if (target.assignedRiderId != null && target.riderType !== 'third_party') {
      return `internal:${target.assignedRiderId}`
    }
    if (hasAssignedRider) {
      return 'keep'
    }
    return riders.length > 0 ? `internal:${riders[0].rider_user_id}` : 'keep'
  })
  const [syncScheduledDate, setSyncScheduledDate] = useState<boolean>(true)
  const [reason, setReason] = useState<string>('')
  const [errorMsg, setErrorMsg] = useState<string>('')
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false)

  const riderOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = []
    if (target.assignedRider && target.assignedRider !== 'Unassigned') {
      opts.push({
        value: 'keep',
        label: `Keep Current Rider (${target.assignedRider})`,
      })
    }
    for (const r of riders) {
      opts.push({
        value: `internal:${r.rider_user_id}`,
        label: `${r.rider_name} (${r.status.toUpperCase()})`,
      })
    }
    return opts
  }, [riders, target])

  if (!isSuperAdmin) return null

  const resolvedRider = (() => {
    if (selectedRiderKey.startsWith('internal:')) {
      const id = Number(selectedRiderKey.slice('internal:'.length))
      const found = riders.find(r => Number(r.rider_user_id) === id)
      if (found) {
        return {
          riderId: Number(found.rider_user_id),
          riderName: found.rider_name,
          riderType: 'internal' as const,
        }
      }
    }
    return {
      riderId: target.assignedRiderId ?? null,
      riderName: target.assignedRider || '',
      riderType: (target.riderType === 'third_party' ? 'third_party' : 'internal') as 'internal' | 'third_party',
    }
  })()

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isSuperAdmin) return

    const validation = validateBackfillDeliveryInput({
      deliveryDate,
      deliveryTime,
      dispatchMode: resolvedRider.riderType,
      riderName: resolvedRider.riderName,
    })
    if (!validation.valid) {
      setErrorMsg(validation.error)
      return
    }

    setErrorMsg('')
    setIsSubmitting(true)
    const ok = await onSubmit({
      deliveryDate: validation.deliveryDate,
      deliveryTime: validation.deliveryTime,
      reason: reason.trim(),
      syncScheduledDate,
      riderId: resolvedRider.riderId,
      riderName: resolvedRider.riderName,
      riderType: resolvedRider.riderType,
    })
    setIsSubmitting(false)
    if (ok) {
      onClose()
    }
  }

  return (
    <Dialog
      isOpen
      onClose={() => !isSubmitting && onClose()}
      title={`${hasAssignedRider ? 'Backfill Historical Delivery' : 'Backfill Rider & Mark Delivered'} — ${target.orderRef}`}
      description="Stamp this missed delivery to an earlier date & time without affecting today's orders."
      maxWidth="md"
      zIndex="z-[60]"
      footer={
        <div className="flex items-center justify-between w-full gap-2">
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="super-admin-backfill-delivered-form"
            variant="primary"
            size="md"
            disabled={isSubmitting}
            leftIcon={<CalendarClock className="w-4 h-4" />}
          >
            {isSubmitting ? 'Updating...' : 'Confirm Historical Backfill'}
          </Button>
        </div>
      }
    >
      <form id="super-admin-backfill-delivered-form" onSubmit={handleConfirm} className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 px-3.5 py-2.5">
          <div className="min-w-0">
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">Customer</span>
            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate block">
              {target.customerName || target.orderRef}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 shrink-0 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 py-0.5 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300">
            <ShieldCheck className="w-3 h-3 text-zinc-500 dark:text-zinc-400" />
            Super Admin
          </span>
        </div>

        <DateTimePicker
          label="Historical Delivery Date & Time (WAT)"
          value={`${deliveryDate} ${deliveryTime}`}
          maxDate={today}
          required
          confirmLabel="Apply"
          onChange={(_, details) => {
            if (details?.date) setDeliveryDate(details.date)
            if (details?.time24) setDeliveryTime(details.time24)
          }}
        />

        {riderOptions.length > 0 && (
          <Select
            label="Assigned Rider"
            value={selectedRiderKey}
            onChange={(e) => setSelectedRiderKey(e.target.value)}
            onValueChange={(val) => setSelectedRiderKey(String(val))}
            options={riderOptions}
          />
        )}

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/50 px-3.5 py-2.5">
          <Toggle
            checked={syncScheduledDate}
            onCheckedChange={setSyncScheduledDate}
            label="Sync order date to backfill date"
            description="Attributes timestamps and reports strictly to the selected historical day."
          />
        </div>

        <Input
          label="Audit Note (Optional)"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Backfilled missed delivery from earlier day"
        />

        <div className="flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 px-3 py-2 text-[11px] text-zinc-600 dark:text-zinc-400">
          <CalendarClock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          <span>
            Stamps <strong className="text-zinc-900 dark:text-zinc-100">{formatLagosBackfillDisplay(deliveryDate, deliveryTime)}</strong>{' '}
            for <strong className="text-zinc-900 dark:text-zinc-100">{resolvedRider.riderName || 'Unassigned'}</strong>
          </span>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 px-3 py-2 text-xs text-[#c0201f] dark:text-red-400 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
      </form>
    </Dialog>
  )
}

export const BackfillDeliveredModal: React.FC<BackfillDeliveredModalProps> = ({
  isOpen,
  target,
  onClose,
  onSubmit,
}) => {
  const { currentAccount } = useSmokeyOps()
  // Defense-in-depth UI gate: never render DOM for non-root staff or users
  if (!isRootSuperAdmin(currentAccount) || !isOpen || !target) return null

  return (
    <BackfillDeliveredModalInner
      key={`${target.orderRef}-${target.defaultDate || ''}`}
      target={target}
      onClose={onClose}
      onSubmit={onSubmit}
    />
  )
}

export default BackfillDeliveredModal
