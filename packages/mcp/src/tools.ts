/**
 * The site's commands as MCP tools (story 643): one tool per command a set
 * covers, its input schema from its args and flags, its output schema from its
 * output fields, and MCP's hints from its effects. Pure: the commands are
 * described to it, so neither the CLI nor the server is loaded here.
 */

/** An arg or flag as the CLI describes it (clispec v0.3). */
export interface CommandArg {
  /** `page` for a positional; `--descendants` for a flag. */
  name: string
  type: string
  required?: boolean
  enum?: readonly unknown[]
  default?: unknown
  description?: string
}

/** An output field as the CLI describes it. */
export interface CommandField {
  name?: string
  type: string
  nullable?: boolean
  enum?: readonly unknown[]
  description?: string
  fields?: readonly CommandField[]
  items?: CommandField
}

/** What a tool is made from: a command, as the CLI describes it, and who may run it. */
export interface CommandInfo {
  /** `content publish` */
  name: string
  description: string
  effects: 'read_only' | 'idempotent' | 'non_idempotent'
  /** `none` is a machine's own command, never a tool. */
  access: 'none' | 'site' | 'person'
  args?: readonly CommandArg[]
  output_fields?: readonly CommandField[]
  output_kind?: string
  cardinality?: string
  requires_tty?: boolean
}

export type ToolSet = 'read' | 'content' | 'all'
export const TOOL_SETS: readonly ToolSet[] = ['read', 'content', 'all']
export const DEFAULT_TOOL_SET: ToolSet = 'content'

/** The topics the `content` set changes; every read is in it too. */
export const CONTENT_TOPICS: ReadonlySet<string> = new Set([
  'content',
  'media',
  'translation',
  'inbox',
  'approvals',
  'recycle-bin',
  'dictionary',
  'seo',
])

/**
 * Story 676: commands of another topic the `content` set offers. A page a workflow covers is
 * changed in a workspace, then sent for approval, so its sending and withdrawing go with it.
 */
export const CONTENT_COMMANDS: ReadonlySet<string> = new Set([
  'workspace send',
  'workspace withdraw',
  'workspace request',
  'workspace send-back',
  'changes send',
  'changes withdraw',
  'changes request',
])

/**
 * The last word of a command that changes something, and whether it can be undone. A command
 * whose verb is in neither list fails `tests/mcp-tools.test.ts`, so a new verb is decided on.
 */
export const DESTRUCTIVE_VERBS: ReadonlySet<string> = new Set([
  'delete',
  'remove',
  'purge',
  'revert',
  'restore',
  'rollback',
  'discard',
  'empty',
  'clear',
  'unlink',
  'untrust',
  'revoke',
  'disable',
  'off',
  'cancel',
  'unset',
  'reset-password',
  'reset-2fa',
  'abandon',
  'give-up',
  'prune',
  'drop',
  'rotate',
  'withdraw',
  'reject',
  'uninstall',
  'unshare',
  'end',
])

export const UNDOABLE_VERBS: ReadonlySet<string> = new Set([
  'add',
  'bring-back',
  'new',
  'update',
  'set',
  'move',
  'copy',
  'sort',
  'rename',
  'publish',
  'unpublish',
  'unschedule',
  'schedule',
  'import',
  'export',
  'send',
  'request',
  'collect',
  'mark',
  'merge',
  'apply',
  'sync',
  'expect',
  'link',
  'refresh',
  'enable',
  'on',
  'unlock',
  'invite',
  'trust',
  'retry',
  'read',
  'email',
  'connect',
  'match',
  'stock',
  'fetch',
  'create',
  'open',
  'close',
  'share',
  'join',
  'leave',
  'answer',
  'accept',
  'approve',
  'decline',
  'reply',
  'resolve',
  'settle',
  'reopen',
  'comment',
  'pause',
  'resume',
  'rebuild',
  'build',
  'stage',
  'undo',
  'permissions',
  // Story 602: the tool that counts visits, and a website left out of counting or put back.
  'count',
  'leave-out',
  'put-back',
  'sections',
  'groups',
  'push',
  'pull',
  'run',
  'restart',
  'upgrade',
  'definitions',
  'install',
  'generate',
  'init',
  'migrate',
  'sign',
  'start',
  'switch',
  'check',
  'reindex',
  'requeue',
  'send-back',
  'edit',
  'keep',
  'grant',
  'root',
  'settings',
  'lock',
  'deploy',
  'key',
  'urls',
  'address',
  'records',
  'intercept',
])

