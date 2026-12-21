/**
 * Story 696: a question an extension asks whoever merges a workspace, such as "Publish now" or
 * "Wait for the next release". Declared in what the extension registers, so the CMS knows it
 * without calling it; answered at the merge, at *Send for approval* and on the request while it
 * waits; recorded, defaults included, on the change the merge makes. The CMS gives a choice no
 * meaning. Story 702: a site's own config declares them too, each key `site.<key>`.
 * docs/workspaces.md, "An extension's choices on a merge".
 */
import type { ChangeChoice, RequestChoices } from '@crombolo/data'
import { ApprovalRefused } from './approvals.ts'

/** One of a choice's options. */
export interface MergeChoiceOption {
  key: string
  label: string
}

/** A choice as an extension declares it: its own key, a label, two or more options, a default. */
export interface MergeChoice {
  key: string
  label: string
  options: readonly MergeChoiceOption[]
  /** The key of the option taken when nobody answers. */
  default: string
}

/** A choice as the site knows it: its key namespaced by its extension, `<extension>.<key>`. */
export interface DeclaredChoice extends MergeChoice {
  extension: string
}

/** A choice as a request or a merge shows it: the option it stands at, and whether by default. */
export interface ShownChoice extends DeclaredChoice {
  option: string
  byDefault: boolean
}

const KEY = /^[a-z][a-z0-9-]{0,39}$/

/** Why a bundle's declared choices cannot be taken, each said. Pure. */
export function choiceProblems(choices: unknown): string[] {
  if (choices === undefined) return []
  if (!Array.isArray(choices)) return ['mergeChoices is a list of choices']
  const problems: string[] = []
  const seen = new Set<string>()
  for (const [at, raw] of choices.entries()) {
    const choice = raw as Partial<MergeChoice> | null
    const key = typeof choice?.key === 'string' ? choice.key : ''
    const named = key ? `"${key}"` : `number ${at + 1}`
    if (!KEY.test(key))
      problems.push(
        `choice ${named} needs a key of lowercase letters, digits and hyphens starting with a letter`,
      )
    else if (seen.has(key)) problems.push(`two choices are called "${key}"`)
    seen.add(key)
    if (typeof choice?.label !== 'string' || choice.label.trim() === '')
      problems.push(`choice ${named} needs a label`)
    const options = Array.isArray(choice?.options) ? choice.options : []
    if (options.length < 2) problems.push(`choice ${named} needs two or more options`)
    const optionKeys = new Set<string>()
    for (const option of options) {
      const optionKey = typeof option?.key === 'string' ? option.key : ''
      if (!KEY.test(optionKey))
        problems.push(
          `choice ${named} has an option whose key is not lowercase letters, digits and hyphens`,
        )
      else if (optionKeys.has(optionKey))
        problems.push(`choice ${named} has two options called "${optionKey}"`)
      optionKeys.add(optionKey)
      if (typeof option?.label !== 'string' || option.label.trim() === '')
        problems.push(`choice ${named}'s option "${optionKey}" needs a label`)
    }
    if (typeof choice?.default !== 'string' || !optionKeys.has(choice.default))
      problems.push(`choice ${named}'s default is not one of its options`)
  }
  return problems
}

/** Every choice the bundles declare, in their order, each key namespaced. Pure. */
export function declaredChoices(
  bundles: ReadonlyArray<{ id: string; mergeChoices?: readonly MergeChoice[] }>,
): DeclaredChoice[] {
  return bundles.flatMap((bundle) =>
    (bundle.mergeChoices ?? []).map((choice) => ({
      extension: bundle.id,
      key: `${bundle.id}.${choice.key}`,
      label: choice.label,
      options: choice.options.map((o) => ({ key: o.key, label: o.label })),
      default: choice.default,
    })),
  )
}

/** Story 702: the prefix of every choice a site's own config declares. */
export const SITE_CHOICES = 'site'

/** The choices `crombolo.config.ts` declares, each key `site.<key>`, in declared order. Pure. */
export function siteChoices(choices: readonly MergeChoice[] | undefined): DeclaredChoice[] {
  return declaredChoices([{ id: SITE_CHOICES, mergeChoices: choices }])
}

/**
 * Why the choices `crombolo.config.ts` declares cannot be asked, each said: a bad declaration,
 * or an extension whose id is `site` while there are any. Pure.
 */
