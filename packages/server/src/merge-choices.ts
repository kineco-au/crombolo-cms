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
  /** Story 704: user group aliases to option keys; the first of whoever merges' groups wins. */
  defaults?: Readonly<Record<string, string>>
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
    problems.push(...groupDefaultsProblems(named, choice?.defaults, optionKeys))
  }
  return problems
}

function groupDefaultsProblems(
  named: string,
  defaults: unknown,
  optionKeys: ReadonlySet<string>,
): string[] {
  if (defaults === undefined) return []
  if (defaults === null || typeof defaults !== 'object' || Array.isArray(defaults))
    return [`choice ${named}'s defaults map user group aliases to its options`]
  return Object.entries(defaults as Record<string, unknown>)
    .filter(([, option]) => typeof option !== 'string' || !optionKeys.has(option))
    .map(
      ([group, option]) =>
        `choice ${named}'s default for "${group}", "${String(option)}", is not one of its options`,
    )
}

/**
 * Story 704: the user groups the declared choices' `defaults` name that the site does not
 * have, each said. Such an entry is skipped, never refused. Pure.
 */
export function choiceGroupProblems(
  declared: readonly DeclaredChoice[],
  groups: readonly string[],
): string[] {
  const known = new Set(groups.map((g) => g.toLowerCase()))
  return declared.flatMap((choice) =>
    Object.keys(choice.defaults ?? {})
      .filter((group) => !known.has(group.toLowerCase()))
      .map(
        (group) =>
          `Merge choice "${choice.key}" gives a default for "${group}", which is not a user group: it is skipped.`,
      ),
  )
}

/**
 * Story 704: each choice's default for someone in these user groups: the option of the first
 * group its `defaults` lists that they are in, for the choices that give one. Pure.
 */
export function groupDefaults(
  declared: readonly DeclaredChoice[],
  groups: readonly string[],
): Record<string, string> {
  const theirs = new Set(groups.map((g) => g.toLowerCase()))
  const picked: Record<string, string> = {}
  for (const choice of declared) {
    const hit = Object.entries(choice.defaults ?? {}).find(([group]) =>
      theirs.has(group.toLowerCase()),
    )
    if (hit) picked[choice.key] = hit[1]
  }
  return picked
}

/** Story 704: the choices, each at the default given here where it is still one of its options. Pure. */
export function withDefaults(
  declared: readonly DeclaredChoice[],
  defaults: Readonly<Record<string, string>> | undefined,
): DeclaredChoice[] {
  return declared.map((choice) => {
    const given = defaults?.[choice.key]
    return given !== undefined && choice.options.some((o) => o.key === given)
      ? { ...choice, default: given }
      : choice
  })
}

/** Story 704: the aliases of someone's user groups. Pure. */
export const userGroupsOf = (principal: { groups?: ReadonlyArray<{ alias: string }> }): string[] =>
  (principal.groups ?? []).map((g) => g.alias)

/** Story 704: the choices as someone in these user groups sees them, at their defaults. Pure. */
export const choicesFor = (
  declared: readonly DeclaredChoice[],
  groups: readonly string[],
): DeclaredChoice[] => withDefaults(declared, groupDefaults(declared, groups))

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
      ...(choice.defaults ? { defaults: { ...choice.defaults } } : {}),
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
  return { ...held, answers: { ...held.answers, ...given }, changedBy: by }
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
