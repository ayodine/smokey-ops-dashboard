import React, { useState, useRef, useEffect } from 'react'
import { Check, Copy } from 'lucide-react'
import { cn } from '@/lib/utils'

interface CopyableTextProps {
  value?: string | null
  displayText?: string
  label?: string
  className?: string
  mono?: boolean
}

export const CopyableText: React.FC<CopyableTextProps> = ({
  value,
  displayText,
  label,
  className,
  mono = false,
}) => {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
    }
  }, [])

  const cleanValue = String(value || '').trim()
  if (!cleanValue) return null

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation()
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(cleanValue)
      } else {
        const el = document.createElement('textarea')
        el.value = cleanValue
        el.setAttribute('readonly', '')
        el.style.position = 'absolute'
        el.style.left = '-9999px'
        document.body.appendChild(el)
        el.select()
        document.execCommand('copy')
        document.body.removeChild(el)
      }
      setCopied(true)
      if (timerRef.current) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1500)
    } catch {
      // Ignore clipboard failures
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={copied ? 'Copied!' : `Copy ${label || cleanValue}`}
      className={cn(
        'group inline-flex items-center gap-1 text-left align-baseline transition-colors cursor-pointer hover:text-kumo-strong',
        mono && 'font-mono',
        className
      )}
    >
      <span className="truncate">{displayText || cleanValue}</span>
      {copied ? (
        <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
      ) : (
        <Copy className="w-3 h-3 text-kumo-subtle/70 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
      )}
    </button>
  )
}
