/**
 * What someone limited to some languages may do to a page or a Library item (stories 862, 887):
 * the languages each act takes live or down, and what a save changes of the others.
 * docs/permissions.md, "The languages someone works in".
 */
import {
  type DocumentAggregate,
  type DocumentValue,
  type MediaSaved,
  maySharedFields,
} from '@crombolo/core'
import type { DocumentRepository, ItemLanguages } from '@crombolo/data'
import type { Actor, ContentPrincipal } from './actor.ts'
import { deniedBlockLanguage, deniedSharedWrite, mayUseCultures, untouched } from './policy.ts'

type Has = { culture: string | null }

/** The reads both kinds are checked by. */
export type LanguageReads = Pick<
  DocumentRepository,
  'cultureLacking' | 'languagesOf' | 'valuesAsKept' | 'valuesCompared'
>

export type LanguageAct = 'publish' | 'unpublish'

/** What an act says of languages: those it names, or `every` where one part of it names none. */
export interface LanguagesAsked {
  named: readonly string[] | 'every'
  /** Those it takes down now, and later. */
  down: readonly string[]
  downLater: readonly string[]
}

export function languagesAsked(
  act: LanguageAct,
  cultures: readonly string[] | null,
  schedules: ReadonlyArray<{ culture: string | null; unpublishTime: Date | null }> = [],
): LanguagesAsked {
  const named = [...(cultures ?? []), ...schedules.flatMap((s) => s.culture || [])]
  const every = named.length === 0 || schedules.some((s) => !s.culture)
  return {
    named: every ? 'every' : named,
    down: act === 'unpublish' ? (cultures ?? []) : [],
    downLater: schedules.flatMap((s) => (s.unpublishTime && s.culture) || []),
  }
}

/** Why an act on an item is refused: for a language it names, or in words. */
export interface LanguageRefusal {
  reason?: string
  /** The languages to name in its place. */
  languages?: string[]
}

/**
 * Whether an act reaches a language the person may not use. One that names none reaches every
 * language the item has, and taking down one the site requires takes down the rest. Pure.
 */
export function languageRefusal(
  principal: ContentPrincipal,
  item: ItemLanguages & { name: string },
  { named, down, downLater }: LanguagesAsked,
): LanguageRefusal | undefined {
  if (named === 'every') {
    if (mayUseCultures(principal, item.has)) return undefined
    const languages = item.has.filter((iso) => mayUseCultures(principal, [iso])).sort()
    return languages.length > 0
      ? {
          reason: `You do not work in every language "${item.name}" has. Name a language.`,
          languages,
        }
      : {}
  }
  if (!mayUseCultures(principal, named)) return {}
  const required = new Set(item.mandatory.map((iso) => iso.toLowerCase()))
  const takesAll = (cultures: readonly string[], all: readonly string[]) =>
    mayUseCultures(principal, all)
      ? undefined
      : cultures.find((iso) => required.has(iso.toLowerCase()))
  const whole = takesAll(down, item.live) ?? takesAll(downLater, item.has)
  return whole
    ? {
        reason: `Taking "${item.name}" down in ${whole} takes down every language, and you do not work in all of them.`,
      }
    : undefined
}

/** The languages a save names. */
export const culturesSaved = (input: {
  variants: readonly Has[]
  values: readonly Has[]
}): string[] => [
  ...new Set([...input.variants, ...input.values].flatMap((v) => (v.culture ? [v.culture] : []))),
]

interface Saved {
  key: string
  values: DocumentValue[]
  variants: Array<{ culture: string | null; segment: string | null; name: string }>
}

/** Whether what they save is checked at all: someone in every language, shared fields included, is not. */
const checked = (actor: Actor): actor is Extract<Actor, { kind: 'user' }> =>
  actor.kind === 'user' &&
  !(actor.principal.hasAccessToAllLanguages && maySharedFields(actor.principal.groups))

/**
 * A save of an item: `said`, what it says of the person's languages, and of no other unless it
 * changes one; `whole`, the item it makes; `write`, what is stored, which keeps every other
 * language as it is.
 */
export async function savedInTheirs<I extends Saved>(
  reads: LanguageReads,
  actor: Actor,
  key: string,
  sent: I,
  existing: Pick<DocumentAggregate, 'variants' | 'values'>,
): Promise<{
  said: Pick<I, 'variants' | 'values'>
  whole: I
  write: I & { keeps?: MediaSaved['keeps'] }
}> {
  if (!checked(actor)) return { said: sent, whole: sent, write: sent }
  const { principal } = actor
  const has = existing.variants.flatMap((v) => v.culture ?? [])
  const input = { ...sent, values: await reads.valuesAsKept({ key }, sent.values, has) }
  if (principal.hasAccessToAllLanguages) return { said: input, whole: input, write: input }
  const same = untouched(
    principal,
    { ...input, values: await reads.valuesCompared({ key }, input.values) },
    { ...existing, values: await reads.valuesCompared({ key }, existing.values) },
  )
  const stays = (each: Has) => !same.has((each.culture ?? '').toLowerCase())
  const said = { variants: input.variants.filter(stays), values: input.values.filter(stays) }
  const others = (each: Has) => each.culture !== null && !mayUseCultures(principal, [each.culture])
  const named = new Set(input.variants.map((v) => v.culture?.toLowerCase()))
  const variants = [
    ...input.variants,
    ...existing.variants
      .filter((v) => others(v) && !named.has(v.culture?.toLowerCase()))
      .map(({ culture, segment, name }) => ({ culture, segment, name })),
  ]
  const kept = [...existing.variants, ...existing.values].filter(others)
  return {
    said,
    whole: { ...input, variants, values: [...said.values, ...existing.values.filter(others)] },
    write: {
      ...input,
      variants,
      values: said.values,
      keeps: { cultures: [...new Set(kept.map((e) => e.culture as string))], shared: false },
    },
  }
}

/**
 * Why a save is refused for what every language shares: the field's alias, where the person's
 * groups leave those as they are (story 277), or `words` for another language's in its blocks.
 */
export async function sharedDenied(
  reads: LanguageReads,
  actor: Actor,
  key: string,
  existing: Pick<DocumentAggregate, 'variants' | 'values'>,
  after: readonly DocumentValue[],
): Promise<{ field: string } | 'words' | undefined> {
  if (!checked(actor)) return undefined
  const before = { ...existing, values: await reads.valuesCompared({ key }, existing.values) }
  const next = await reads.valuesCompared({ key }, after)
  const field = deniedSharedWrite(actor.principal, before, next)
  if (field) return { field }
  return deniedBlockLanguage(actor.principal, before, next) ? 'words' : undefined
}
