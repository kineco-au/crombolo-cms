/** Every command that changes something, and the least each is run with. */
import { loadCli } from '../../packages/cli/src/load.ts'

interface Input {
  required?: boolean
  type?: string
  options?: string[]
}
export interface Command {
  id: string
  hidden?: boolean
  spec?: { effects: string }
  access?: string
  workspaceUse?: string
  flags?: Record<string, Input>
  args?: Record<string, Input>
}

const { config } = await loadCli()
export const nameOf = (one: Command) => one.id.replaceAll(':', ' ')
/** `components new` and `assets new` need no sign-in, so they are named; other such are a machine's own. */
const MAKES_FILES = new Set(['components new', 'assets new'])
export const commands = (config.commands as unknown as Command[]).filter((one) => !one.hidden)
export const changing = commands.filter(
  (one) =>
    one.spec &&
    one.spec.effects !== 'read_only' &&
    (one.access !== 'none' || MAKES_FILES.has(nameOf(one))),
)
export const takes = (one: Command) =>
  'workspace' in (one.flags ?? {}) && 'new' in (one.flags ?? {})

/** The least it is run with: each argument and flag it cannot do without. */
export const least = (one: Command) => [
  ...one.id.split(':'),
  ...Object.values(one.args ?? {}).flatMap((arg) =>
    arg.required ? [arg.options?.[0] ?? 'made-up'] : [],
  ),
  ...Object.entries(one.flags ?? {}).flatMap(([name, flag]) =>
    flag.required
      ? [`--${name}`, ...(flag.type === 'boolean' ? [] : [flag.options?.[0] ?? '1'])]
      : [],
  ),
]
