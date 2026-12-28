/** Story 981: whether an import may publish an item that is here, or would publish somebody's draft. */
import { type DocumentAggregate, sameValue } from '@crombolo/core'
import type { BundleLive, BundleNode } from './model.ts'

interface Field {
  /** Undefined for a name. */
  alias?: string
  culture: string | null
  environment?: string | null
  value: unknown
}
type Fields = Map<string, Field>

const lower = (culture: string | null) => culture?.toLowerCase() ?? ''
export const isLive = (state: string | undefined) =>
  state === 'Published' || state === 'PublishedPendingChanges'

/** An item's names and values by one key, in the languages `within` has and in none. */
function fieldsIn(
  content: {
    variants: ReadonlyArray<{ culture: string | null; name: string }>
    values: ReadonlyArray<{
      alias: string
      culture: string | null
      segment: string | null
      environment?: string | null
      value: unknown
    }>
  },
  within: ReadonlySet<string>,
): Fields {
  const out: Fields = new Map()
  const has = (culture: string | null) => culture === null || within.has(lower(culture))
  for (const { culture, name } of content.variants)
    if (has(culture)) out.set(`@name|${lower(culture)}`, { culture, value: name })
  for (const { alias, culture, segment, environment, value } of content.values)
    if (has(culture))
      out.set([alias, lower(culture), segment ?? '', environment ?? ''].join('|'), {
        alias,
        culture,
        environment,
        value,
      })
  return out
}

const saidBy = ({ variants, values }: BundleLive) => ({
  variants,
  values: values.map((v) => ({ ...v, alias: v.property })),
})

/** The languages a file has an item live in, and those it is live in here; '' for one in none. */
const liveThere = (node: BundleNode) =>
  new Set(node.variants.flatMap((v) => (v.published ? [lower(v.culture)] : [])))
const liveHere = (draft: DocumentAggregate) =>
  new Set(draft.variants.flatMap((v) => (isLive(v.state) ? [lower(v.culture)] : [])))

/** Whether an import takes a field from the file, or a name where it is given no alias. */
export type Takes = (
  alias: string | undefined,
  culture: string | null,
  environment?: string | null,
) => boolean

/** An item here: its draft, and what is live of it. */
export interface ItemHere {
  draft: DocumentAggregate
  live: DocumentAggregate | undefined
}

/** What is live here of the languages the file has live. */
const servedHere = ({ draft, live }: ItemHere, going: ReadonlySet<string>): Fields =>
  live
    ? fieldsIn(live, new Set([...going].filter((culture) => liveHere(draft).has(culture))))
    : new Map()

/**
 * Whether publishing an item in the languages the file has it live in would publish a draft here:
 * something neither live here nor the file's, which the import doesn't replace. `takes` says
 * whether it replaces a field, or a name where it is given no alias. Pure.
 */
export function draftUnfinished(node: BundleNode, here: ItemHere, takes: Takes): boolean {
  const going = liveThere(node)
  const drafted = fieldsIn(here.draft, going)
  const served = servedHere(here, going)
  const [brought, live] = [node, node.live ?? node].map((said) =>
    fieldsIn(saidBy(said), going),
  ) as [Fields, Fields]
  for (const [key, field] of new Map([...served, ...drafted])) {
    const mine = drafted.get(key)?.value
    if (sameValue(mine, served.get(key)?.value)) continue
    if (live.has(key) && sameValue(mine, live.get(key)?.value)) continue
    if (brought.has(key) && sameValue(mine, brought.get(key)?.value)) continue
    if (brought.has(key) && takes(field.alias, field.culture, field.environment)) continue
    return true
  }
  return false
}

/** Whether what a file of drafts says was live is live here already. Pure. */
export function liveAlready(
  node: BundleNode,
  here: ItemHere,
  takes: Takes,
  /** Whether what the file lacks goes too. */
  whole: boolean,
): boolean {
  const going = liveThere(node)
  const up = liveHere(here.draft)
  if ([...going].some((culture) => !up.has(culture))) return false
  const served = servedHere(here, going)
  const live = fieldsIn(saidBy(node.live ?? node), going)
  for (const [key, { alias, culture, environment, value }] of live)
    if (takes(alias, culture, environment) && !sameValue(value, served.get(key)?.value))
      return false
  return !whole || [...served].every(([key, { value }]) => live.has(key) || sameValue(value, null))
}

/** How an item left as it is live, or down, is named to a person. Pure. */
export const draftStaysWords = (name: string, live: boolean): string =>
  live
    ? `"${name}" has a newer draft here, so what is live stays as it is and the draft is kept.`
    : `"${name}" is a draft here with changes the file doesn't have, so it isn't published.`
