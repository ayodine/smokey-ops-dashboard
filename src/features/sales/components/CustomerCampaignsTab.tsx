import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  History,
  Mail,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { DateRangePicker, type DateRange } from '@/components/ui/DateRangePicker'
import { supabase } from '@/lib/supabase'
import { cn, formatNaira } from '@/lib/utils'
import { useSmokeyOps } from '@/context/SmokeyOpsContext'
import {
  AUDIENCE_OPTIONS,
  DEFAULT_CAMPAIGN_BODY,
  RESEND_AUDIENCE_CAP,
  formatAudienceLabel,
  isFailed,
  isPending,
  isSent,
  splitRegularBatch,
} from '@/lib/customerCampaigns'

interface AudienceCustomer {
  agg_id: string
  agg_name: string | null
  agg_email: string | null
  agg_phone: string | null
  agg_orders: number
  agg_total_spent: number
  agg_last_order: string | null
}

interface EmailCampaignRow {
  id: string
  name: string
  subject: string
  body: string
  audience: string
  recipient_count: number
  sent_count: number
  failed_count: number
  status: string
  created_at: string
}

interface CampaignLogRow {
  id?: string
  campaign_id: string
  email: string
  name: string | null
  status: string
  error: string | null
  created_at?: string
}

interface ProgressState {
  title: string
  sent: number
  failed: number
  total: number
}

export interface CustomerCampaignsTabProps {
  canManage: boolean
  initialAudience?: string
}

const ROLLING_SEGMENTS = new Set(['inactive_30', 'inactive_60', 'slipped_90', 'top_20_monthly'])
const GMAIL_CHUNK_SIZE = 15

async function fetchFullAudience(
  audience: string,
  startIso: string | null,
  endIso: string | null,
): Promise<AudienceCustomer[]> {
  const allData: AudienceCustomer[] = []
  let from = 0
  const step = 1000

  while (true) {
    const { data, error } = await supabase
      .rpc('get_campaign_audience', {
        p_audience: audience,
        p_start: startIso,
        p_end: endIso,
      })
      .range(from, from + step - 1)

    if (error) throw error
    const rows = (data as AudienceCustomer[]) || []
    allData.push(...rows)
    if (rows.length < step) break
    from += step
  }

  return allData
}

function renderCampaignStatusBadge(status?: string | null) {
  const s = (status || '').toLowerCase()
  if (s === 'sent') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-700 border border-emerald-500/25 dark:text-emerald-300">
        <CheckCircle2 className="w-3 h-3" />
        Sent
      </span>
    )
  }
  if (s === 'sending') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-500/10 text-blue-700 border border-blue-500/25 dark:text-blue-300">
        <Clock className="w-3 h-3 animate-spin" />
        Sending
      </span>
    )
  }
  if (s === 'partial') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/10 text-amber-700 border border-amber-500/25 dark:text-amber-300">
        <AlertTriangle className="w-3 h-3" />
        Partial
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-500/10 text-red-700 border border-red-500/25 dark:text-red-300">
      <XCircle className="w-3 h-3" />
      Failed
    </span>
  )
}

