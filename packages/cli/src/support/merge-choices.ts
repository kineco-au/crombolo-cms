/**
 * Story 696: an extension's choices on a merge at the command line: `--choice <choice>=<option>`,
 * repeatable, the default where left out; what was chosen, as lines and as `-o json` carries it.
 */
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import type { Io } from './site.ts'

export const choiceFlag = Flags.string({
  summary:
    "an extension's choice for the merge, as <choice>=<option>; repeatable; its default where left out",
  multiple: true,
  helpValue: '<choice>=<option>',
})

/** A choice as a merge recorded it. */
export interface RecordedChoice {
  key: string
  label: string
  option: string
  optionLabel: string
  default: boolean
}

export const choicesField = {
  name: 'choices',
  type: 'array',
  items: { type: 'object' },
  description: "each extension's choice for the merge, default where nobody answered (story 696)",
} as const

/** `--choice` values as the site takes them, `{ "<choice>": "<option>" }`. Pure. */
export function choicesOf(
  values: readonly string[] | undefined,
): Record<string, string> | undefined {
  if (!values || values.length === 0) return undefined
  const out: Record<string, string> = {}
  for (const value of values) {
    const at = value.indexOf('=')
    if (at <= 0 || at === value.length - 1)
      throw new CliError('usage', `Give --choice as <choice>=<option>, not "${value}".`)
    out[value.slice(0, at).trim()] = value.slice(at + 1).trim()
  }
  return out
}

/** Each choice on a line: "Release  Publish now (default)". */
export function sayChoices(
  io: Io,
  choices: ReadonlyArray<{ label: string; optionLabel: string; default: boolean }> | undefined,
): void {
  for (const c of choices ?? [])
    io.say(`    ${c.label}  ${c.optionLabel}${c.default ? ' (default)' : ''}`)
}
