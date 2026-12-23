/**
 * A generation's server actions (story 644): the modules under
 * `components/actions/`, loaded from the same snapshot as the views that use
 * them. docs/actions.md, "Server actions".
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ACTIONS_DIR, type ServerAction } from '@crombolo/common'
import { rememberActionIds } from './action-ids.ts'
import { decisionOf, type EntryDecision } from './entry-decisions.ts'
import type { TypeSaid } from './site-entries.ts'

/** The export a module may give to stop what it started, called when its generation is retired. */
export const DISPOSE_EXPORT = 'dispose'

/** What runs when an entry of a type is approved or rejected (story 745). */
export interface DecisionFunction {
  /** Its module's path and its name, as an action's id is; nothing answers at it. */
  id: string
  /** Its file, as a problem names it. */
  file: string
  on: EntryDecision
  type: TypeSaid
  run: unknown
}

/** A generation's actions, by id and by function. */
export interface GenerationActions {
  ids: readonly string[]
  /** What the modules give to run on a decision, which are no actions. */
  decisions: readonly DecisionFunction[]
  idOf(action: unknown): string | undefined
  byId(id: string): ServerAction | undefined
  /** What stops a generation's actions being served: each names its file. */
  problems: string[]
  /** Something started at a module's top level, with its file and line. */
  warnings: string[]
  /** Calls each module's `dispose()`; an error in one is handed to `log` and stops nothing else. */
  dispose(log: (message: string) => void): Promise<void>
}

const MODULE = /\.(ts|tsx|js|jsx)$/
const NAME = /^[A-Za-z0-9_-]+$/

/** Whether a folder or module under `components/actions/` may have this name, without its extension. */
export const isActionName = (name: string): boolean => NAME.test(name)

/** The modules under a folder of server code, in a stable order. */
export function modulesIn(root: string, dir = root, out: string[] = []): string[] {
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) modulesIn(root, path, out)
    else if (MODULE.test(name) && !name.endsWith('.d.ts')) out.push(path)
  }
  return out
}

/**
 * The actions under `<dir>/actions/`: each export of each module is one, its id
 * the module's path there and the export's name (`cart.add`, `shop/cart.add`).
 * Registered for rendering only when nothing is wrong with them.
 */
export async function loadActions(dir: string): Promise<GenerationActions> {
  const root = join(dir, ACTIONS_DIR)
  const byId = new Map<string, ServerAction>()
  const ids = new Map<unknown, string>()
  const disposers: Array<{ file: string; dispose: () => unknown }> = []
  const problems: string[] = []
  const warnings: string[] = []
  const files = existsSync(root) ? modulesIn(root) : []
  const fileOf = new Map<string, string>()
  const decisions: DecisionFunction[] = []

  for (const path of files) {
    const shown = `components/${ACTIONS_DIR}/${relative(root, path).split(sep).join('/')}`
    const key = relative(root, path).split(sep).join('/').replace(MODULE, '')
    const bad = key.split('/').find((part) => !isActionName(part))
    if (bad !== undefined) {
      problems.push(
        bad.includes('.')
          ? `${shown}: "${bad}" has a dot in its name; an action's id is the module's path, a dot, and the export's name.`
          : `${shown}: "${bad}" may hold only letters, digits, - and _, as it is part of the action's address.`,
      )
      continue
    }
    for (const found of startedAtTopLevel(readFileSync(path, 'utf8')))
      warnings.push(
        `${shown}:${found.line} starts ${found.what} when it loads. An action module is loaded again with every change to the components, so this runs again each time; start it inside the action, or stop it in dispose().`,
      )
    let exports: Record<string, unknown>
    try {
      exports = (await import(pathToFileURL(path).href)) as Record<string, unknown>
    } catch (error) {
      problems.push(`${shown} did not load: ${(error as Error).message.trim()}`)
      continue
    }
    for (const [name, action] of Object.entries(exports)) {
      if (name === DISPOSE_EXPORT) {
        if (typeof action === 'function')
          disposers.push({ file: shown, dispose: action as () => unknown })
        else problems.push(`${shown}: dispose is not a function.`)
        continue
      }
      const id = `${key}.${name}`
      if (typeof action !== 'function') {
        problems.push(
          `${shown}: "${id}" is not a function. Every export of an action module is an action, so move anything else to a module of its own.`,
        )
        continue
      }
      const decided = decisionOf(action)
      if (decided) {
        const type = JSON.stringify(decided.type)
        const same = decisions.find((d) => d.on === decided.on && JSON.stringify(d.type) === type)
        if (same)
          problems.push(
            `${shown}: "${same.id}" and "${id}" both run when an entry of "${decided.type.name}" is ${decided.on}. Keep one.`,
          )
        else decisions.push({ id, file: shown, ...decided, run: action })
        continue
      }
      const twin = fileOf.get(id)
      if (twin) {
        problems.push(`${shown} and ${twin} both answer as "${id}".`)
        continue
      }
      const listed = ids.get(action)
      if (listed) {
        problems.push(`${shown}: one function is two actions, "${listed}" and "${id}".`)
        continue
      }
      fileOf.set(id, shown)
      ids.set(action, id)
      byId.set(id, action as ServerAction)
    }
  }

  if (problems.length === 0) rememberActionIds(ids)
  return {
    ids: [...byId.keys()],
    decisions,
    idOf: (action) => ids.get(action),
    byId: (id) => byId.get(id),
    problems,
    warnings,
    async dispose(log) {
      for (const { file, dispose } of disposers) {
        try {
          await dispose()
        } catch (error) {
          log(`${file}: dispose() failed: ${(error as Error)?.message ?? String(error)}`)
        }
      }
    },
  }
}

