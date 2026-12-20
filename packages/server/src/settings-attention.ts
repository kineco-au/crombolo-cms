/**
 * The Settings cards whose feature needs a secret that is not set, each with the reason said on
 * its card (story 602). Each connector says what it lacks itself, through `missing()`, so a new
 * one adds its own reason without the card knowing it. `crombolo status` lists the same.
 */
import type { AnalyticsProvider, CommerceConnector, SiteSearchProvider } from '@crombolo/core'
import type { EmailAvailability } from './email.ts'
import { usableSecretKey } from './secrets.ts'

export interface SettingsAttention {
  /** The card's dashboard: `Crombolo.Dashboard.Commerce`. */
  card: string
  /** The card as Settings names it: "Commerce". */
  area: string
  /** Said on the card: "Commerce needs an access token". */
  reason: string
}

export interface AttentionSources {
  email?: Pick<EmailAvailability, 'available'>
  commerce?: Pick<CommerceConnector, 'missing'>
  siteSearch?: Pick<SiteSearchProvider, 'missing'>
  analytics?: readonly Pick<AnalyticsProvider, 'missing'>[]
  secretKey?: string
}

const asked = (source: { missing?(): string | undefined } | undefined) => {
  try {
    return source?.missing?.()?.trim() || undefined
  } catch {
    return undefined
  }
}

/** Every card that needs a secret it does not have. Pure. */
export function settingsAttention(sources: AttentionSources): SettingsAttention[] {
  const found: SettingsAttention[] = []
  const add = (card: string, area: string, reason: string | undefined) => {
    if (reason) found.push({ card, area, reason })
  }
  if (sources.email && !sources.email.available)
    add('Crombolo.Dashboard.Email', 'E-mail', 'E-mail is not set up')
  add('Crombolo.Dashboard.Search', 'Search', asked(sources.siteSearch))
  add('Crombolo.Dashboard.Commerce', 'Commerce', asked(sources.commerce))
  add(
    'Crombolo.Dashboard.Analytics',
    'Analytics',
    (sources.analytics ?? []).map(asked).find(Boolean),
  )
  if ('secretKey' in sources && !usableSecretKey(sources.secretKey))
    add('Crombolo.Dashboard.TrustedSigners', 'Trusted signers', 'Signing needs a secret key')
  return found
}