export function siteChoiceProblems(choices: unknown, extensionIds: readonly string[]): string[] {
  const problems = choiceProblems(choices).map(
    (problem) => `mergeChoices in crombolo.config.ts: ${problem}.`,
  )
  if (Array.isArray(choices) && choices.length > 0 && extensionIds.includes(SITE_CHOICES))
    problems.push(
      `An extension whose id is "${SITE_CHOICES}" is installed, and crombolo.config.ts declares mergeChoices, whose keys start "${SITE_CHOICES}.": remove one of them.`,
    )
  return problems
}

/** A choice answered with a key or option no extension declares: refused, naming it. */
export class ChoiceRefused extends ApprovalRefused {
  constructor(message: string) {
    super(message, 400)
  }
}

/**
 * The answers asked for, `{ "<key>": "<option>" }`, each checked against what is declared.
 * Absent is no answers. Pure.
 */
export function readChoices(
  raw: unknown,
  declared: readonly DeclaredChoice[],
): Record<string, string> {
  if (raw === undefined || raw === null) return {}
  if (typeof raw !== 'object' || Array.isArray(raw))
    throw new ChoiceRefused('Choices are given as { "<choice>": "<option>" }.')
  const answers: Record<string, string> = {}
  for (const [key, option] of Object.entries(raw as Record<string, unknown>)) {
    const choice = declared.find((c) => c.key === key)
    if (!choice) throw new ChoiceRefused(`There is no choice called "${key}".`)
    if (typeof option !== 'string' || !choice.options.some((o) => o.key === option))
      throw new ChoiceRefused(
        `"${String(option)}" is not an option of "${key}": choose ${choice.options.map((o) => `"${o.key}"`).join(' or ')}.`,
      )
    answers[key] = option
  }
  return answers
}

/**
 * Each declared choice at its answer, or its default where none was given or the option given
 * is gone (decision 2); an answer to a choice no longer declared is dropped. Pure.
 */
export function shownChoices(
  declared: readonly DeclaredChoice[],
  answers: Readonly<Record<string, string>>,
): ShownChoice[] {
  return declared.map((choice) => {
    const given = answers[choice.key]
    const kept = given !== undefined && choice.options.some((o) => o.key === given)
    return { ...choice, option: kept ? given : choice.default, byDefault: !kept }
  })
}

/**
 * What a merge records: every declared choice at its answer or default and, for a change brought
 * from another site, what was chosen where it was made: its answer stands for a choice declared
 * here too, and a choice only declared there is kept as it came. Pure.
 */
export function settleChoices(
  declared: readonly DeclaredChoice[],
  answers: Readonly<Record<string, string>>,
  carried: readonly ChangeChoice[] = [],
): ChangeChoice[] {
  const fromThere = Object.fromEntries(
    carried.filter((c) => !c.default).map((c) => [c.key, c.option]),
  )
  const here = shownChoices(declared, { ...fromThere, ...answers }).map((c) => ({
    key: c.key,
    label: c.label,
    option: c.option,
    optionLabel: c.options.find((o) => o.key === c.option)?.label ?? c.option,
    default: c.byDefault,
  }))
  const kept = carried.filter((c) => !declared.some((d) => d.key === c.key))
  return [...here, ...kept]
}

/** The answers a request holds after these are given, the rest kept. Pure. */
export function changedChoices(
  held: RequestChoices,
  given: Readonly<Record<string, string>>,
  by: { key: string; name: string },
): RequestChoices {
  return { answers: { ...held.answers, ...given }, changedBy: by }
}

/** "Release: Publish now (default)", for the audit log and the command line. Pure. */
export function choicesWords(recorded: readonly ChangeChoice[]): string {
  return recorded
    .map((c) => `${c.label}: ${c.optionLabel}${c.default ? ' (default)' : ''}`)
    .join('; ')
}

/** A choice as the routes give it to the back office and the command line. Pure. */
export function choiceView(choice: DeclaredChoice | ShownChoice) {
  return {
    key: choice.key,
    label: choice.label,
    options: choice.options.map((o) => ({ key: o.key, label: o.label })),
    default: choice.default,
    ...('byDefault' in choice ? { option: choice.option, byDefault: choice.byDefault } : {}),
  }
}