/** What started at a module's top level, and how to say it. */
const STARTS: Array<{ pattern: RegExp; what: string }> = [
  { pattern: /\b(setInterval|setTimeout|setImmediate)\s*\(/g, what: 'a timer' },
  { pattern: /(\baddEventListener|\.on|\.once|\bprocess\.on)\s*\(/g, what: 'a listener' },
  {
    pattern:
      /\bnew\s+(WebSocket|EventSource|Pool|Client|Worker)\s*\(|\b(Bun\.(connect|listen|serve)|connect|createConnection|createPool|createClient)\s*\(/g,
    what: 'a connection',
  },
]

/**
 * Timers, listeners and connections a module starts as it loads: those at its
 * top level, not inside a function. Read from the source, so a plain case is
 * caught and a clever one is not; it warns, and never refuses.
 */
export function startedAtTopLevel(source: string): Array<{ line: number; what: string }> {
  const code = blankOut(source)
  const found: Array<{ line: number; what: string }> = []
  // Where each top-level statement starts, and whether it is a function by then.
  const depthAt = new Int32Array(code.length + 1)
  let depth = 0
  for (let index = 0; index < code.length; index++) {
    const char = code[index]
    if (char === '{' || char === '(' || char === '[') depth++
    else if (char === '}' || char === ')' || char === ']') depth = Math.max(0, depth - 1)
    depthAt[index + 1] = depth
  }
  for (const { pattern, what } of STARTS) {
    for (const match of code.matchAll(pattern)) {
      const at = match.index ?? 0
      if (depthAt[at] !== 0) continue
      // A top-level statement that defines a function holds the call for later.
      let start = at
      while (start > 0 && !(depthAt[start] === 0 && /[;\n}]/.test(code[start - 1] as string)))
        start--
      const statement = code.slice(start, at)
      if (/=>|\bfunction\b/.test(statement)) continue
      found.push({ line: source.slice(0, at).split('\n').length, what })
    }
  }
  return found.sort((a, b) => a.line - b.line)
}

/** The source with comments and strings blanked, lines kept, so a pattern never matches inside one. */
function blankOut(source: string): string {
  const token =
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\[\s\S]|[^`\\])*`/g
  return source.replace(token, (text) => text.replace(/[^\n]/g, ' '))
}
