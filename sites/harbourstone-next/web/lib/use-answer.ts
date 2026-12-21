'use client'
import { useEffect, useState } from 'react'

/**
 * This app's answer at `url`, asked for in the browser so the page around it stays built ahead:
 * undefined until it comes, null when it does not. Nothing is asked without a `url`.
 */
export function useAnswer<T>(url: string | undefined): T | null | undefined {
  const [answer, setAnswer] = useState<{ url: string; value: T | null }>()
  useEffect(() => {
    if (!url) return
    let current = true
    fetch(url, { cache: 'no-store' })
      .then((response) => (response.ok ? (response.json() as Promise<T>) : null))
      .catch(() => null)
      .then((value) => {
        if (current) setAnswer({ url, value })
      })
    return () => {
      current = false
    }
  }, [url])
  return answer && answer.url === url ? answer.value : undefined
}
