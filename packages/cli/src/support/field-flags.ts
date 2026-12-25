/** What `types property add` and `update` set on a form's type's field (stories 740, 747). */
import {
  type AskedField,
  extensionFieldName,
  type FormSettingKind,
  type FormSettingValue,
  type NamedExtensionField,
  operatorOf,
  type WrittenCondition,
  writtenRules,
} from '@crombolo/core'
import {
  askedFields,
  conditionTyped,
  type FieldSettingChanges,
  inputOf,
  type SchemaSet,
} from '@crombolo/schema'
import { type CromboloConfig, extensionFieldProblem, extensionOffers } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import type { Io } from './site.ts'
import { type FoundType, startNodeAt } from './type-edit.ts'

const many = (summary: string, helpValue: string) =>
  Flags.string({ summary, helpValue, multiple: true })
const text = (summary: string, helpValue: string) => Flags.string({ summary, helpValue })

/** The flags of a field; with `changing`, those that take a setting away too. */
export function fieldFlags(changing: boolean) {
  const none = (words: string, how: string) => (changing ? `${words}; ${how} for none` : words)
  return {
    choice: many('forms: a choice; give each, in order', '<choice>'),
    'choices-from-page': text(
      "forms: its choices are this page's child pages, by its path",
      '<path>',
    ),
    'choices-from-dictionary': text(
      "forms: its choices are this dictionary item's children",
      '<item>',
    ),
    min: text(none('forms: the least, or the first date', '""'), '<number|date>'),
    max: text(none('forms: the most, or the last date', '""'), '<number|date>'),
    step: text(none('forms: the step between numbers', '""'), '<number>'),
    maxlength: Flags.integer({ summary: none('forms: the most characters', '0') }),
    accept: many(
      `${none('forms: a file extension an upload takes; give each', '""')}, or scheduled: go ahead with a change in the way of a scheduled workspace`,
      '<extension>',
    ),
    'max-size-kb': Flags.integer({
      summary: none('forms: the largest file an upload takes, in KB', '0'),
    }),
    multiple: Flags.boolean({
      summary: 'forms: an upload takes several files',
      allowNo: changing,
    }),
    autocomplete: text(
      none('forms: what the answer is, as a browser fills it in, such as email', '""'),
      '<name>',
    ),
    'show-when': many(
      "forms: ask it only when this holds of a field before it: <field>=<value>, or with !=, > or <, or '<field> <operator> <value>'; give several for all of them",
      '<rule>',
    ),
    'hide-when': Flags.string({
      summary: 'forms: ask it unless this holds, written as --show-when is',
      helpValue: '<rule>',
      multiple: true,
      exclusive: ['show-when'],
    }),
    set: many(
      changing
        ? "forms: a setting of an extension's field; give each, and nothing after = to take one away"
        : "forms: a setting of an extension's field; give each",
      '<setting>=<value>',
    ),
    'when-any': Flags.boolean({
      summary: 'forms: with several --show-when or --hide-when, when any of them holds',
    }),
    ...(changing
      ? {
          'show-always': Flags.boolean({
            summary: 'forms: take its condition away',
            exclusive: ['show-when', 'hide-when'],
          }),
        }
      : {}),
  }
}

/** What a setting typed on the command line is, by its kind. */
const typedSetting = (kind: FormSettingKind | undefined, value: string): FormSettingValue =>
  kind === 'number' && value.trim() !== '' && Number.isFinite(Number(value))
    ? Number(value)
    : kind === 'boolean' && ['true', 'yes', 'false', 'no'].includes(value)
      ? value === 'true' || value === 'yes'
      : kind === 'list'
        ? value.split(',').map((one) => one.trim())
        : value

/**
 * The field an extension makes that `--type acme-forms/postcode` names, with what `--set` gives
 * it over what it has; undefined for a data type. Refused where no extension here offers it so.
 */
export async function extensionFieldOf(
  config: CromboloConfig,
  type: string | undefined,
  pairs: readonly string[] = [],
  was?: NamedExtensionField,
): Promise<NamedExtensionField | undefined> {
  const name = type?.includes('/') ? type : type === undefined ? was?.name : undefined
  if (name === undefined || (type === undefined && pairs.length === 0)) {
    if (pairs.length > 0)
      throw new CliError('usage', "--set gives an extension's field its settings.", {
        hint: 'Name the field as its type: --type acme-forms/postcode.',
      })
    return undefined
  }
  const named = extensionFieldName(name)
  if (!named)
    throw new CliError(
      'usage',
      `"${name}" names neither a data type nor an extension's field, such as acme-forms/postcode.`,
    )
  const offers = await extensionOffers(config, [named.extension])
  const offered = offers.flatMap(({ fields }) => fields).find((field) => field.name === name)
  const settings: Record<string, FormSettingValue> = {
    ...(was?.name === name ? was.settings : {}),
  }
  for (const pair of pairs) {
    const at = pair.indexOf('=')
    if (at < 1) throw new CliError('usage', `--set wants <setting>=<value>, not "${pair}".`)
    const key = pair.slice(0, at)
    const value = pair.slice(at + 1)
    if (value === '') delete settings[key]
    else
      settings[key] = typedSetting(
        offered?.settings.find((setting) => setting.key === key)?.kind,
        value,
      )
  }
  const field = { name, ...(Object.keys(settings).length > 0 ? { settings } : {}) }
  const { problem, unknown } = extensionFieldProblem(offers, field)
  if (problem) throw new CliError('refused', `Nothing was changed: ${problem}.`)
  if (unknown)
    throw new CliError('refused', `Nothing was changed: ${unknown}.`, {
      hint: `\`crombolo extension grant ${named.extension}\` lets it run.`,
    })
  return field
}

