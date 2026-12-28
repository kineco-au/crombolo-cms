/** The answers given to an import, read one way by its check, its writing and its staging (story 979). */
import { normaliseUuid } from '@crombolo/core'

/** The handle a node's name takes in findings and `--resolve`. */
export const NAME_HANDLE = '@name'
/** The handle a node's parent takes in findings and `--resolve`. */
export const PARENT_HANDLE = '@parent'

/** What a person can decide about a node the destination already has. */
export type Resolution = 'take-bundle' | 'keep-local' | 'skip'

export const RESOLUTIONS: readonly Resolution[] = ['take-bundle', 'keep-local', 'skip']

export const isResolution = (value: string): value is Resolution =>
  (RESOLUTIONS as readonly string[]).includes(value)

/**
 * The answers for one node. `"*"` answers the whole node; `"<alias>"` or
 * `"<alias>@<culture>"` answers one property, and wins over `"*"` for it. `"<alias>@production"`
 * answers its value for one environment (story 982).
 */
export type NodeResolutions = Readonly<Record<string, Resolution>>

/** The node itself, in a node's answers. */
export const WHOLE_NODE = '*'

/** How a property is named in a node's answers and in `--resolve`: `alias[@environment][@culture]`. */
export const propertyHandle = (
  alias: string,
  culture: string | null | undefined,
  environment?: string | null,
): string => [alias, environment, culture].filter(Boolean).join('@')

/**
 * The answer for one property: its own, its environment's across cultures, its culture's, its
 * alias's, the node's, then everyone's. Pure.
 */
export function answerFor(
  answers: NodeResolutions | undefined,
  alias: string,
  culture: string | null | undefined,
  all: Resolution | undefined,
  environment?: string | null,
): Resolution | undefined {
  return (
    (environment
      ? (answers?.[propertyHandle(alias, culture, environment)] ??
        answers?.[propertyHandle(alias, null, environment)])
      : undefined) ??
    (culture ? answers?.[propertyHandle(alias, culture)] : undefined) ??
    answers?.[alias] ??
    answers?.[WHOLE_NODE] ??
    all
  )
}

/** Why a node's answers cannot be used: `skip` belongs to a whole node, not a property. Pure. */
export function nodeResolutionProblems(key: string, answers: Record<string, unknown>): string[] {
  const problems: string[] = []
  for (const [handle, answer] of Object.entries(answers)) {
    if (typeof answer !== 'string' || !isResolution(answer))
      problems.push(
        `"${key}" answers ${handle} with "${String(answer)}", which is not one of ${RESOLUTIONS.join(', ')}`,
      )
    else if (handle !== WHOLE_NODE && answer === 'skip')
      problems.push(
        `"${key}" answers ${handle} with skip, which leaves a whole node alone, not one property`,
      )
  }
  return problems
}

/** What an import is answered with: by node, and for everything. */
export interface AnswersGiven {
  resolutions?: Readonly<Record<string, NodeResolutions>>
  resolveAll?: Resolution | undefined
}

/** Whose a field, a name or a place is to be. */
export type Side = Exclude<Resolution, 'skip'>

/** Where an item is as an import finds it. */
export type Found = 'here' | 'bin' | 'nowhere'

/** One item's answers. The narrower wins: a field in a language, the field, the item, everything. */
export interface ItemAnswers {
  /** The item's own, or everything's; `keep-local` for one left out but for a part of it. */
  whole: Resolution | undefined
  /** Left out: nothing is written of it. */
  skips: boolean
  /** It is here, and nothing of it is taken but what a narrower answer names. */
  keepsRest: boolean
  /** Some part of it has an answer of its own that takes the file's. */
  takesPart: boolean
  field(
    alias: string,
    culture: string | null | undefined,
    environment?: string | null,
  ): Side | undefined
  name(culture: string | null | undefined): Side | undefined
  /** Where it is, and its order among its siblings. */
  place(): Side | undefined
}

const sideOf = (answer: Resolution | undefined): Side | undefined =>
  answer === 'skip' ? 'keep-local' : answer

/** Reads the answers for an item, as it is found here. Pure. */
export function readAnswers(given: AnswersGiven): (key: string, found: Found) => ItemAnswers {
  const byKey = new Map<string, NodeResolutions>()
  for (const [key, answers] of Object.entries(given.resolutions ?? {})) {
    const own = normaliseUuid(key)
    byKey.set(own, { ...byKey.get(own), ...answers })
  }
  const all = given.resolveAll
  return (key, found) => {
    const own = byKey.get(normaliseUuid(key))
    const asked = own?.[WHOLE_NODE] ?? all
    const takesPart = Object.entries(own ?? {}).some(
      ([handle, answer]) => handle !== WHOLE_NODE && answer === 'take-bundle',
    )
    const skips =
      (asked === 'skip' && !(found === 'here' && takesPart)) ||
      (asked === 'keep-local' && found === 'bin')
    const whole = skips ? 'skip' : (sideOf(asked) as Resolution | undefined)
    const answer = (
      handle: string,
      culture: string | null | undefined,
      environment?: string | null,
    ) => sideOf(answerFor(own, handle, culture, all, environment))
    return {
      whole,
      skips,
      keepsRest: found === 'here' && whole === 'keep-local',
      takesPart,
      field: answer,
      name: (culture) => answer(NAME_HANDLE, culture),
      place: () => answer(PARENT_HANDLE, null),
    }
  }
}

/** What an answer can name in a node of the file. */
export interface Answerable {
  key: string
  /** Each property's alias, and `alias@environment` for each environment's value. */
  properties: ReadonlySet<string>
  /** Lower case. */
  cultures: ReadonlySet<string>
}

/** The answers that name nothing in the file, as they were given: `<key>` or `<key>/<handle>`. Pure. */
export function answersNamingNothing(
  resolutions: Readonly<Record<string, NodeResolutions>>,
  nodes: readonly Answerable[],
): string[] {
  const byKey = new Map(nodes.map((node) => [normaliseUuid(node.key), node]))
  return Object.entries(resolutions).flatMap(([key, answers]) => {
    const node = byKey.get(normaliseUuid(key))
    if (!node) return [key]
    return Object.keys(answers).flatMap((handle) => {
      if (handle === WHOLE_NODE || handle === PARENT_HANDLE) return []
      const names = (alias: string) => alias === NAME_HANDLE || node.properties.has(alias)
      const at = handle.lastIndexOf('@')
      const inLanguage =
        at > 0 &&
        names(handle.slice(0, at)) &&
        node.cultures.has(handle.slice(at + 1).toLowerCase())
      return names(handle) || inLanguage ? [] : [`${key}/${handle}`]
    })
  })
}
