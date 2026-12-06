import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { OrderRepository, type AuthoritativeOrder } from '@/services/orders'
import {
  looksLikeOrderRefQuery,
  resolveOrderDestination,
  type OrderLocationResolution,
  type OrderPageId,
} from '@/lib/orderLocationResolver'

export interface UseOrderSearchRedirectOptions {
  currentPage: OrderPageId
  searchQuery: string
  visibleMatchCount: number
  isDateFiltered?: boolean
  currentTab?: string
  enabled?: boolean
}

export function countMatchingOrderSearchRows<T>(items: T[], query: string): number {
  const q = query.trim().toLowerCase()
  if (!q) return items.length
  return items.filter((item) =>
    Object.values(item as Record<string, unknown>).some((val) => {
      if (val === null || val === undefined || typeof val === 'object') return false
      return String(val).toLowerCase().includes(q)
    })
  ).length
}

/**
 * Initializes a page's `searchQuery` from `?q=...` and updates it when navigating
 * across pages via OrderLocationBanner, without fighting normal typing.
 */
export function useSyncedOrderSearchParam(): [string, (next: string) => void] {
  const [searchParams] = useSearchParams()
  const urlQ = searchParams.get('q') || ''
  const [searchQuery, setSearchQuery] = useState<string>(urlQ)
  const prevUrlQRef = useRef<string>(urlQ)

  useEffect(() => {
    if (urlQ !== prevUrlQRef.current) {
      prevUrlQRef.current = urlQ
      setSearchQuery(urlQ)
    }
  }, [urlQ])

  return [searchQuery, setSearchQuery]
}

/**
 * Looks up an order reference when the user searches on a page and gets 0 matches,
 * returning a neat resolution object pointing to the exact page (with `?q=`) or tab.
 */
export function useOrderSearchRedirect({
  currentPage,
  searchQuery,
  visibleMatchCount,
  isDateFiltered = false,
  currentTab,
  enabled = true,
}: UseOrderSearchRedirectOptions) {
  const [foundOrder, setFoundOrder] = useState<AuthoritativeOrder | null>(null)
  const [isLookingUp, setIsLookingUp] = useState(false)
  const [dismissedQuery, setDismissedQuery] = useState<string>('')

  const trimmedQuery = searchQuery.trim()
  const shouldLookup =
    enabled &&
    looksLikeOrderRefQuery(trimmedQuery) &&
    visibleMatchCount === 0 &&
    dismissedQuery !== trimmedQuery

  useEffect(() => {
    if (!shouldLookup) {
      setFoundOrder(null)
      setIsLookingUp(false)
      return
    }

    let cancelled = false
    const timer = window.setTimeout(async () => {
      setIsLookingUp(true)
      try {
        const order = await OrderRepository.getOrderById(trimmedQuery)
        if (!cancelled) {
          setFoundOrder(order)
        }
      } catch (err) {
        console.warn('[useOrderSearchRedirect] Order lookup warning:', err)
        if (!cancelled) {
          setFoundOrder(null)
        }
      } finally {
        if (!cancelled) {
          setIsLookingUp(false)
        }
      }
    }, 250)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [shouldLookup, trimmedQuery])

  const resolution: OrderLocationResolution | null = useMemo(() => {
    if (!shouldLookup || !foundOrder) return null
    return resolveOrderDestination(foundOrder, currentPage, {
      isDateFiltered,
      currentTab,
    })
  }, [shouldLookup, foundOrder, currentPage, isDateFiltered, currentTab])

  const clearFoundOrder = () => {
    setFoundOrder(null)
  }

  const dismiss = () => {
    setDismissedQuery(trimmedQuery)
    setFoundOrder(null)
  }

  return {
    diagnosticOrder: shouldLookup ? foundOrder : null,
    resolution,
    isLookingUp,
    dismiss,
    clearFoundOrder,
  }
}