const FLAG_SKIPPED = new Set(['--profile', '--env', '--stdin', '--output', '--json'])

/**
 * Over HTTP a command runs on the site's own machine, so nothing may name a file
 * there: these flags are left out of a tool, and a command that reads or writes a
 * file by name (`FILE_ARGS`, or one of `FILE_COMMANDS`) is no tool at all.
 */
export const REMOTE_DROPPED_FLAGS: ReadonlySet<string> = new Set([
  '--set-file',
  '--file',
  '--csv',
  '--scratch',
])
export const FILE_ARGS: ReadonlySet<string> = new Set([
  'file',
  'dir',
  'bundle',
  '--out',
  '--code-into',
])
export const FILE_COMMANDS: ReadonlySet<string> = new Set(['media import', 'changes stage'])

/** Whether a command reads or writes a file named in its args, so is no tool over HTTP. */
export const touchesFiles = (command: CommandInfo): boolean =>
  FILE_COMMANDS.has(command.name) || (command.args ?? []).some((arg) => FILE_ARGS.has(arg.name))

/** `content publish` → `content_publish`; `recycle-bin empty` → `recycle_bin_empty`. */
export const toolName = (command: string): string => command.replace(/[\s-]+/g, '_')

/** A flag's property in a tool's input: `--without-approval` → `without_approval`. */
export const propertyName = (arg: string): string => arg.replace(/^--/, '').replace(/-/g, '_')

export const verbOf = (command: string): string => command.split(' ').at(-1) ?? command

/**
 * Commands destructive whatever their verb says. `workspace undo` deletes a page or file the
 * workspace made, where `domains undo` does not; `workspace copy` replaces the target's own
 * change, and with `--move` undoes it in the first workspace (story 678); `workspace update`
 * replaces the workspace's copy of an item with Main's, `--keep main` its own edits (story 679).
 * `workspace records --clear` destroys a person's temporary records (story 734).
 */
export const DESTRUCTIVE_COMMANDS: ReadonlySet<string> = new Set([
  'workspace undo',
  'workspace copy',
  'workspace update',
  'workspace records',
])

export function isDestructive(command: Pick<CommandInfo, 'name' | 'effects'>): boolean {
  return (
    command.effects !== 'read_only' &&
    (DESTRUCTIVE_VERBS.has(verbOf(command.name)) || DESTRUCTIVE_COMMANDS.has(command.name))
  )
}

/** Commands for the machine the site runs on, beyond those that declare `access: none`. */
export const MACHINE_COMMANDS: ReadonlySet<string> = new Set(['database move'])

/** Whether a set offers a command. Commands for the machine itself and streams are in no set. */
export function inSet(command: CommandInfo, set: ToolSet): boolean {
  if (command.access === 'none' || MACHINE_COMMANDS.has(command.name) || command.requires_tty)
    return false
  if ((command.output_kind ?? 'data') !== 'data') return false
  if (command.effects === 'read_only') return true
  if (set === 'read') return false
  if (set === 'all') return true
  return CONTENT_TOPICS.has(command.name.split(' ')[0] ?? '') || CONTENT_COMMANDS.has(command.name)
}

/** The sets a site's remote access allows: each level the ones before it. */
export function setsAllowed(level: 'off' | 'read' | 'content' | 'all'): ToolSet[] {
  return level === 'off' ? [] : TOOL_SETS.slice(0, TOOL_SETS.indexOf(level) + 1)
}

type Schema = Record<string, unknown>

function argSchema(arg: CommandArg): Schema {
  const base: Schema =
    arg.type === 'boolean'
      ? { type: 'boolean' }
      : arg.type === 'integer'
        ? { type: 'integer' }
        : arg.type === 'string[]'
          ? { type: 'array', items: { type: 'string' } }
          : { type: 'string' }
  return {
    ...base,
    ...(arg.enum && arg.type !== 'string[]' ? { enum: [...arg.enum] } : {}),
    ...(arg.default !== undefined ? { default: arg.default } : {}),
    ...(arg.description ? { description: arg.description } : {}),
  }
}

function fieldSchema(field: CommandField): Schema {
  const type = field.type === 'number' ? 'number' : field.type
  const schema: Schema = {
    type: field.nullable ? [type, 'null'] : type,
    ...(field.description ? { description: field.description } : {}),
  }
  if (field.type === 'object' && field.fields?.length)
    schema.properties = Object.fromEntries(
      field.fields.map((f) => [f.name ?? '', fieldSchema(f)] as const),
    )
  if (field.type === 'array') schema.items = field.items ? fieldSchema(field.items) : {}
  return schema
}

