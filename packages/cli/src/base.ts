/**
 * What every crombolo command shares (story 150): the output flag, the failure
 * envelope and exit codes, the audit entry, the description `crombolo
 * schema` publishes, and who it acts as (story 350). A command's `run()`
 * returns its result; in JSON mode that result is the output, and in text mode
 * the command says it as it goes.
 */
import type { AppAlias } from '@crombolo/core'
import { Command, Errors, Flags, type Interfaces } from '@oclif/core'
import { CliError, type ErrorKind, exitCodeOf, OUTCOMES, type OutcomeName } from './errors.ts'
import type * as ops from './operations/commands.ts'
import type { ProfileFlagValues } from './profiles/choose.ts'
import { askAgainOfRestores, type Io } from './support/site.ts'
import type { NamedWorkspace, WorkspaceUse } from './support/workspace-name.ts'

/** A field of one output record, in clispec's closed set of types. */
export interface OutputField {
  name: string
  type: 'string' | 'integer' | 'number' | 'boolean' | 'object' | 'array'
  nullable?: boolean
  description?: string
  enum?: readonly unknown[]
  fields?: readonly OutputField[]
  items?: Omit<OutputField, 'name'>
}

/** The clispec v0.3 properties of a command, beyond its args and flags. */
export interface CommandSpec {
  effects: 'read_only' | 'idempotent' | 'non_idempotent'
  outputKind?: 'data' | 'stream' | 'opaque'
  cardinality?: 'single' | 'bounded' | 'unbounded'
  outputFields?: readonly OutputField[]
  /** For a shape that depends on the input: `{}` says exactly that. */
  stdoutSchema?: Record<string, unknown>
  errors?: readonly ErrorKind[]
  outcomes?: readonly OutcomeName[]
  confirmationBypassArg?: string
  requiresTty?: boolean
  pagination?: { style: 'offset'; offsetArg: string; limitArg: string }
  fieldsArg?: string
  stability?: 'stable' | 'beta' | 'experimental' | 'deprecated'
}

/**
 * Whether a command needs someone signed in (story 350): `none` never does,
 * `site` does where the site's `cliAccess` is `sign-in`, and `person` always does.
 */
export type CommandAccess = 'none' | 'site' | 'person'

export interface AuditSpec {
  category: ops.CommandAudit['category']
  action: string
  entityType?: string
}

/** `-o json`, `-ojson`, `-o=json`, `--output json`, `--output=json` or `--json`, before any `--`. */
export function wantsJson(argv: readonly string[]): boolean {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string
    if (arg === '--') return false
    if (arg === '--json' || arg === '-ojson' || arg === '-o=json' || arg === '--output=json')
      return true
    if ((arg === '-o' || arg === '--output') && argv[i + 1] === 'json') return true
  }
  return false
}

export abstract class BaseCommand extends Command implements Io {
  static override baseFlags = {
    output: Flags.option({
      char: 'o',
      options: ['text', 'json'] as const,
      default: 'text' as const,
      summary: 'text for people; json for scripts, on stdout',
      helpGroup: 'GLOBAL',
    })(),
    json: Flags.boolean({ hidden: true, summary: 'the same as -o json' }),
  }

  static spec: CommandSpec
  static audit?: AuditSpec
  /** Undeclared, a command is taken to be `site`. */
  static access?: CommandAccess
  /** The back-office section its screen is in: a signed-in person needs one of these. */
  static section?: AppAlias | readonly AppAlias[]
  /** For administrators only, as the back office has it. */
  static adminOnly?: boolean
  /**
   * What it does with the workspace it takes (story 1120). Undeclared, one that changes nothing
   * reads there and any other changes something there.
   */
  static workspaceUse?: WorkspaceUse
  /** Works on a site that is only partly restored, where every other command is refused (story 1230). */
  static partlyRestored?: boolean

  /** The flag that names another site by its profile, where a command has one beside `--profile`. */
  static otherSite?: string

  /** Set by a command whose check found what it reports: the exit code, with no envelope. */
  protected outcome?: OutcomeName
  /** The entity an audit entry names, when the command acted on one. */
  protected auditKey?: string
  /** A dry run or a plan changes nothing, so it writes no audit entry. */
  protected changedNothing = false
  /** A hosted site audited the change itself, so this site's log has no entry for it. */
  protected auditedElsewhere = false

  override async init(): Promise<void> {
    await super.init()
    askAgainOfRestores()
    if ((this.constructor as typeof BaseCommand).access === 'none') return
    const [{ gate }, { readAccept }, { setProcessWriter }] = await Promise.all([
      import('./support/gate.ts'),
      import('./support/accept.ts'),
      import('@crombolo/data'),
    ])
    await gate(this, await this.gatedSites())
    // Story 789: what it writes to Main is held to what is scheduled, as a request's is.
    const { signedInPerson } = await import('./support/acting.ts')
    setProcessWriter({
      asked: signedInPerson() ?? 'operator',
      goesAhead: readAccept(this.argv),
      since: new Date(),
    })
  }

