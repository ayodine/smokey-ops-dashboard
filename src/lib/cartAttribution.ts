/**
 * Cart Session Attribution & Traffic Source Parser
 * Matches attribution tracking from Smokey-React for full fidelity.
 */

export interface ParsedAttribution {
  source: string
  platform: string
  isAd: boolean
  badgeText: string
  color: string
  bg: string
  border: string
  campaign?: string | null
  medium?: string | null
  content?: string | null
  term?: string | null
  clickId?: string | null
  referrer?: string | null
  url?: string | null
  raw?: string
}

export function parseCartSessionAttribution(session: any = {}): ParsedAttribution {
  const meta = session?.metadata || {}
  const attr = meta.attribution || {}
  const ref = meta.referrer || ''
  const url = meta.url || ''

  let trafficSource = attr.traffic_source || ''
  let channel = attr.channel || ''
  let isAd = attr.is_ad ?? false
  const campaign = attr.utm_campaign || null
  const medium = attr.utm_medium || null
  const content = attr.utm_content || null
  const term = attr.utm_term || null
  const clickId = attr.ad_click_id || null

  // Fallback 1: Infer from referrer if trafficSource is not set
  if (!trafficSource && ref) {
    const refLower = String(ref).toLowerCase()
    if (refLower.includes('snapchat')) {
      trafficSource = 'Snapchat Ad'
      channel = 'Snapchat'
      isAd = true
    } else if (refLower.includes('instagram')) {
      trafficSource = 'Instagram'
      channel = 'Instagram'
    } else if (refLower.includes('facebook')) {
      trafficSource = 'Facebook'
      channel = 'Facebook'
    } else if (refLower.includes('google.')) {
      trafficSource = 'Google Search'
      channel = 'Google'
    } else if (refLower.includes('tiktok')) {
      trafficSource = 'TikTok'
      channel = 'TikTok'
    } else if (refLower.includes('t.co') || refLower.includes('twitter')) {
      trafficSource = 'Twitter / X'
      channel = 'Twitter / X'
    }
  }

  // Fallback 2: Check any raw string in metadata
  if (!trafficSource) {
    const metaStr = JSON.stringify(meta).toLowerCase()
    if (metaStr.includes('snapchat') || metaStr.includes('sccid')) {
      trafficSource = 'Snapchat Ad'
      channel = 'Snapchat'
      isAd = true
    } else if (
      metaStr.includes('whatsapp') ||
      metaStr.includes('l.wl.co') ||
      metaStr.includes('wl.co') ||
      metaStr.includes('wa.link')
    ) {
      trafficSource = 'WhatsApp'
      channel = 'WhatsApp'
    } else if (metaStr.includes('instagram')) {
      trafficSource = 'Instagram'
      channel = 'Instagram'
    } else if (metaStr.includes('facebook') || metaStr.includes('fbclid')) {
      trafficSource = 'Facebook'
      channel = 'Facebook'
    }
  }

  if (!trafficSource) {
    trafficSource = 'Direct'
    channel = 'Direct'
  }

  const sLower = trafficSource.toLowerCase()

  // Snapchat
  if (sLower.includes('snap')) {
    return {
      source: 'Snapchat Ad',
      platform: 'Snapchat',
      isAd: true,
      badgeText: 'Snapchat Ad',
      color: '#854d0e',
      bg: '#fef9c3',
      border: '#fde047',
      campaign,
      medium: medium || 'paid',
      content,
      term,
      clickId,
      referrer: ref,
      url,
      raw: trafficSource,
    }
  }

  // WhatsApp
  if (
    sLower.includes('whatsapp') ||
    sLower === 'wa' ||
    (ref && (ref.includes('l.wl.co') || ref.includes('wl.co') || ref.includes('whatsapp') || ref.includes('wa.link') || ref.includes('wa.me')))
  ) {
    return {
      source: 'WhatsApp',
      platform: 'WhatsApp',
      isAd: false,
      badgeText: 'WhatsApp',
      color: '#15803d',
      bg: '#dcfce7',
      border: '#86efac',
      campaign,
      medium: medium || 'chat',
      content,
      term,
      clickId,
      referrer: ref,
      url,
      raw: trafficSource,
    }
  }

  // Instagram
  if (sLower.includes('instagram') || sLower.includes('ig')) {
    const isIgAd = isAd || sLower.includes('ad')
    return {
      source: isIgAd ? 'Instagram Ad' : 'Instagram',
      platform: 'Instagram',
      isAd: isIgAd,
      badgeText: isIgAd ? 'Instagram Ad' : 'Instagram (Bio/Link)',
      color: '#be185d',
      bg: '#fce7f3',
      border: '#fbcfe8',
      campaign,
      medium: medium || (isIgAd ? 'paid' : 'social'),
      content,
      term,
      clickId,
      referrer: ref,
      url,
      raw: trafficSource,
    }
  }

  // Facebook
  if (sLower.includes('facebook') || sLower.includes('fb')) {
    const isFbAd = isAd || sLower.includes('ad')
    return {
      source: isFbAd ? 'Facebook Ad' : 'Facebook',
      platform: 'Facebook',
      isAd: isFbAd,
      badgeText: isFbAd ? 'Facebook Ad' : 'Facebook',
      color: '#1d4ed8',
      bg: '#dbeafe',
      border: '#bfdbfe',
      campaign,
      medium: medium || (isFbAd ? 'paid' : 'social'),
      content,
      term,
      clickId,
      referrer: ref,
      url,
      raw: trafficSource,
    }
  }

  // Google
  if (sLower.includes('google')) {
    const isGoogleAd = isAd || sLower.includes('ad')
    return {
      source: isGoogleAd ? 'Google Ad' : 'Google Search',
      platform: 'Google',
      isAd: isGoogleAd,
      badgeText: isGoogleAd ? 'Google Ad' : 'Google',
      color: '#047857',
      bg: '#d1fae5',
      border: '#a7f3d0',
      campaign,
      medium: medium || (isGoogleAd ? 'cpc' : 'organic'),
      content,
      term,
      clickId,
      referrer: ref,
      url,
      raw: trafficSource,
    }
  }

  // Direct / Fallback
  return {
    source: channel || 'Direct',
    platform: channel || 'Direct',
    isAd: false,
    badgeText: channel || 'Direct Storefront',
    color: '#4b5563',
    bg: '#f3f4f6',
    border: '#e5e7eb',
    campaign,
    medium,
    content,
    term,
    clickId,
    referrer: ref,
    url,
    raw: trafficSource,
  }
}

