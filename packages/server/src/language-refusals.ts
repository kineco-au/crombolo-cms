/** Why a language may not be deleted, as Main says it and as publishing a workspace that removes one does. */
import type { Principal } from '@crombolo/api-management/domain'
import { sameIso } from '@crombolo/data'

export const DEFAULT = 'The default language cannot be deleted'
export const FALLEN_BACK_TO = 'Another language falls back to this one'
export const ADMINISTRATORS_ONLY = 'Only an administrator may delete a language with what it holds.'

/** A language publishing a workspace deletes from Main. */
export interface LanguageGone {
  isoCode: string
  name: string
  /** Whether it takes anything with it. */
  inUse: boolean
  /** What, in words, and what stands for all of it. */
  uses?: string
  seen: string
}

/** Why someone may not publish what deletes these languages. */
export function languageRefusals(
  principal: Pick<Principal, 'isAdmin' | 'hasAccessToAllLanguages' | 'languages'>,
  gone: readonly LanguageGone[] = [],
): string[] {
  if (principal.isAdmin) return []
  if (gone.some((language) => language.inUse)) return [ADMINISTRATORS_ONLY]
  if (principal.hasAccessToAllLanguages) return []
  return gone.flatMap(({ isoCode, name }) =>
    principal.languages.some((iso) => sameIso(iso, isoCode)) ? [] : [`You do not work in ${name}.`],
  )
}
