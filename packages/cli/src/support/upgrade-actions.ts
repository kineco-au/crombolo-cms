/**
 * Story 646: moves a site's server actions from `actions/`, where they were kept before
 * 0.104, into `components/actions/`, rewriting what imports them, and takes `actions` out
 * of the config and `#actions/*` out of `package.json`. All of it or nothing: a module
 * already in `components/actions/`, or an import that cannot follow, moves nothing.
 * docs/packaging-and-upgrades.md, "Server actions in their old place".
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { quotedPath } from '@crombolo/core'
import {
  ACTIONS_BEFORE_DIR,
  ACTIONS_BEFORE_IMPORT,
  type ActionsBefore,
  actionsBefore,
  type CromboloConfig,
  filesBelow,
  hasActionsBefore,
} from '@crombolo/server'

/** A file that imports the old place, and the modules it reaches. */
export interface ActionsImporter {
  file: string
  modules: string[]
}

/** Why the move cannot be made: a file and what stops it. */
export interface ActionsBlock {
  file: string
  reason: string
}

/** What the move would do, or why it would do nothing. */
export interface ActionsMovePlan {
  found: ActionsBefore
  /** Each file in `actions/` and where it goes, relative to the site. */
  moves: { from: string; to: string }[]
  /** The files outside `actions/` that import it. */
  importers: ActionsImporter[]
  /** What stops the move; when any, nothing is written. */
  blocks: ActionsBlock[]
  /** Every file written, by path relative to the site, and its new text. */
  writes: Map<string, string>
}

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/
const SKIP = new Set(['node_modules', '.git', '.crombolo', '.cache', 'output', 'dist', 'build'])
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])((?:(?!\2)[^\n])+)\2/g
const posix = (path: string) => path.split(sep).join('/')
const inside = (root: string, path: string) => {
  const rel = relative(root, path)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/** The site's code, every file but those its config keeps for other things. */
function siteCode(config: CromboloConfig): string[] {
  const kept = [
    config.componentsCacheDir,
    config.mediaDir,
    config.logsDir,
    config.backupsDir,
    config.publicDir,
  ]
  const out: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (SKIP.has(entry.name) || kept.some((k) => k && resolve(k) === resolve(path))) continue
        walk(path)
      } else if (entry.isFile() && CODE.test(entry.name)) out.push(path)
    }
  }
  walk(config.siteDir)
  return out.sort()
}

/** A relative specifier from one file to another, as an import writes it. */
function specifierTo(fromFile: string, target: string): string {
  const rel = posix(relative(dirname(fromFile), target))
  return rel.startsWith('.') ? rel : `./${rel}`
}

