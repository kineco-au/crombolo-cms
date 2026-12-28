/**
 * Where the code a site's forms ran goes (story 751): each module of `handlers/` under
 * `components/lib/handlers/`, where an action reaches it, or beside the jobs where it reaches
 * code of the site's own outside `components/`; and the jobs that run it.
 */
import { posix } from 'node:path'
import type { SiteFunction } from './action.ts'
import { importsIn, movedText, type SiteFiles, targetsOf } from './code.ts'
import { quoted } from './words.ts'

/** What of the package a handler was made with, which `HANDLER_MODULE` has now. */
const HELPERS = [
  'FormEntry',
  'FormHandler',
  'FormHandlerContext',
  'FormHandlerRunResult',
  'FormValidator',
  'FormValidatorAnswer',
  'FormValues',
  'formHandler',
  'formValidator',
]
const SERVER = '@crombolo/crombolo/server'
const FOLDER = 'handlers/'
export const INSIDE = 'components/lib/handlers/'
const OUTSIDE = 'jobs/handlers/'

export class HandlerCode {
  readonly #code: SiteFiles

  constructor(
    code: SiteFiles,
    /** Every file in `handlers/`, those that are not code too. */
    readonly files: readonly string[],
  ) {
    this.#code = code
  }

  /** The modules of `handlers/` one reaches, itself among them. */
  reach(file: string, found = new Set<string>()): Set<string> {
    if (found.has(file)) return found
    found.add(file)
    for (const target of targetsOf(file, this.#code.get(file) ?? ''))
      if (target.startsWith(FOLDER) && this.files.includes(target)) this.reach(target, found)
    return found
  }

  /** Whether a module and all it reaches run from under `components/`. */
  inside(file: string): boolean {
    return [...this.reach(file)].every((one) => {
      const source = this.#code.get(one) ?? ''
      return importsIn(one, source).every(
        ({ typeOnly, specifier, target }) =>
          typeOnly ||
          (target === undefined
            ? !specifier.startsWith('#')
            : target.startsWith(FOLDER) || target.startsWith('components/')),
      )
    })
  }

  /** Where a module goes. */
  place(file: string): string {
    return (this.inside(file) ? INSIDE : OUTSIDE) + file.slice(FOLDER.length)
  }

  /** A function a form's file names, `crm.ts#tellCrm`. */
  named(run: string, jobs: string): SiteFunction {
    const [module = '', name = ''] = run.split('#')
    const file = `${FOLDER}${module}`
    return {
      name,
      file: this.place(file),
      inside: this.inside(file),
      job: `${jobs}.${name}`,
      source: [...this.reach(file)].map((one) => this.#code.get(one) ?? '').join('\n'),
    }
  }
}

/** A form as its handlers' code was typed by it, and is by its type. */
export interface TypedBy {
  /** Its file as it was, and its alias, which that exported. */
  was: string
  alias: string
  type: { alias: string; file: string }
  /** Its uploads of one file, which a handler is given as a list. */
  uploads: readonly string[]
}

/** A module of `handlers/` where it goes: its code as it was, and what it imports following it. */
export function handlerText(
  file: string,
  source: string,
  place: (path: string) => string,
  forms: readonly TypedBy[],
  helper: string,
): string {
  const self = place(file)
  const typed = new Map(forms.map((form) => [form.was, form]))
  let out = movedText(
    file,
    source,
    (path) => {
      const form = typed.get(path)
      return form ? form.type.file : path.startsWith(FOLDER) ? place(path) : path
    },
    self,
  )
  for (const { alias, type } of forms)
    if (alias !== type.alias)
      out = out.replace(
        new RegExp(
          `(import\\s+type\\s*\\{[^}]*?)\\b${alias}\\b([^}]*\\}\\s*from\\s*(['"])(?:(?!\\3)[^\\n])*${type.alias}\\.type\\.ts\\3)`,
        ),
        `$1${type.alias} as ${alias}$2`,
      )
  for (const { alias, uploads } of forms)
    if (uploads.length > 0)
      out = out.replace(
        new RegExp(
          `\\b(formHandler|formValidator|FormEntry|FormValues)<\\s*typeof ${alias}\\s*>`,
          'g',
        ),
        `$1<typeof ${alias}, { ${uploads.map((one) => `${one}?: readonly string[]`).join('; ')} }>`,
      )
  // What the package no longer has comes from the site's own module.
  const from = posix.relative(posix.dirname(self), helper)
  const beside = from.startsWith('.') ? from : `./${from}`
  return out.replace(
    /^import\s+(type\s+)?\{([^}]*)\}\s*from\s*(['"])@crombolo\/crombolo\/server\3;?[ \t]*$/m,
    (_all, type: string | undefined, names: string) => {
      const each = names
        .split(',')
        .map((one) => one.trim())
        .filter(Boolean)
      const ours = each.filter((one) => HELPERS.includes(one.replace(/^type\s+/, '')))
      const rest = each.filter((one) => !ours.includes(one))
      const line = (list: readonly string[], module: string) =>
        list.length === 0
          ? []
          : [`import ${type ?? ''}{ ${list.join(', ')} } from ${quoted(module)}`]
      return [...line(rest, SERVER), ...line(ours, beside)].join('\n')
    },
  )
}

/** The jobs that run the handlers' functions, each tried again as any job is. */
export function jobsText(file: string, runs: readonly SiteFunction[], helper: string): string {
  const here = posix.dirname(file)
  const beside = (path: string) => {
    const to = posix.relative(here, path)
    return to.startsWith('.') ? to : `./${to}`
  }
  const modules = new Map<string, string[]>()
  for (const run of runs) modules.set(run.file, [...(modules.get(run.file) ?? []), run.name])
  const imports = [
    `import type { JobInfo, SiteServices } from '@crombolo/crombolo/server'`,
    ...[
      ...[...modules].map(([path, names]) => ({
        from: beside(path),
        what: names.sort().map((name) => `${name} as ${name}Handler`),
      })),
      { from: beside(helper), what: ['type HandedEntry', 'handlerContext'] },
    ]
      .sort((a, b) => (a.from < b.from ? -1 : 1))
      .map(({ from, what }) => {
        const flat = `import { ${what.join(', ')} } from ${quoted(from)}`
        return flat.length <= 100
          ? flat
          : `import {\n${what.map((one) => `  ${one},\n`).join('')}} from ${quoted(from)}`
      }),
  ]
  const context = '{ site, job }: { site: SiteServices; job: JobInfo }'
  const jobs = runs.map(
    ({ name }) => `export async function ${name}(
  entry: HandedEntry<typeof ${name}Handler>,
  ${context},
) {
  const result = await ${name}Handler(entry, handlerContext(site, job.attempt, job.signal))
  if (result && !result.ok) throw new Error(result.error)
}`,
  )
  return `${imports.join('\n')}\n\n// What the site's forms do once they are sent, in the background: each is queued by a form's action.\n\n${jobs.join('\n\n')}\n`
}

/** The config with the jobs' module among its jobs, or undefined where it cannot be put there. */
export function configWithJobs(source: string, name: string, module: string): string | undefined {
  const lists = [...source.matchAll(/^([ \t]*)jobs\s*:\s*\{/gm)]
  let out: string
  if (lists.length === 1)
    out = source.replace(/^([ \t]*jobs\s*:\s*\{)([ \t]*)(\}?)/m, (_all, opening, _space, closed) =>
      closed ? `${opening} ${name} }` : `${opening} ${name},${_space || ''}`,
    )
  else if (
    lists.length === 0 &&
    !/\bjobs\b/.test(source.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ''))
  ) {
    const opens = [...source.matchAll(/\bdefineConfig\(\{|^export default \{/gm)]
    if (opens.length !== 1) return undefined
    const at = (opens[0]?.index ?? 0) + (opens[0]?.[0].length ?? 0)
    const rest = source.slice(at)
    out = /^\s*\}/.test(rest)
      ? `${source.slice(0, at)}\n  jobs: { ${name} },\n${rest.trimStart()}`
      : `${source.slice(0, at)}\n  jobs: { ${name} },${rest}`
  } else return undefined
  const line = `import * as ${name} from ${quoted(module)}\n`
  const imports = [...out.matchAll(/^import\s[\s\S]*?(?:'[^'\n]+'|"[^"\n]+");?[ \t]*\n/gm)]
  const last = imports.at(-1)
  return last
    ? out.slice(0, last.index + last[0].length) + line + out.slice(last.index + last[0].length)
    : `${line}\n${out}`
}

/** `HANDLER_MODULE`: what the site's handlers and validators are typed by, and given. */
export const HANDLER_MODULE_TEXT = `import type { PropertiesOfType } from '@crombolo/crombolo/schema'
import type { SiteServices } from '@crombolo/crombolo/server'

/** A form's answers, by its type's fields; \`Lists\` are those given as a list, an upload among them. */
export type FormValues<Type, Lists = unknown> = Readonly<
  Omit<PropertiesOfType<Type>, keyof Lists> & Lists
>

/** What a form was sent, as its handlers and its validator are given it. */
export interface FormEntry<Type, Lists = unknown> {
  form: { key: string; alias: string; name: string }
  values: FormValues<Type, Lists>
  /** The names of the choices made, where a form's choices have them. */
  labels: Readonly<Record<string, readonly string[]>>
  /** Null for a validator, and for a form that keeps no entries. */
  entryId: string | null
}

type Address = { email: string; name?: string }

/** What a handler may do. */
export interface FormHandlerContext {
  /** From 1. */
  attempt: number
  signal: AbortSignal
  fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>
  sendEmail(message: {
    to: Address[]
    cc?: Address[]
    bcc?: Address[]
    replyTo?: Address
    from?: Address
    subject: string
    text?: string
  }): Promise<{ ok: true; id: null } | { ok: false; error: string }>
  log: Record<
    'info' | 'warn' | 'error',
    (message: string, properties?: Record<string, unknown>) => void
  >
}

export type FormHandlerRunResult = { ok: true } | { ok: false; error: string; retry?: boolean }
export type FormValidatorAnswer = string | Readonly<Record<string, string>> | undefined

type Answer<Value> = Value | undefined | Promise<Value | undefined>

export type FormHandler<Type = unknown, Lists = unknown> = (
  entry: FormEntry<Type, Lists>,
  context: FormHandlerContext,
) => Answer<FormHandlerRunResult>

export type FormValidator<Type = unknown, Lists = unknown> = (
  entry: FormEntry<Type, Lists>,
) => Promise<FormValidatorAnswer>

/** What a handler takes, as a job is handed it. */
export type HandedEntry<Handler extends (...args: never[]) => unknown> = Parameters<Handler>[0]

/** Something a form does once it is sent, or approved. */
export const formHandler = <Type, Lists = unknown>(run: FormHandler<Type, Lists>) => run

/** A form's own check: nothing, a message for the whole form, or one for each field it names. */
export const formValidator =
  <Type, Lists = unknown>(
    check: (entry: FormEntry<Type, Lists>) => FormValidatorAnswer | Promise<FormValidatorAnswer>,
  ): FormValidator<Type, Lists> =>
  async (entry) => {
    try {
      const wrong = await check(entry)
      return wrong && Object.keys(wrong).length > 0 ? wrong : undefined
    } catch (error) {
      console.error(\`\${entry.form.name} could not be checked:\`, error)
      return 'This form cannot be sent just now. Please try again later.'
    }
  }

/** What a handler is given beside the entry, wherever it runs. */
export function handlerContext(
  site: SiteServices,
  attempt: number,
  signal: AbortSignal,
): FormHandlerContext {
  const emails = (list: Address[] = []) => list.map(({ email }) => email)
  const say =
    (level: 'info' | 'warn' | 'error') =>
    (message: string, properties?: Record<string, unknown>) =>
      console[level](message, ...(properties ? [properties] : []))
  return {
    attempt,
    signal,
    fetch: (input, init) => fetch(input, { signal, ...init }),
    async sendEmail(message) {
      const sent = await site.email.send({
        to: emails(message.to),
        cc: emails(message.cc),
        bcc: emails(message.bcc),
        replyTo: message.replyTo?.email,
        from: message.from?.email,
        subject: message.subject,
        body: message.text ?? '',
      })
      return sent.isOk() ? { ok: true, id: null } : { ok: false, error: sent.message ?? 'It was not sent.' }
    },
    log: { info: say('info'), warn: say('warn'), error: say('error') },
  }
}
`

/** Why a handler's code cannot be given what it was; undefined where it can. */
export const cannotRun = ({ name, source }: SiteFunction): string | undefined =>
  /\bsendEmail\b/.test(source) && /\b(?:html|attachments)\s*[:,}]/.test(source)
    ? `\`${name}\` sends an e-mail with HTML or attachments of its own`
    : undefined