/** An extension's settings as they are said back: `country AU, lookup true`. */
export const settingsSaid = ({ settings = {} }: NamedExtensionField): string[] =>
  Object.keys(settings).length === 0
    ? []
    : [
        `  ${Object.entries(settings)
          .map(([key, value]) => `${key} ${[value].flat().join(', ')}`)
          .join(', ')}`,
      ]

interface FieldFlagValues {
  choice?: string[]
  'choices-from-page'?: string
  'choices-from-dictionary'?: string
  min?: string
  max?: string
  step?: string
  maxlength?: number
  accept?: string[]
  'max-size-kb'?: number
  multiple?: boolean
  autocomplete?: string
  'show-when'?: string[]
  'hide-when'?: string[]
  'when-any'?: boolean
  'show-always'?: boolean
}

/** A field's settings as the flags give them, each null taken away, and how to say them. */
export async function fieldChangesOf(
  io: Io,
  found: FoundType,
  set: SchemaSet,
  dataType: string,
  flags: FieldFlagValues,
): Promise<{ changes: FieldSettingChanges; said: string[] }> {
  const changes: FieldSettingChanges = {}
  const said: string[] = []
  const say = <K extends keyof FieldSettingChanges>(
    key: K,
    value: FieldSettingChanges[K] | undefined,
    words: string,
    none: string,
  ) => {
    if (value === undefined) return
    changes[key] = value
    said.push(`  ${value === null ? none : words}`)
  }
  const sources = [flags.choice, flags['choices-from-page'], flags['choices-from-dictionary']]
  if (sources.filter((given) => given !== undefined).length > 1)
    throw new CliError(
      'usage',
      'Give a field its choices, or where they come from: one of --choice, --choices-from-page and --choices-from-dictionary.',
    )
  const page = flags['choices-from-page']
  const item = flags['choices-from-dictionary']
  say('choices', flags.choice, `choices: ${flags.choice?.join(', ')}`, '')
  if (page !== undefined)
    say(
      'source',
      { kind: 'content', parent: await startNodeAt(io, found.config, page) },
      `choices from the pages under ${page}`,
      '',
    )
  if (item !== undefined)
    say('source', { kind: 'dictionary', parent: item }, `choices from the dictionary's ${item}`, '')

  const input = inputOf(set, { type: dataType })
  const bound = (flag: 'min' | 'max'): number | string | null | undefined => {
    const typed = flags[flag]
    if (typed === undefined) return undefined
    if (typed === '') return null
    const value = Number(typed)
    return input !== 'date' && Number.isFinite(value) ? value : typed
  }
  say('min', bound('min'), `at least ${flags.min}`, 'no least')
  say('max', bound('max'), `at most ${flags.max}`, 'no most')
  if (flags.step !== undefined && !Number.isFinite(Number(flags.step)))
    throw new CliError('usage', `--step takes a number, not "${flags.step}".`)
  say(
    'step',
    flags.step === undefined ? undefined : flags.step === '' ? null : Number(flags.step),
    `in steps of ${flags.step}`,
    'any step',
  )
  const whole = (value: number | undefined) => (value === 0 ? null : value)
  say('maxlength', whole(flags.maxlength), `at most ${flags.maxlength} characters`, 'any length')
  // Story 789: `--accept scheduled` is about the change, not the field.
  const extensions = flags.accept?.filter((each) => each !== 'scheduled')
  const accept = (
    extensions?.length === flags.accept?.length || extensions?.length ? extensions : undefined
  )
    ?.filter(Boolean)
    .map((extension) => (extension.startsWith('.') ? extension : `.${extension}`))
  say(
    'accept',
    accept && (accept.length > 0 ? accept : null),
    `takes ${accept?.join(', ')}`,
    'takes any file',
  )
  say('maxSizeKb', whole(flags['max-size-kb']), `files up to ${flags['max-size-kb']}KB`, 'any size')
  say(
    'multiple',
    flags.multiple === undefined ? undefined : flags.multiple || null,
    'several files',
    'one file',
  )
  say(
    'autocomplete',
    flags.autocomplete === undefined ? undefined : flags.autocomplete || null,
    `filled in as ${flags.autocomplete}`,
    'no autocomplete',
  )

  const rules = flags['show-when'] ?? flags['hide-when']
  if (flags['when-any'] && !rules)
    throw new CliError('usage', '--when-any goes with --show-when or --hide-when.')
  if (rules) {
    const fields: AskedField[] = askedFields(set, found.type)
    const condition = conditionTyped(rules, flags['when-any'] ? 'any' : 'all', fields)
    if (typeof condition === 'string') throw new CliError('usage', `${condition}.`)
    const shown = flags['show-when'] !== undefined
    say(
      shown ? 'showWhen' : 'hideWhen',
      condition,
      `${shown ? 'asked' : 'not asked'} when ${describeWritten(condition)}`,
      '',
    )
  }
  if (flags['show-always']) {
    changes.showWhen = null
    changes.hideWhen = null
    said.push('  always asked')
  }
  return { changes, said }
}

/** A condition as a person reads it: `guests greaterThan 1 and topic equals Sales`. */
export function describeWritten(condition: WrittenCondition): string {
  const { match, rules } = writtenRules(condition)
  return rules
    .map((rule) => {
      const operator = operatorOf(rule)
      const value = operator && rule[operator]
      return [rule.field, operator, operator && /^is/.test(operator) ? '' : value]
        .filter((part) => part !== '' && part !== undefined)
        .join(' ')
    })
    .join(match === 'any' ? ' or ' : ' and ')
}