/**
 * Resolves traffic attribution for an order record using dedicated columns
 * (`traffic_source`, `utm_source`, `utm_medium`, `utm_campaign`, `ad_click_id`),
 * structured `[Source: ...]`, `[attr:...]`, and `[via ...]` tags in `notes`,
 * and `channel` fallback.
 */
export function parseOrderAttribution(order: any = {}): ParsedAttribution {
  let trafficSource = String(order?.traffic_source || order?.utm_source || '').trim()
  let campaign: string | null = order?.utm_campaign ? String(order.utm_campaign).trim() : null
  let medium: string | null = order?.utm_medium ? String(order.utm_medium).trim() : null
  let clickId: string | null = order?.ad_click_id ? String(order.ad_click_id).trim() : null

  const notes = typeof order?.notes === 'string' ? order.notes : ''
  const channel = String(order?.channel || '').trim()

  if (notes) {
    // Parse `[Source: Label | Campaign: ... | Medium: ... | ClickID: ...]`
    const sourceTagMatch = notes.match(/\[Source:\s*([^\]]+)\]/i)
    if (sourceTagMatch && sourceTagMatch[1]) {
      const segments = sourceTagMatch[1].split('|').map((s: string) => s.trim()).filter(Boolean)
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i]
        const campaignMatch = seg.match(/^Campaign:\s*(.+)$/i)
        const mediumMatch = seg.match(/^Medium:\s*(.+)$/i)
        const clickMatch = seg.match(/^ClickID:\s*(.+)$/i)

        if (campaignMatch) {
          if (!campaign) campaign = campaignMatch[1].trim()
        } else if (mediumMatch) {
          if (!medium) medium = mediumMatch[1].trim()
        } else if (clickMatch) {
          if (!clickId) clickId = clickMatch[1].trim()
        } else if (i === 0 && !trafficSource) {
          trafficSource = seg
        }
      }
    }

    // Parse optional JSON `[attr:{...}]` tag as fallback
    const attrJsonMatch = notes.match(/\[attr:\s*(\{[^\]]*\})\s*\]/i)
    if (attrJsonMatch && attrJsonMatch[1]) {
      try {
        const parsed = JSON.parse(attrJsonMatch[1])
        if (!trafficSource && (parsed.traffic_source || parsed.utm_source)) {
          trafficSource = String(parsed.traffic_source || parsed.utm_source).trim()
        }
        if (!campaign && parsed.utm_campaign) campaign = String(parsed.utm_campaign).trim()
        if (!medium && parsed.utm_medium) medium = String(parsed.utm_medium).trim()
        if (!clickId && parsed.ad_click_id) clickId = String(parsed.ad_click_id).trim()
      } catch {
        // Ignore malformed inline JSON
      }
    }

    // Fallback to `[via ...]` tag
    if (!trafficSource) {
      const viaMatch = notes.match(/\[via\s+([^\]]+)\]/i)
      if (viaMatch && viaMatch[1]) {
        trafficSource = viaMatch[1].trim()
      }
    }
  }

  // Fallback to order.channel
  if (!trafficSource && channel) {
    trafficSource = channel
  }

  const normalizedSource = trafficSource.toLowerCase()
  const normalizedChannel = channel.toLowerCase()

  if (normalizedSource.includes('walk-in pos') || normalizedChannel.includes('walk-in pos')) {
    return {
      source: 'Walk-in POS',
      platform: 'Walk-in POS',
      isAd: false,
      badgeText: 'Walk-in POS',
      color: '#4b5563',
      bg: '#f3f4f6',
      border: '#e5e7eb',
      campaign,
      medium: medium || 'pos',
      clickId,
      raw: trafficSource || channel || 'Walk-in POS',
    }
  }

  let effectiveTrafficSource = trafficSource
  let effectiveChannel = channel

  if (
    normalizedSource === 'website storefront' ||
    normalizedSource === 'storefront' ||
    normalizedSource === 'website'
  ) {
    effectiveTrafficSource = 'Direct'
    if (!effectiveChannel || normalizedChannel === 'storefront' || normalizedChannel === 'website') {
      effectiveChannel = 'Website Storefront'
    }
  }

  const isAd = Boolean(
    clickId ||
      (medium && /paid|cpc|ppc|ad/i.test(medium)) ||
      /\bad\b/i.test(effectiveTrafficSource)
  )

  return parseCartSessionAttribution({
    metadata: {
      attribution: {
        traffic_source: effectiveTrafficSource,
        channel: effectiveChannel || (effectiveTrafficSource && effectiveTrafficSource !== 'Direct' ? effectiveTrafficSource : 'Website Storefront'),
        is_ad: isAd,
        utm_campaign: campaign,
        utm_medium: medium,
        ad_click_id: clickId,
      },
    },
  })
}