/** What the move would do to a site, written nowhere. */
export function planActionsMove(config: CromboloConfig): ActionsMovePlan {
  const site = config.siteDir
  const found = actionsBefore(config)
  const oldDir = join(site, ACTIONS_BEFORE_DIR)
  const newDir = join(config.componentsDir, 'actions')
  const plan: ActionsMovePlan = { found, moves: [], importers: [], blocks: [], writes: new Map() }
  if (!hasActionsBefore(found)) return plan
  const moved = (path: string) =>
    inside(oldDir, path) ? join(newDir, relative(oldDir, path)) : path
  for (const from of found.modules) {
    const fromPath = join(site, from)
    const toPath = moved(fromPath)
    const to = posix(relative(site, toPath))
    if (existsSync(toPath)) {
      if (from.endsWith('/.gitkeep')) continue
      plan.blocks.push({ file: to, reason: `is already there, so ${from} cannot move to it` })
      continue
    }
    plan.moves.push({ from, to })
  }
  // An old specifier's target on disk, or undefined for one that is not the old place's.
  const oldTarget = (file: string, spec: string): string | undefined => {
    if (spec.startsWith(ACTIONS_BEFORE_IMPORT))
      return join(oldDir, spec.slice(ACTIONS_BEFORE_IMPORT.length))
    if (!spec.startsWith('.')) return undefined
    return resolve(dirname(file), spec)
  }
  for (const file of siteCode(config)) {
    const text = readFileSync(file, 'utf8')
    const inOld = inside(oldDir, file)
    const newFile = moved(file)
    const reached = new Set<string>()
    const next = text.replace(SPECIFIER, (whole, lead: string, quote: string, spec: string) => {
      const target = oldTarget(file, spec)
      if (target === undefined) return whole
      const targetIsOld = inside(oldDir, target)
      if (!inOld && !targetIsOld) return whole
      if (targetIsOld && !inOld)
        reached.add(posix(relative(oldDir, target)).replace(/\.(tsx?|jsx?|mjs)$/, ''))
      const to = moved(target)
      // A module moved into the views reaches only what is among them (story 644).
      if (inOld && !inside(config.componentsDir, to) && !spec.startsWith(ACTIONS_BEFORE_IMPORT))
        plan.blocks.push({
          file: posix(relative(site, file)),
          reason: `imports ${spec}, outside components/, which a module in components/actions/ cannot reach`,
        })
      return `${lead}${quotedPath(specifierTo(newFile, to), quote)}`
    })
    if (!inOld && reached.size > 0 && file !== join(site, 'crombolo.config.ts'))
      plan.importers.push({ file: posix(relative(site, file)), modules: [...reached].sort() })
    if (next !== text) plan.writes.set(posix(relative(site, newFile)), next)
  }
  // The config: its `actions` list goes, and the imports that only fed it.
  const configFile = join(site, 'crombolo.config.ts')
  if (found.config) {
    const key = 'crombolo.config.ts'
    const before =
      plan.writes.get(key) ?? (existsSync(configFile) ? readFileSync(configFile, 'utf8') : '')
    const without = withoutActionsKey(before)
    if (without === undefined)
      plan.blocks.push({
        file: key,
        reason: 'lists actions in a way this cannot take out: remove `actions` from it by hand',
      })
    else plan.writes.set(key, withoutUnusedActionImports(without, configFile, newDir))
  }
  if (found.packageImport) {
    const file = join(site, 'package.json')
    const raw = readFileSync(file, 'utf8')
    const pkg = JSON.parse(raw) as { imports?: Record<string, unknown> }
    for (const key of Object.keys(pkg.imports ?? {}))
      if (key.startsWith(ACTIONS_BEFORE_IMPORT)) delete pkg.imports?.[key]
    if (pkg.imports && Object.keys(pkg.imports).length === 0) delete pkg.imports
    const indent = /^\{\n(\s+)"/.exec(raw)?.[1] ?? '  '
    plan.writes.set('package.json', `${JSON.stringify(pkg, null, indent)}\n`)
  }
  plan.blocks = [...new Map(plan.blocks.map((b) => [`${b.file} ${b.reason}`, b])).values()]
  return plan
}

/** The config's text without its `actions` property, or undefined where it is not plainly there. */
export function withoutActionsKey(text: string): string | undefined {
  const match = /^([ \t]*)actions\s*:\s*/m.exec(text)
  if (!match) return undefined
  let i = match.index + match[0].length
  let depth = 0
  for (; i < text.length; i++) {
    const c = text[i]
    if (c === '{' || c === '[' || c === '(') depth++
    else if (c === '}' || c === ']' || c === ')') {
      if (depth === 0) break
      depth--
      if (depth === 0 && (text[i + 1] === ',' || text[i + 1] === '\n')) {
        i++
        break
      }
    } else if (c === ',' && depth === 0) break
    else if (c === '\n' && depth === 0) break
  }
  if (text[i] === ',') i++
  while (text[i] === ' ' || text[i] === '\t') i++
  if (text[i] === '\n') i++
  // A comment line just above that speaks of actions goes with it.
  let start = match.index
  const lines = text.slice(0, start).split('\n')
  lines.pop()
  while (lines.length > 0 && /^\s*\/\/.*action/i.test(lines.at(-1) ?? '')) {
    const last = lines.pop() as string
    start -= last.length + 1
  }
  return text.slice(0, start) + text.slice(i)
}

/** Takes out the config's imports of moved modules that nothing in it uses any more. */
function withoutUnusedActionImports(text: string, configFile: string, newDir: string): string {
  const IMPORT =
    /^import\s+(\*\s+as\s+(\w+)|\{([^}]*)\}|(\w+))\s+from\s+(['"])((?:(?!\5)[^\n])+)\5;?[ \t]*\n/gm
  return text.replace(IMPORT, (whole, _all, star, named, plain, _q, spec: string) => {
    const target = spec.startsWith('.') ? resolve(dirname(configFile), spec) : undefined
    if (!target || !inside(newDir, target)) return whole
    const names: string[] = star
      ? [star]
      : plain
        ? [plain]
        : String(named)
            .split(',')
            .map(
              (part) =>
                part
                  .trim()
                  .split(/\s+as\s+/)
                  .pop() ?? '',
            )
            .filter(Boolean)
    const rest = text.replace(whole, '')
    return names.some((name) => new RegExp(`\\b${name}\\b`).test(rest)) ? whole : ''
  })
}

/** Makes the move a plan describes. Nothing is written when it has a block. */
export function applyActionsMove(config: CromboloConfig, plan: ActionsMovePlan): boolean {
  if (plan.blocks.length > 0 || !hasActionsBefore(plan.found)) return false
  const site = config.siteDir
  for (const [file, text] of plan.writes) {
    const moving = plan.moves.find((move) => move.to === file)
    if (moving) continue
    writeFileSync(join(site, file), text)
  }
  for (const { from, to } of plan.moves) {
    const target = join(site, to)
    mkdirSync(dirname(target), { recursive: true })
    const text = plan.writes.get(to)
    if (text === undefined) renameSync(join(site, from), target)
    else {
      writeFileSync(target, text)
      rmSync(join(site, from))
    }
  }
  const oldDir = join(site, ACTIONS_BEFORE_DIR)
  if (existsSync(oldDir)) {
    for (const left of filesBelow(oldDir, site))
      if (left.endsWith('.gitkeep')) rmSync(join(site, left))
    removeEmpty(oldDir)
  }
  return true
}

function removeEmpty(dir: string): void {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return
  for (const entry of readdirSync(dir)) removeEmpty(join(dir, entry))
  if (readdirSync(dir).length === 0) rmdirSync(dir)
}

/** The move's report, as `upgrade check` returns it; null for a site with nothing to move. */
export function actionsReport(plan: ActionsMovePlan, moved?: boolean) {
  if (!hasActionsBefore(plan.found)) return null
  return {
    modules: plan.found.modules,
    importers: plan.importers,
    config: plan.found.config,
    packageImport: plan.found.packageImport,
    blocks: plan.blocks,
    moved: moved === true ? plan.moves.map((move) => move.to) : [],
  }
}