export interface Tool {
  name: string
  /** The command it runs, `content publish`. */
  command: string
  description: string
  inputSchema: Schema
  outputSchema?: Schema
  annotations: {
    title: string
    readOnlyHint: boolean
    destructiveHint: boolean
    idempotentHint: boolean
    openWorldHint: false
  }
  /** Positional args, in the order the command takes them. */
  positionals: string[]
}

export function toolOf(command: CommandInfo, options: { remote?: boolean } = {}): Tool {
  const args = (command.args ?? []).filter(
    (arg) => !FLAG_SKIPPED.has(arg.name) && !(options.remote && REMOTE_DROPPED_FLAGS.has(arg.name)),
  )
  const properties = Object.fromEntries(args.map((arg) => [propertyName(arg.name), argSchema(arg)]))
  const required = args.filter((arg) => arg.required).map((arg) => propertyName(arg.name))
  const fields = command.output_fields
  const readOnly = command.effects === 'read_only'
  return {
    name: toolName(command.name),
    command: command.name,
    description: command.description,
    inputSchema: {
      type: 'object',
      properties,
      ...(required.length ? { required } : {}),
      additionalProperties: false,
    },
    ...(fields?.length && command.cardinality !== 'unbounded'
      ? {
          outputSchema: {
            type: 'object',
            properties: Object.fromEntries(fields.map((f) => [f.name ?? '', fieldSchema(f)])),
          },
        }
      : {}),
    annotations: {
      title: command.name,
      readOnlyHint: readOnly,
      destructiveHint: isDestructive(command),
      idempotentHint: readOnly || command.effects === 'idempotent',
      openWorldHint: false,
    },
    positionals: args.filter((arg) => !arg.name.startsWith('--')).map((arg) => arg.name),
  }
}

/**
 * The tools a set offers. `hosted` keeps those whose command takes `--profile`;
 * `remote`, for the site's own endpoint, those that name no file on its machine.
 */
export function toolsFor(
  commands: readonly CommandInfo[],
  set: ToolSet,
  options: { hosted?: boolean; remote?: boolean } = {},
): Tool[] {
  return commands
    .filter((command) => inSet(command, set))
    .filter(
      (command) => !options.hosted || (command.args ?? []).some((a) => a.name === '--profile'),
    )
    .filter((command) => !options.remote || !touchesFiles(command))
    .map((command) => toolOf(command, options))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export class ToolInputError extends Error {}

/** The command line a call runs: the command, its positionals, then its flags, and `-o json`. */
export function argvFor(tool: Tool, input: Record<string, unknown> = {}): string[] {
  const properties = tool.inputSchema.properties as Record<string, Schema>
  const argv = tool.command.split(' ')
  const flags: string[] = []
  for (const [name, value] of Object.entries(input)) {
    const schema = properties[name]
    if (!schema) throw new ToolInputError(`${tool.name} takes no "${name}".`)
    if (value === undefined || value === null) continue
    if (tool.positionals.includes(name)) continue
    const flag = `--${name.replace(/_/g, '-')}`
    if (schema.type === 'boolean') {
      if (typeof value !== 'boolean') throw new ToolInputError(`"${name}" is true or false.`)
      if (value) flags.push(flag)
      else if (String(schema.description ?? '').includes(`--no-${name.replace(/_/g, '-')}`))
        flags.push(`--no-${name.replace(/_/g, '-')}`)
    } else if (Array.isArray(value)) {
      for (const item of value) flags.push(`${flag}=${String(item)}`)
    } else flags.push(`${flag}=${String(value)}`)
  }
  const positionals: string[] = []
  for (const name of tool.positionals) {
    const value = input[name]
    if (value === undefined || value === null) break
    positionals.push(String(value))
  }
  const missing = ((tool.inputSchema.required as string[] | undefined) ?? []).filter(
    (name) => input[name] === undefined || input[name] === null,
  )
  if (missing.length) throw new ToolInputError(`${tool.name} needs ${missing.join(', ')}.`)
  // After `--`, a value that starts with a dash is still a value, never a flag.
  return [...argv, ...flags, '-o', 'json', ...(positionals.length ? ['--', ...positionals] : [])]
}
