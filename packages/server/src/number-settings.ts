import { NUMBER_SAYS, type NumberTaken, SETTINGS, type SettingName, setting } from './settings.ts'

const HOLDS: Record<NumberTaken, (value: number) => boolean> = {
  any: () => true,
  'above-0': (n) => Number.isFinite(n) && n > 0,
  'from-0': (n) => Number.isFinite(n) && n >= 0,
  'whole-from-0': (n) => Number.isInteger(n) && n >= 0,
  'whole-from-1': (n) => Number.isSafeInteger(n) && n >= 1,
  '0-to-1': (n) => n >= 0 && n <= 1,
}

/** The kinds for which an empty value is 0, as `Number('')` is, and not unset. */
const EMPTY_IS_ZERO: ReadonlySet<NumberTaken> = new Set(['any', 'whole-from-0'])

const NUMBERS = SETTINGS.filter((entry) => entry.kind === 'number').map((entry) => ({
  env: entry.env as SettingName,
  takes: entry.takes ?? 'any',
  config: entry.config,
}))

const fits = (value: unknown, takes: NumberTaken): boolean =>
  typeof value === 'number' && !Number.isNaN(value) && HOLDS[takes](value)

const at = (config: object, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>((held, key) => (held as Record<string, unknown> | undefined)?.[key], config)

/**
 * Each number setting given something it does not take, in the environment or in
 * `crombolo.config.ts`, as a sentence naming it. A site with any does not start.
 */
export function numberSettingProblems(
  config: object,
  env: Record<string, string | undefined> = Bun.env,
): string[] {
  return NUMBERS.flatMap(({ env: name, takes, config: path }) => {
    const raw = env[name]
    const given = path === undefined ? undefined : at(config, path)
    return [
      ...(raw === undefined || raw.trim() === '' || fits(Number(raw), takes)
        ? []
        : [`${name} is "${raw}": it is a ${NUMBER_SAYS[takes]}.`]),
      ...(given === undefined || fits(given, takes)
        ? []
        : [`${path} is ${String(given)} in crombolo.config.ts: it is a ${NUMBER_SAYS[takes]}.`]),
    ]
  })
}

/**
 * A number setting's value from the environment, undefined where it is unset or one the start
 * refuses.
 */
export function numberSetting(name: SettingName): number | undefined {
  const takes = NUMBERS.find(({ env }) => env === name)?.takes
  if (!takes) throw new Error(`${name} is not a number setting.`)
  const raw = setting(name)
  if (raw === undefined || (raw.trim() === '' && !EMPTY_IS_ZERO.has(takes))) return undefined
  const value = Number(raw)
  return fits(value, takes) ? value : undefined
}