  /**
   * The site folders whose sign-in the command needs: this folder's, or the
   * one a folder profile names; none for a hosted site, which checks its own.
   */
  protected async gatedSites(): Promise<string[]> {
    const { sitesFor } = await import('./support/gate.ts')
    const command = this.constructor as typeof BaseCommand
    const flags = async () => (await super.parse(command)).flags
    if (command.otherSite) {
      const { checkOther } = await import('./profiles/choose.ts')
      checkOther((await flags())[command.otherSite] as string | undefined)
    }
    return sitesFor(command, async () => (await flags()) as ProfileFlagValues)
  }

  /** The flags as typed, with the workspace it works in; a flag that has gone is refused. */
  protected override async parse<
    F extends Interfaces.OutputFlags<Interfaces.FlagInput>,
    B extends Interfaces.OutputFlags<Interfaces.FlagInput>,
    A extends Interfaces.OutputArgs<Interfaces.ArgInput>,
  >(
    options?: Interfaces.Input<F, B, A>,
    argv = this.argv,
  ): Promise<Interfaces.ParserOutput<F, B, A>> {
    const parsed = await super.parse<F, B, A>(options, argv)
    const { inPlace } = await import('./support/workspace-name.ts')
    const place = inPlace(this.constructor as typeof BaseCommand, this.id ?? '', argv, parsed)
    if (place) this.workIn(place)
    return parsed
  }

  /** Where one that settles its own place reads: as named, else the environment's, else Main. */
  protected async readIn(flags: { workspace?: string }): Promise<void> {
    const { workspaceGiven } = await import('./support/workspace-name.ts')
    const given = workspaceGiven(flags)
    this.workIn(given)
    flags.workspace = given.workspace
  }

  #workingIn: string | undefined

  /** Says once where it works, where the environment chose it: beside JSON, on the error stream. */
  protected workIn({ workspace, fromEnvironment }: NamedWorkspace): void {
    if (!fromEnvironment || this.#workingIn === workspace) return
    this.#workingIn = workspace
    const says = `  In the workspace "${workspace}", from CROMBOLO_WORKSPACE.`
    const { outputKind } = (this.constructor as typeof BaseCommand).spec ?? {}
    if (this.jsonEnabled() || (outputKind ?? 'data') !== 'data') this.warning(says)
    else this.say(says)
  }

  override jsonEnabled(): boolean {
    return wantsJson(this.argv)
  }

  protected override logJson(json: unknown): void {
    process.stdout.write(`${JSON.stringify(json, null, 2)}\n`)
  }

  say = (line = ''): void => {
    this.log(line)
  }

  progress = (line: string): void => {
    process.stderr.write(`${line}\n`)
  }

  warning = (line: string): void => {
    process.stderr.write(`${line}\n`)
  }

  protected override async _run<T>(): Promise<T> {
    const result = await super._run<T>()
    if (this.outcome) this.exit(OUTCOMES[this.outcome].code)
    return result
  }

  protected override async catch(error: Error): Promise<never> {
    if (error instanceof Errors.ExitError) throw error
    // Loaded when something fails, so a command — or a plugin's — that succeeds
    // never pays for the site packages it knows how to name.
    const { classify, reportFailure } = await import('./classify.ts')
    const failure = classify(error)
    reportFailure(failure, this.jsonEnabled())
    throw new Errors.ExitError(exitCodeOf(failure.kind))
  }

  protected override async finally(error: Error | undefined): Promise<void> {
    const audit = (this.constructor as typeof BaseCommand).audit
    if (error || !audit || this.changedNothing || this.auditedElsewhere) return
    const [{ recordCommand }, { siteConfig }] = await Promise.all([
      import('./operations/commands.ts'),
      import('./support/site.ts'),
    ])
    const { signedIn } = await import('./support/acting.ts')
    const { restoreCutShort } = await import('@crombolo/server')
    const config = await siteConfig({ partlyRestored: true })
    if (restoreCutShort(config)) return
    await recordCommand(config, {
      ...audit,
      command: `crombolo ${(this.id ?? '').replaceAll(':', ' ')}`,
      entityKey: this.auditKey,
      by: signedIn(),
    })
  }

  /** A failure, as the command's own sentence. */
  protected fail(kind: ErrorKind, message: string, hint?: string, details?: unknown): never {
    throw new CliError(kind, message, { hint, details })
  }
}