export const CustomerCampaignsTab: React.FC<CustomerCampaignsTabProps> = ({
  canManage,
  initialAudience = 'all',
}) => {
  const { showToast } = useSmokeyOps()

  const [name, setName] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState(DEFAULT_CAMPAIGN_BODY)
  const [audience, setAudience] = useState(initialAudience)
  const [dateRange, setDateRange] = useState<DateRange>({ start: null, end: null, presetKey: 'all' })

  const [audienceLoading, setAudienceLoading] = useState(false)
  const [rawAudience, setRawAudience] = useState<AudienceCustomer[]>([])
  const [excludedIds, setExcludedIds] = useState<Set<string>>(() => new Set())
  const [recipientSearch, setRecipientSearch] = useState('')
  const [showRecipientModal, setShowRecipientModal] = useState(false)

  const [editingRecipient, setEditingRecipient] = useState<AudienceCustomer | null>(null)
  const [editedEmailValue, setEditedEmailValue] = useState('')
  const [savingEmailEdit, setSavingEmailEdit] = useState(false)

  const [testEmail, setTestEmail] = useState('')
  const [sendingTest, setSendingTest] = useState(false)
  const [sendingCampaign, setSendingCampaign] = useState(false)
  const [showConfirmSend, setShowConfirmSend] = useState(false)
  const [progress, setProgress] = useState<ProgressState | null>(null)

  const [campaigns, setCampaigns] = useState<EmailCampaignRow[]>([])
  const [campaignsLoading, setCampaignsLoading] = useState(false)
  const [detailCampaign, setDetailCampaign] = useState<EmailCampaignRow | null>(null)
  const [campaignLogs, setCampaignLogs] = useState<CampaignLogRow[]>([])
  const [logsLoading, setLogsLoading] = useState(false)
  const [retryConfirmCampaign, setRetryConfirmCampaign] = useState<{
    campaign: EmailCampaignRow
    logsToRetry: CampaignLogRow[]
  } | null>(null)

  const refreshCampaigns = useCallback(async () => {
    setCampaignsLoading(true)
    try {
      const { data, error } = await supabase
        .from('email_campaigns')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50)

      if (error) throw error
      setCampaigns((data as EmailCampaignRow[]) || [])
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load campaign history'
      showToast(msg, 'error', 'Campaign History')
    } finally {
      setCampaignsLoading(false)
    }
  }, [showToast])

  const loadAudiencePreview = useCallback(
    async (nextAudience: string, nextRange: DateRange) => {
      setAudienceLoading(true)
      try {
        const startIso = nextRange.start ? nextRange.start.toISOString() : null
        const endIso = nextRange.end ? nextRange.end.toISOString() : null
        const rows = await fetchFullAudience(nextAudience, startIso, endIso)
        setRawAudience(rows.filter((r) => Boolean(r.agg_email && r.agg_email.trim())))
        setExcludedIds(new Set())
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to resolve audience segment'
        showToast(msg, 'error', 'Audience Preview')
      } finally {
        setAudienceLoading(false)
      }
    },
    [showToast],
  )

  useEffect(() => {
    let active = true
    const init = async () => {
      await Promise.resolve()
      if (!active) return
      await Promise.all([
        refreshCampaigns(),
        loadAudiencePreview(audience, dateRange),
      ])
    }
    void init()
    return () => {
      active = false
    }
  }, [audience, dateRange, loadAudiencePreview, refreshCampaigns])

  const activeRecipients = useMemo(() => {
    const seen = new Set<string>()
    const result: AudienceCustomer[] = []
    for (const row of rawAudience) {
      if (excludedIds.has(row.agg_id)) continue
      const emailKey = (row.agg_email || '').trim().toLowerCase()
      if (!emailKey || seen.has(emailKey)) continue
      seen.add(emailKey)
      result.push(row)
    }
    return result
  }, [rawAudience, excludedIds])

  const filteredModalRecipients = useMemo(() => {
    const q = recipientSearch.trim().toLowerCase()
    if (!q) return rawAudience
    return rawAudience.filter(
      (r) =>
        (r.agg_name || '').toLowerCase().includes(q) ||
        (r.agg_email || '').toLowerCase().includes(q) ||
        (r.agg_phone || '').toLowerCase().includes(q),
    )
  }, [rawAudience, recipientSearch])

  const regularSplit = useMemo(() => {
    if (audience !== 'regular') return null
    return splitRegularBatch(activeRecipients)
  }, [audience, activeRecipients])

  const toggleExcludeRecipient = (aggId: string) => {
    setExcludedIds((prev) => {
      const next = new Set(prev)
      if (next.has(aggId)) next.delete(aggId)
      else next.add(aggId)
      return next
    })
  }

  const handleSaveEditedEmail = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingRecipient) return
    const nextEmail = editedEmailValue.trim()
    if (!nextEmail) {
      showToast('Email cannot be empty.', 'error', 'Invalid Email')
      return
    }

    setSavingEmailEdit(true)
    try {
      const oldEmail = (editingRecipient.agg_email || '').trim()
      const phone = (editingRecipient.agg_phone || '').trim()

      if (phone) {
        const { error } = await supabase
          .from('orders')
          .update({ customer_email: nextEmail })
          .eq('customer_phone', phone)
        if (error) throw error
      } else if (oldEmail) {
        const { error } = await supabase
          .from('orders')
          .update({ customer_email: nextEmail })
          .eq('customer_email', oldEmail)
        if (error) throw error
      }

      setRawAudience((prev) =>
        prev.map((row) =>
          row.agg_id === editingRecipient.agg_id ? { ...row, agg_email: nextEmail } : row,
        ),
      )
      setEditingRecipient(null)
      showToast('Updated customer email on order history.', 'success', 'Email Corrected')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update customer email'
      showToast(msg, 'error', 'Update Failed')
    } finally {
      setSavingEmailEdit(false)
    }
  }

  const handleSendTest = async () => {
    if (!canManage) {
      showToast('You do not have permission to send test emails.', 'error', 'Permission Denied')
      return
    }
    const target = testEmail.trim()
    if (!target || !subject.trim() || !body.trim()) {
      showToast('Enter a test email, subject, and message body.', 'error', 'Missing Fields')
      return
    }

    setSendingTest(true)
    try {
      const { data, error } = await supabase.functions.invoke('send-campaign', {
        body: {
          subject: `[TEST] ${subject.trim()}`,
          body: body.trim(),
          recipients: [{ email: target, name: 'Test Reviewer' }],
        },
      })
      if (error) throw error
      if (data?.failed && !data?.sent) {
        throw new Error('Test send failed via provider')
      }
      showToast(`Test email sent to ${target}`, 'success', 'Test Sent')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Test delivery failed'
      showToast(msg, 'error', 'Test Email Failed')
    } finally {
      setSendingTest(false)
    }
  }

  const runChunkedGmailDelivery = async (
    campaignId: string,
    campaignSubject: string,
    campaignBody: string,
    recipients: Array<{ email: string; name: string }>,
    titlePrefix: string,
    retryFlag = false,
  ) => {
    let chunkSent = 0
    let chunkFailed = 0

    for (let i = 0; i < recipients.length; i += GMAIL_CHUNK_SIZE) {
      const chunk = recipients.slice(i, i + GMAIL_CHUNK_SIZE)

      const { data: chunkRes, error: invokeErr } = await supabase.functions.invoke('send-campaign', {
        body: {
          subject: campaignSubject,
          body: campaignBody,
          recipients: chunk,
          campaign_id: campaignId,
          ...(retryFlag ? { retry: true } : {}),
        },
      })

      if (invokeErr) {
        chunkFailed += chunk.length
        const emailsInChunk = chunk.map((r) => r.email.trim())
        await supabase
          .from('campaign_logs')
          .update({
            status: 'failed',
            error: invokeErr.message || 'SMTP Connection Timeout or Rate Limit exceeded',
          })
          .eq('campaign_id', campaignId)
          .in('email', emailsInChunk)
      } else {
        chunkSent += Number(chunkRes?.sent || 0)
        chunkFailed += Number(chunkRes?.failed || 0)
      }

      const batchNum = Math.floor(i / GMAIL_CHUNK_SIZE) + 1
      const totalBatches = Math.ceil(recipients.length / GMAIL_CHUNK_SIZE)
      setProgress({
        title: `${titlePrefix} (Batch ${batchNum} of ${totalBatches})…`,
        sent: chunkSent,
        failed: chunkFailed,
        total: recipients.length,
      })

      const { data: logs } = await supabase
        .from('campaign_logs')
        .select('*')
        .eq('campaign_id', campaignId)

      const typedLogs = (logs as CampaignLogRow[]) || []
      const actualSent = typedLogs.filter((l) => isSent(l.status)).length
      const actualFailed = typedLogs.filter((l) => isFailed(l.status, l.error)).length
      const pendingCount = typedLogs.filter((l) => isPending(l.status, l.error)).length

      const isFinished = i + GMAIL_CHUNK_SIZE >= recipients.length
      let currentStatus = 'sending'
      if (isFinished) {
        currentStatus =
          pendingCount > 0 ? 'partial' : actualFailed > 0 ? (actualSent > 0 ? 'partial' : 'failed') : 'sent'
      }

      await supabase
        .from('email_campaigns')
        .update({
          sent_count: actualSent,
          failed_count: actualFailed,
          status: currentStatus,
        })
        .eq('id', campaignId)

      setDetailCampaign((prev) =>
        prev && prev.id === campaignId
          ? { ...prev, sent_count: actualSent, failed_count: actualFailed, status: currentStatus }
          : prev,
      )
      if (typedLogs.length > 0) {
        setCampaignLogs(typedLogs)
      }

      if (!isFinished) {
        await new Promise((resolve) => setTimeout(resolve, 1500))
      }
    }
  }

  const handleConfirmSendCampaign = async () => {
    if (!canManage) return
    setShowConfirmSend(false)
    setSendingCampaign(true)

    const recipients = activeRecipients.map((r) => ({
      email: (r.agg_email || '').trim(),
      name: (r.agg_name || 'Customer').trim(),
    }))

    let campaignId: string | null = null
    try {
      const { data: inserted, error: createErr } = await supabase
        .from('email_campaigns')
        .insert({
          name: name.trim(),
          subject: subject.trim(),
          body: body.trim(),
          audience,
          recipient_count: recipients.length,
          sent_count: 0,
          failed_count: 0,
          status: 'sending',
        })
        .select()
        .single()

      if (createErr || !inserted) throw createErr || new Error('Could not create campaign record')
      const createdCampaign = inserted as EmailCampaignRow
      campaignId = createdCampaign.id

      for (let i = 0; i < recipients.length; i += 100) {
        const batch = recipients.slice(i, i + 100).map((r) => ({
          campaign_id: campaignId,
          email: r.email,
          name: r.name || null,
          status: 'failed',
          error: 'Pending execution',
        }))
        const { error: logInsertErr } = await supabase.from('campaign_logs').insert(batch)
        if (logInsertErr) throw logInsertErr
      }

      if (audience === 'regular') {
        const { resendRecipients, gmailRecipients } = splitRegularBatch(recipients)
        setProgress({
          title: `Sending Resend Broadcast (${resendRecipients.length})…`,
          sent: 0,
          failed: 0,
          total: recipients.length,
        })

        const { data: broadcastData, error: broadcastErr } = await supabase.functions.invoke('send-broadcast', {
          body: {
            subject: subject.trim(),
            body: body.trim(),
            recipients: resendRecipients,
            campaign_id: campaignId,
          },
        })
        if (broadcastErr) throw broadcastErr

        if (gmailRecipients.length > 0) {
          await runChunkedGmailDelivery(
            campaignId,
            subject.trim(),
            body.trim(),
            gmailRecipients,
            'Sending Gmail overflow',
            false,
          )
        } else {
          const sentCount = Number(broadcastData?.queued ?? resendRecipients.length)
          await supabase
            .from('email_campaigns')
            .update({
              sent_count: sentCount,
              failed_count: 0,
              status: 'sent',
            })
            .eq('id', campaignId)
        }
      } else {
        setProgress({
          title: 'Starting chunked campaign delivery…',
          sent: 0,
          failed: 0,
          total: recipients.length,
        })
        await runChunkedGmailDelivery(
          campaignId,
          subject.trim(),
          body.trim(),
          recipients,
          'Delivering campaign',
          false,
        )
      }

      showToast(
        `Campaign "${name.trim()}" finished processing for ${recipients.length} recipients.`,
        'success',
        'Campaign Dispatched',
      )
      setName('')
      setSubject('')
      await refreshCampaigns()
    } catch (err) {
      if (campaignId) {
        await supabase.from('email_campaigns').update({ status: 'failed' }).eq('id', campaignId)
      }
      const msg = err instanceof Error ? err.message : 'Campaign dispatch failed'
      showToast(msg, 'error', 'Campaign Error')
      await refreshCampaigns()
    } finally {
      setSendingCampaign(false)
      setProgress(null)
    }
  }

  const openCampaignLogs = async (campaign: EmailCampaignRow) => {
    setDetailCampaign(campaign)
    setLogsLoading(true)
    try {
      const { data, error } = await supabase
        .from('campaign_logs')
        .select('*')
        .eq('campaign_id', campaign.id)
        .order('created_at', { ascending: false })
        .limit(1000)

      if (error) throw error
      setCampaignLogs((data as CampaignLogRow[]) || [])
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load campaign logs'
      showToast(msg, 'error', 'Campaign Logs')
    } finally {
      setLogsLoading(false)
    }
  }

  const prepareRetryFailed = async (campaign: EmailCampaignRow) => {
    if (!canManage) {
      showToast('Permission required to retry campaigns.', 'error', 'Permission Denied')
      return
    }
    try {
      const { data, error } = await supabase
        .from('campaign_logs')
        .select('*')
        .eq('campaign_id', campaign.id)
        .eq('status', 'failed')

      if (error) throw error
      let toRetry = (data as CampaignLogRow[]) || []

      if (toRetry.length === 0) {
        const { count } = await supabase
          .from('campaign_logs')
          .select('*', { count: 'exact', head: true })
          .eq('campaign_id', campaign.id)

        if (!count) {
          const rows = await fetchFullAudience(campaign.audience, null, null)
          const seen = new Set<string>()
          const unique: Array<{ email: string; name: string }> = []
          for (const item of rows) {
            const em = (item.agg_email || '').trim()
            if (!em) continue
            const k = em.toLowerCase()
            if (seen.has(k)) continue
            seen.add(k)
            unique.push({ email: em, name: item.agg_name || '' })
          }
          if (unique.length > 0) {
            for (let i = 0; i < unique.length; i += 100) {
              const batch = unique.slice(i, i + 100).map((r) => ({
                campaign_id: campaign.id,
                email: r.email,
                name: r.name || null,
                status: 'failed',
                error: 'Pending execution',
              }))
              await supabase.from('campaign_logs').insert(batch)
            }
            toRetry = unique.map((r) => ({
              campaign_id: campaign.id,
              email: r.email,
              name: r.name || null,
              status: 'failed',
              error: 'Pending execution',
            }))
          }
        }
      }

      if (toRetry.length === 0) {
        showToast('No undelivered recipients found for this campaign.', 'info', 'All Delivered')
        return
      }

      setRetryConfirmCampaign({ campaign, logsToRetry: toRetry })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to prepare retry batch'
      showToast(msg, 'error', 'Retry Preparation Error')
    }
  }

  const executeRetryConfirmed = async () => {
    if (!retryConfirmCampaign) return
    const { campaign, logsToRetry } = retryConfirmCampaign
    setRetryConfirmCampaign(null)
    setSendingCampaign(true)

    try {
      await supabase.from('email_campaigns').update({ status: 'sending' }).eq('id', campaign.id)
      const emailsToReset = logsToRetry.map((l) => l.email.trim())
      await supabase
        .from('campaign_logs')
        .update({ status: 'failed', error: 'Pending execution' })
        .eq('campaign_id', campaign.id)
        .in('email', emailsToReset)

      const recipients = logsToRetry.map((l) => ({ email: l.email, name: l.name || '' }))
      setProgress({
        title: `Retrying ${recipients.length} undelivered recipients…`,
        sent: 0,
        failed: 0,
        total: recipients.length,
      })

      await runChunkedGmailDelivery(
        campaign.id,
        campaign.subject,
        campaign.body,
        recipients,
        'Retrying undelivered emails',
        true,
      )
      showToast('Retry batch completed.', 'success', 'Campaign Retry Complete')
      await refreshCampaigns()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Retry failed'
      showToast(msg, 'error', 'Retry Failed')
      await refreshCampaigns()
    } finally {
      setSendingCampaign(false)
      setProgress(null)
    }
  }

  const canSend =
    canManage &&
    !sendingCampaign &&
    Boolean(name.trim() && subject.trim() && body.trim() && activeRecipients.length > 0)

  return (
    <div className="space-y-6">
      {!canManage && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
          You have view access to Email Campaigns. Editing or sending requires the{' '}
          <strong>Manage Customers & Email Campaigns</strong> permission.
        </div>
      )}

      {progress && (
        <div className="rounded-xl border border-[#c0201f]/30 bg-[#c0201f]/5 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-kumo-default">
            <span>{progress.title}</span>
            <span>
              {progress.sent} sent / {progress.failed} failed / {progress.total} total
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-kumo-fill overflow-hidden">
            <div
              className="h-full bg-[#c0201f] transition-all duration-300"
              style={{
                width: `${progress.total > 0 ? Math.min(100, Math.round(((progress.sent + progress.failed) / progress.total) * 100)) : 0}%`,
              }}
            />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left: Compose Campaign */}
        <div className="xl:col-span-7 rounded-xl border border-kumo-line bg-kumo-base p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-kumo-line">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#c0201f]" />
              <h2 className="text-sm font-bold text-kumo-default">Compose Email Campaign</h2>
            </div>
            <span className="text-xs text-kumo-subtle">
              {audienceLoading ? 'Resolving segment…' : `${activeRecipients.length.toLocaleString()} recipients ready`}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Campaign Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Weekend Suya Drop"
              disabled={!canManage || sendingCampaign}
              required
            />
            <Input
              label="Email Subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Fresh off the grill this weekend!"
              disabled={!canManage || sendingCampaign}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <Select
              label="Audience Segment"
              searchable
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              disabled={sendingCampaign}
              options={AUDIENCE_OPTIONS.map((opt) => ({
                value: opt.id,
                label: opt.label,
                description: opt.desc,
              }))}
            />
            <div className="space-y-1.5">
              <label className="block text-[12px] font-semibold text-kumo-strong leading-4">
                Order Date Filter {ROLLING_SEGMENTS.has(audience) ? '(Not used for rolling segment)' : '(Optional)'}
              </label>
              <DateRangePicker
                value={dateRange}
                onChange={setDateRange}
                align="left"
              />
            </div>
          </div>

          {/* Audience Preview Bar */}
          <div className="rounded-lg border border-kumo-line bg-kumo-canvas p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-kumo-default">
                <Users className="w-3.5 h-3.5 text-[#c0201f]" />
                <span>
                  {audienceLoading
                    ? 'Calculating reachable customers…'
                    : `${activeRecipients.length.toLocaleString()} reachable customer${activeRecipients.length === 1 ? '' : 's'}`}
                </span>
                {excludedIds.size > 0 && (
                  <span className="text-[11px] text-amber-600 dark:text-amber-400 font-normal">
                    ({excludedIds.size} excluded)
                  </span>
                )}
              </div>
              {regularSplit ? (
                <p className="text-[11px] text-kumo-subtle">
                  Hybrid routing: up to {RESEND_AUDIENCE_CAP.toLocaleString()} via Resend Broadcast ({regularSplit.resendRecipients.length}), remaining via Gmail batches ({regularSplit.gmailRecipients.length}).
                </p>
              ) : (
                <p className="text-[11px] text-kumo-subtle">
                  Sent in safe batches of {GMAIL_CHUNK_SIZE} recipients with per-recipient delivery logging.
                </p>
              )}
            </div>

            <Button
              type="button"
              variant="secondary"
              size="xs"
              leftIcon={<Eye className="w-3.5 h-3.5" />}
              onClick={() => setShowRecipientModal(true)}
              disabled={audienceLoading || rawAudience.length === 0}
            >
              Inspect & Edit List ({rawAudience.length})
            </Button>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-[12px] font-semibold text-kumo-strong">Message Body</label>
              <span className="inline-flex items-center gap-1 text-[11px] text-kumo-subtle">
                <Sparkles className="w-3 h-3 text-[#c0201f]" />
                Use {'{{name}}'} to personalize each greeting
              </span>
            </div>
            <textarea
              rows={9}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              disabled={!canManage || sendingCampaign}
              className="w-full rounded-lg border border-kumo-line bg-kumo-base px-3 py-2.5 text-sm text-kumo-default placeholder:text-kumo-subtle focus:outline-none focus:ring-2 focus:ring-[#c0201f]/40 disabled:opacity-60"
            />
          </div>

          {/* Test Send + Primary Dispatch */}
          <div className="pt-3 border-t border-kumo-line flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="flex items-end gap-2 flex-1 max-w-sm">
              <Input
                label="Send Test Preview"
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="you@smokeyhutdelight.com"
                disabled={!canManage || sendingTest}
              />
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={handleSendTest}
                isLoading={sendingTest}
                disabled={!canManage || sendingTest}
              >
                Send Test
              </Button>
            </div>

            <Button
              type="button"
              variant="primary"
              size="md"
              disabled={!canSend}
              isLoading={sendingCampaign}
              leftIcon={<Send className="w-4 h-4" />}
              onClick={() => setShowConfirmSend(true)}
            >
              Send Campaign ({activeRecipients.length.toLocaleString()})
            </Button>
          </div>
        </div>

        {/* Right: Campaign History */}
        <div className="xl:col-span-5 rounded-xl border border-kumo-line bg-kumo-base p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-kumo-line">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#c0201f]" />
              <h2 className="text-sm font-bold text-kumo-default">Campaign History</h2>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              isLoading={campaignsLoading}
              leftIcon={<RefreshCw className="w-3 h-3" />}
              onClick={() => void refreshCampaigns()}
            >
              Refresh
            </Button>
          </div>

          <div className="mt-3 space-y-2.5 max-h-[600px] overflow-y-auto pr-1 flex-1">
            {campaignsLoading && campaigns.length === 0 ? (
              <div className="py-12 text-center text-xs text-kumo-subtle">Loading past campaigns…</div>
            ) : campaigns.length === 0 ? (
              <div className="py-12 text-center rounded-xl border border-dashed border-kumo-line">
                <Mail className="w-8 h-8 text-kumo-subtle mx-auto mb-2 opacity-40" />
                <p className="text-sm font-medium text-kumo-default">No campaigns sent yet</p>
                <p className="text-xs text-kumo-subtle mt-1">
                  Dispatched campaigns and per-recipient delivery logs will appear here.
                </p>
              </div>
            ) : (
              campaigns.map((camp) => {
                const undeliveredCount = Math.max(0, (camp.recipient_count || 0) - (camp.sent_count || 0))
                return (
                  <div
                    key={camp.id}
                    className="rounded-lg border border-kumo-line bg-kumo-canvas p-3.5 space-y-2 hover:border-kumo-strong/30 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-kumo-default truncate">{camp.name}</div>
                        <div className="text-xs text-kumo-subtle truncate">{camp.subject}</div>
                      </div>
                      {renderCampaignStatusBadge(camp.status)}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-kumo-subtle">
                      <span className="px-1.5 py-0.5 rounded bg-kumo-fill font-medium text-kumo-default">
                        {formatAudienceLabel(camp.audience)}
                      </span>
                      <span>
                        {camp.sent_count || 0}/{camp.recipient_count || 0} delivered
                      </span>
                      {(camp.failed_count || 0) > 0 && (
                        <span className="text-red-600 dark:text-red-400 font-medium">
                          {camp.failed_count} failed
                        </span>
                      )}
                      <span>
                        {new Date(camp.created_at).toLocaleDateString('en-NG', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </span>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <Button
                        type="button"
                        variant="secondary"
                        size="xs"
                        leftIcon={<Eye className="w-3 h-3" />}
                        onClick={() => void openCampaignLogs(camp)}
                      >
                        View Logs
                      </Button>
                      {undeliveredCount > 0 && canManage && (
                        <Button
                          type="button"
                          variant="primary"
                          size="xs"
                          disabled={sendingCampaign}
                          leftIcon={<Send className="w-3 h-3" />}
                          onClick={() => void prepareRetryFailed(camp)}
                        >
                          Retry ({undeliveredCount})
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      </div>

      {/* Inspect / Exclude / Edit Recipients Modal */}
      <Dialog
        isOpen={showRecipientModal}
        onClose={() => setShowRecipientModal(false)}
        title={`Audience Preview — ${formatAudienceLabel(audience)}`}
        description="Search recipients, exclude individuals from this send, or fix misspelled email addresses."
        maxWidth="4xl"
      >
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="w-full sm:max-w-xs">
              <Input
                value={recipientSearch}
                onChange={(e) => setRecipientSearch(e.target.value)}
                placeholder="Search name, email, or phone…"
                leftIcon={<Search className="w-3.5 h-3.5" />}
              />
            </div>
            <div className="text-xs text-kumo-subtle">
              Selected: <strong className="text-kumo-default">{activeRecipients.length}</strong> / {rawAudience.length}
            </div>
          </div>

          <div className="max-h-[420px] overflow-y-auto rounded-lg border border-kumo-line">
            <table className="w-full text-left text-xs">
              <thead className="bg-kumo-canvas border-b border-kumo-line text-kumo-subtle uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="px-3 py-2">Customer</th>
                  <th className="px-3 py-2">Email</th>
                  <th className="px-3 py-2 text-right">Orders</th>
                  <th className="px-3 py-2 text-right">Spent</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-kumo-line">
                {filteredModalRecipients.slice(0, 250).map((row) => {
                  const isExcluded = excludedIds.has(row.agg_id)
                  return (
                    <tr
                      key={row.agg_id}
                      className={cn(isExcluded ? 'opacity-45 bg-kumo-canvas/50' : 'hover:bg-kumo-canvas/60')}
                    >
                      <td className="px-3 py-2 font-medium text-kumo-default">
                        {row.agg_name || 'Guest Customer'}
                      </td>
                      <td className="px-3 py-2 font-mono text-kumo-subtle">{row.agg_email}</td>
                      <td className="px-3 py-2 text-right">{row.agg_orders}</td>
                      <td className="px-3 py-2 text-right font-medium">{formatNaira(row.agg_total_spent || 0)}</td>
                      <td className="px-3 py-2 text-right space-x-1">
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRecipient(row)
                                setEditedEmailValue(row.agg_email || '')
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-kumo-default hover:bg-kumo-fill"
                            >
                              <Edit3 className="w-3 h-3" />
                              Fix Email
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleExcludeRecipient(row.agg_id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-kumo-subtle hover:bg-kumo-fill"
                            >
                              <Trash2 className="w-3 h-3" />
                              {isExcluded ? 'Include' : 'Exclude'}
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {filteredModalRecipients.length > 250 && (
            <p className="text-[11px] text-kumo-subtle">
              Showing first 250 matches of {filteredModalRecipients.length}. All active matches will receive the campaign.
            </p>
          )}
        </div>
      </Dialog>

      {/* Edit Recipient Email Sub-dialog */}
      <Dialog
        isOpen={Boolean(editingRecipient)}
        onClose={() => setEditingRecipient(null)}
        title="Correct Customer Email"
        description="Updates historical order records for this customer so future campaigns deliver cleanly."
        maxWidth="md"
      >
        <form onSubmit={handleSaveEditedEmail} className="space-y-4">
          <Input
            label="Corrected Email Address"
            type="email"
            value={editedEmailValue}
            onChange={(e) => setEditedEmailValue(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setEditingRecipient(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={savingEmailEdit}>
              Save Email
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Confirm Send Campaign Dialog */}
      <Dialog
        isOpen={showConfirmSend}
        onClose={() => setShowConfirmSend(false)}
        title="Confirm Campaign Dispatch"
        description={`Send "${subject.trim()}" to ${activeRecipients.length.toLocaleString()} recipient${activeRecipients.length === 1 ? '' : 's'}?`}
        maxWidth="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setShowConfirmSend(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<Send className="w-3.5 h-3.5" />}
              onClick={() => void handleConfirmSendCampaign()}
            >
              Send Now
            </Button>
          </div>
        }
      >
        <div className="text-xs text-kumo-subtle space-y-2">
          <p>
            <strong>Segment:</strong> {formatAudienceLabel(audience)}
          </p>
          <p>
            <strong>Recipients:</strong> {activeRecipients.length.toLocaleString()}
          </p>
        </div>
      </Dialog>

      {/* Confirm Retry Dialog */}
      <Dialog
        isOpen={Boolean(retryConfirmCampaign)}
        onClose={() => setRetryConfirmCampaign(null)}
        title="Retry Failed & Remaining Recipients"
        description={
          retryConfirmCampaign
            ? `Retry "${retryConfirmCampaign.campaign.name}" for ${retryConfirmCampaign.logsToRetry.length} undelivered recipient${retryConfirmCampaign.logsToRetry.length === 1 ? '' : 's'}?`
            : ''
        }
        maxWidth="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setRetryConfirmCampaign(null)}>
              Cancel
            </Button>
            <Button type="button" variant="primary" size="sm" onClick={() => void executeRetryConfirmed()}>
              Retry Now
            </Button>
          </div>
        }
      >
        <p className="text-xs text-kumo-subtle">
          Each pending or failed recipient will be re-queued in batches of {GMAIL_CHUNK_SIZE} through `send-campaign`.
        </p>
      </Dialog>

      {/* Campaign Log Detail Modal */}
      <Dialog
        isOpen={Boolean(detailCampaign)}
        onClose={() => setDetailCampaign(null)}
        title={detailCampaign ? detailCampaign.name : 'Campaign Logs'}
        description={detailCampaign?.subject}
        maxWidth="4xl"
      >
        {detailCampaign && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-kumo-line bg-kumo-canvas p-3">
              <div className="flex flex-wrap items-center gap-5 text-xs">
                <div>
                  <div className="text-kumo-subtle uppercase text-[10px] font-bold">Total</div>
                  <div className="font-bold text-sm text-kumo-default">{detailCampaign.recipient_count ?? 0}</div>
                </div>
                <div>
                  <div className="text-kumo-subtle uppercase text-[10px] font-bold">Delivered</div>
                  <div className="font-bold text-sm text-emerald-600 dark:text-emerald-400">
                    {detailCampaign.sent_count ?? 0}
                  </div>
                </div>
                <div>
                  <div className="text-kumo-subtle uppercase text-[10px] font-bold">Failed</div>
                  <div className="font-bold text-sm text-red-600 dark:text-red-400">
                    {detailCampaign.failed_count ?? 0}
                  </div>
                </div>
                <div>
                  <div className="text-kumo-subtle uppercase text-[10px] font-bold">Remaining</div>
                  <div className="font-bold text-sm text-kumo-default">
                    {Math.max(
                      0,
                      (detailCampaign.recipient_count || 0) -
                        ((detailCampaign.sent_count || 0) + (detailCampaign.failed_count || 0)),
                    )}
                  </div>
                </div>
              </div>

              {Math.max(0, (detailCampaign.recipient_count || 0) - (detailCampaign.sent_count || 0)) > 0 &&
                canManage && (
                  <Button
                    type="button"
                    variant="primary"
                    size="xs"
                    disabled={sendingCampaign || logsLoading}
                    leftIcon={<Send className="w-3 h-3" />}
                    onClick={() => void prepareRetryFailed(detailCampaign)}
                  >
                    Retry Undelivered
                  </Button>
                )}
            </div>

            <div className="max-h-[380px] overflow-y-auto rounded-lg border border-kumo-line">
              {logsLoading ? (
                <div className="py-12 text-center text-xs text-kumo-subtle">Loading recipient logs…</div>
              ) : campaignLogs.length === 0 ? (
                <div className="py-12 text-center text-xs text-kumo-subtle">
                  No per-recipient logs recorded for this campaign yet.
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-kumo-canvas border-b border-kumo-line text-kumo-subtle uppercase text-[11px]">
                    <tr>
                      <th className="px-3 py-2">Email</th>
                      <th className="px-3 py-2">Name</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Error / Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-kumo-line">
                    {campaignLogs.map((log, idx) => {
                      const sent = isSent(log.status)
                      const pending = isPending(log.status, log.error)
                      return (
                        <tr key={log.id || `${log.email}-${idx}`}>
                          <td className="px-3 py-2 font-mono">{log.email}</td>
                          <td className="px-3 py-2">{log.name || '—'}</td>
                          <td className="px-3 py-2">
                            {sent ? (
                              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Sent</span>
                            ) : pending ? (
                              <span className="text-amber-600 dark:text-amber-400 font-semibold">Pending</span>
                            ) : (
                              <span className="text-red-600 dark:text-red-400 font-semibold">Failed</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-kumo-subtle">
                            {pending ? 'Not attempted (Timeout / Interrupted)' : log.error || '—'}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </Dialog>
    </div>
  )
}
