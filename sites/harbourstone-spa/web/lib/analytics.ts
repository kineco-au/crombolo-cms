import { countPage, placeAnalytics } from '@crombolo/delivery-client'
import { useEffect, useRef } from 'react'
import { cms } from './cms'

/**
 * The analytics tool set up in Crombolo (story 626): its script placed once, which counts the
 * first page, then a count for each page the app moves to. Nothing while an editor previews.
 */
export function useAnalytics(path: string, previewing: boolean | undefined): void {
  const counted = useRef<string>(undefined)
  useEffect(() => {
    if (previewing !== false || path === '/preview') return
    if (counted.current === undefined) {
      counted.current = path
      placeAnalytics(cms).catch(() => {})
      return
    }
    if (counted.current === path) return
    counted.current = path
    countPage()
  }, [path, previewing])
}
