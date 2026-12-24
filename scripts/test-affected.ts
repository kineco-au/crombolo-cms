/**
 * `bun run docker:test:affected`: the unit tests the change since `main` is likeliest to
 * break, picked on the host and run in docker (story 797; docs/testing.md, "The tests a
 * change affects"). `--list` prints them with why and runs nothing; `--most <n>` is the limit.
 */

import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { ROOT } from './packages.ts'

export const MOST = 40

/** What any change can break: the API surface, raw queries, generated files, migrations, module boundaries. */
export const ALWAYS = [
  'tests/api-surface.test.ts',
  'tests/check-sql.test.ts',
  'tests/cli-spec.test.ts',
  'tests/migrations.test.ts',
  'tests/plugin-boundary.test.ts',
]

/** Every migration, in order. */
const PLAN = 'packages/data/src/schema/plan.ts'

const UNIT = /^tests\/[^/]+\.test\.tsx?$/
const BROWSER = /^tests\/browser\/.+\.browser\.ts$/
const INTEGRATION = /^tests\/integration\/.+\.integration\.ts$/
const CODE = /\.[mc]?[jt]sx?$/

const isTest = (path: string) => UNIT.test(path) || BROWSER.test(path) || INTEGRATION.test(path)
const isDoc = (path: string) => path.startsWith('docs/') || /\.md$/.test(path)
const isStory = (path: string) => /^docs\/(stories|proposals)\//.test(path)

/** The files one piece of work changed together. */
export interface Past {
  files: Set<string>
}

/** What `git log --name-status -M --format=%x01%s` prints, a story's commits as one, newest first. */
export function pastOf(log: string): Past[] {
  const renamed = new Map<string, string>()
  const units = new Map<string, Past>()
  log
    .split('\x01')
    .slice(1)
    .forEach((commit, i) => {
      const [subject = '', ...lines] = commit.split('\n')
      const key = /^(?:Story )?(\d{3})\b/.exec(subject)?.[1] ?? `commit ${i}`
      const unit = units.get(key) ?? { files: new Set() }
      units.set(key, unit)
      for (const line of lines) {
        const [status = '', from = '', to] = line.split('\t')
        if (!from) continue
        const path = to ?? from
        const now = renamed.get(path) ?? path
        if (to && !renamed.has(from) && from !== now) renamed.set(from, now)
        if (status === 'D') continue
        unit.files.add(now)
        if (status === 'A' && !isTest(path) && !isDoc(path)) unit.files.add(newIn(path))
      }
    })
  return [...units.values()]
}

/** Stands for any file added to a folder, since a new file has no history of its own. */
const newIn = (path: string) => `new in ${dirname(path)}`

/** The names, dotted or dashed words and quoted text in some lines. */
export function wordsOf(text: string): Set<string> {
  const words = new Set<string>()
  for (const line of text.split('\n')) {
    for (const [word] of line.matchAll(/[A-Za-z_$][\w$]{4,}|[a-z]+(?:[-/.:][a-z]+)+/g))
      words.add(word)
    for (const [, , quoted] of line.matchAll(/(['"`])((?:(?!\1).){6,80})\1/g))
      if (quoted) words.add(quoted)
  }
  return words
}

export interface Change {
  /** Every path changed, tests included. */
  paths: readonly string[]
  /** The paths among them that are new. */
  added: ReadonlySet<string>
  /** `git diff -U0` of what is not a test. */
  diff: string
}

export interface Pick {
  file: string
  score: number
  why: string[]
}

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"\n]+)['"]/g

/** Each file with the files that import it, from the text of them all. */
export function importersOf(files: ReadonlyMap<string, string>): Map<string, string[]> {
  const packages = new Map<string, { dir: string; exports?: Record<string, unknown> }>()
  for (const [path, text] of files)
    if (/^packages\/[^/]+\/package\.json$/.test(path)) {
      const { name, exports } = JSON.parse(text)
      packages.set(name, { dir: dirname(path), exports })
    }
  const resolve = (from: string, name: string): string | undefined => {
    let base = join(dirname(from), name)
    if (!name.startsWith('.')) {
      const [, owner = '', rest = ''] = /^(@[^/]+\/[^/]+|[^/]+)(\/.*)?$/.exec(name) ?? []
      const found = packages.get(owner)
      if (!found) return
      let entry = found.exports?.[`.${rest}`]
      while (entry && typeof entry === 'object') entry = Object.values(entry)[0]
      base = join(found.dir, typeof entry === 'string' ? entry : rest)
    }
    return [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}/index.ts`].find((path) =>
      files.has(path),
    )
  }
  const importers = new Map<string, string[]>()
  for (const [path, text] of files) {
    if (!CODE.test(path)) continue
    const names = new Set([...text.matchAll(IMPORT)].map((m) => m[1] as string))
    for (const name of names) {
      const to = resolve(path, name)
      if (to) importers.set(to, [...(importers.get(to) ?? []), path])
    }
  }
  return importers
}

/** The least a file scores to be picked, and how many browser and integration files are named. */
const LEAST = 0.3
const ELSEWHERE = 8

/** Half as much for each thirty pieces of work since, and less for one that changed many tests. */
const HALF_LIFE = 30
const MANY_TESTS = 15

/** Adds up why each test may break, keeping the strongest reason of each kind. */
class Reasons {
  readonly #kinds = new Map<string, Map<string, { value: number; best: number; why: string }>>()

  add(kind: string, test: string, value: number, why: string) {
    const tests = this.#kinds.get(kind) ?? new Map()
    this.#kinds.set(kind, tests)
    const so = tests.get(test) ?? { value: 0, best: 0, why }
    tests.set(test, {
      value: so.value + value,
      best: Math.max(so.best, value),
      why: value > so.best ? why : so.why,
    })
  }

  picks(weights: Record<string, (value: number) => number>): Pick[] {
    const picks = new Map<string, { score: number; whys: [number, string][] }>()
    for (const [kind, tests] of this.#kinds)
      for (const [file, { value, why }] of tests) {
        const score = weights[kind]?.(value) ?? 0
        const pick = picks.get(file) ?? { score: 0, whys: [] }
        pick.score += score
        pick.whys.push([score, why])
        picks.set(file, pick)
      }
    return [...picks]
      .map(([file, { score, whys }]) => ({
        file,
        score,
        why: whys
          .sort((a, b) => b[0] - a[0])
          .slice(0, 2)
          .map(([, why]) => why),
      }))
      .sort((a, b) => b.score - a.score || a.file.localeCompare(b.file))
  }
}

const upTo2 = (value: number) => Math.min(value, 2)

/** How much each kind of reason counts, set on stories 602 to 744 (story 797). */
const WEIGHTS: Record<string, (value: number) => number> = {
  together: Math.log1p,
  often: upTo2,
  words: Math.log1p,
  imports: (value) => upTo2(value) / 2,
  names: (value) => upTo2(value) / 2,
  called: (value) => upTo2(value) / 2,
  rewinds: upTo2,
}

/**
 * The tests a change may break, the likeliest first: `files` is the text of the repository's
 * files by path, `past` the work before the change, newest first.
 */
export function affected(
  change: Change,
  past: readonly Past[],
  files: ReadonlyMap<string, string>,
): Pick[] {
  const tests = [...files.keys()].filter(isTest)
  const known = new Set(tests)
  const sources = change.paths.filter((path) => !isTest(path) && !isStory(path))
  const mine = change.paths.filter((path) => known.has(path))
  const code = sources.some((path) => !isDoc(path))
  const docs = change.paths.some(isDoc)
  let picks: Pick[] = []
  if (code || docs) {
    const reasons = new Reasons()
    changedTogether(change, sources, past, known, reasons)
    importing(sources, files, known, reasons)
    naming(sources, tests, files, reasons)
    sharingWords(change.diff, tests, files, reasons)
    rewinding(change, tests, files, reasons)
    picks = reasons.picks(WEIGHTS)
  }
  if (!code && docs) {
    const scores = new Map(picks.map((pick) => [pick.file, pick.score]))
    picks = tests
      .filter((test) => readsDocs(test, files))
      .map((file) => ({ file, score: LEAST + (scores.get(file) ?? 0), why: ['reads the docs'] }))
      .sort((a, b) => b.score - a.score || a.file.localeCompare(b.file))
  }
  const always = code ? ALWAYS.filter((test) => known.has(test)) : []
  const first = new Map<string, string>([
    ...always.map((file) => [file, 'any change can break it'] as const),
    ...mine.map((file) => [file, 'changed on this branch'] as const),
  ])
  const scored = new Map(picks.map((pick) => [pick.file, pick]))
  const kept = [...first].map(([file, why]) => ({
    file,
    score: (scored.get(file)?.score ?? 0) + (mine.includes(file) ? 2000 : 1000),
    why: [why],
  }))
  return [...kept, ...picks.filter((pick) => !first.has(pick.file))].sort(
    (a, b) => b.score - a.score,
  )
}

/** Whether a test, or a helper or script it imports, opens files of docs or the README. */
function readsDocs(test: string, files: ReadonlyMap<string, string>): boolean {
  const text = files.get(test) ?? ''
  const helpers = [...text.matchAll(/['"]\.\.?\/((?:support|scripts)\/[^'"]+)['"]/g)].map(
    ([, helper = '']) =>
      files.get(helper.startsWith('support/') ? `tests/${helper}` : helper) ?? '',
  )
  return [text, ...helpers].some(
    (code) =>
      /readFile|readdir|Bun\.file|Glob\(/.test(code) &&
      /['"`](?:[\w.-]+\/)*(?:docs(?:\/[^'"`]*)?|(?:README|AGENTS)\.md)['"`]/.test(code),
  )
}

function changedTogether(
  change: Change,
  sources: readonly string[],
  past: readonly Past[],
  known: ReadonlySet<string>,
  reasons: Reasons,
) {
  const changed = new Set([
    ...sources,
    ...sources.filter((p) => change.added.has(p) && !isDoc(p)).map(newIn),
  ])
  const seen = new Map<string, number>()
  const together = new Map<string, Map<string, number>>()
  const often = new Map<string, number>()
  let all = 0
  const add = (counts: Map<string, number>, key: string, value: number) =>
    counts.set(key, (counts.get(key) ?? 0) + value)
  past.forEach(({ files }, age) => {
    const its = [...files].filter((file) => known.has(file))
    const units = its.filter((file) => UNIT.test(file)).length
    const weight = 0.5 ** (age / HALF_LIFE) / (1 + units / MANY_TESTS)
    all += weight
    for (const test of its) add(often, test, weight)
    for (const file of files) {
      if (!changed.has(file)) continue
      add(seen, file, weight)
      const counts = together.get(file) ?? new Map<string, number>()
      together.set(file, counts)
      for (const test of its) add(counts, test, weight)
    }
  })
  for (const [file, counts] of together)
    for (const [test, weight] of counts) {
      const share = Math.min(weight / ((seen.get(file) ?? 0) + 0.5), 0.95)
      reasons.add('together', test, -Math.log(1 - share), `changed with ${file} before`)
    }
  for (const [test, weight] of often) reasons.add('often', test, weight / all, 'changes often')
}

function importing(
  sources: readonly string[],
  files: ReadonlyMap<string, string>,
  known: ReadonlySet<string>,
  reasons: Reasons,
) {
  const importers = importersOf(files)
  for (const source of sources) {
    const reached = new Set([source])
    const direct = (importers.get(source) ?? []).filter((path) => known.has(path))
    for (const path of reached) for (const by of importers.get(path) ?? []) reached.add(by)
    const tests = [...reached].filter((path) => known.has(path))
    for (const test of tests) {
      const value = direct.includes(test)
        ? Math.max(1 / tests.length, 1 / (1 + direct.length))
        : 1 / tests.length
      reasons.add('imports', test, value, `imports ${source}`)
    }
  }
}

function naming(
  sources: readonly string[],
  tests: readonly string[],
  files: ReadonlyMap<string, string>,
  reasons: Reasons,
) {
  const named = new Map<string, number>()
  for (const path of files.keys()) named.set(basename(path), (named.get(basename(path)) ?? 0) + 1)
  for (const source of sources) {
    const name = basename(source)
    const holders = tests.filter((test) => {
      const text = files.get(test) ?? ''
      return (
        text.includes(source) || (name.length > 5 && named.get(name) === 1 && text.includes(name))
      )
    })
    for (const test of holders) reasons.add('names', test, 1 / holders.length, `names ${source}`)
    const stem = name.replace(/\..*$/, '')
    if (stem.length < 4 || stem === 'index') continue
    for (const test of tests) {
      const other = basename(test).replace(/\..*$/, '')
      const near = [
        [other, stem],
        [stem, other],
      ].some(([a = '', b = '']) => a.startsWith(`${b}-`) || a.endsWith(`-${b}`))
      if (other === stem || near)
        reasons.add('called', test, other === stem ? 1 : 0.4, `is called as ${source} is`)
    }
  }
}

function sharingWords(
  diff: string,
  tests: readonly string[],
  files: ReadonlyMap<string, string>,
  reasons: Reasons,
) {
  const lines = diff.split('\n').filter((line) => !/^(---|\+\+\+) /.test(line))
  const side = (sign: string) =>
    wordsOf(
      lines
        .filter((line) => line.startsWith(sign))
        .map((line) => line.slice(1))
        .join('\n'),
    )
  const removed = side('-')
  const added = side('+')
  const holders = new Map<string, string[]>()
  for (const test of tests)
    for (const word of wordsOf(files.get(test) ?? ''))
      if (removed.has(word) || added.has(word))
        holders.set(word, [...(holders.get(word) ?? []), test])
  for (const [word, its] of holders) {
    const value = removed.has(word) ? (added.has(word) ? 0.6 : 1) : 0.3
    for (const test of its)
      reasons.add('words', test, value / its.length, `says "${word}", as the change does`)
  }
}

/**
 * A new migration breaks each test that rewinds the database from the newest one, which
 * names the migration that was last until now.
 */
function rewinding(
  change: Change,
  tests: readonly string[],
  files: ReadonlyMap<string, string>,
  reasons: Reasons,
) {
  if (!change.paths.includes(PLAN)) return
  const migrations = (files.get(PLAN) ?? '').match(/\b\w+Migration\b/g) ?? []
  const last = migrations.findLast(
    (name) => !new RegExp(`^\\+.*\\b${name}\\b`, 'm').test(change.diff),
  )
  if (!last) return
  const names = new RegExp(`\\b${last}\\b`)
  for (const test of tests)
    if (names.test(files.get(test) ?? ''))
      reasons.add('rewinds', test, 2, `names ${last}, the last migration before this one`)
}

export interface Picked {
  unit: Pick[]
  leftOut: Pick[]
  /** Browser and integration files, which are named and not run. */
  elsewhere: Pick[]
}

/** The unit tests to run, at most `most`, and the browser and integration files to name. */
export function choose(picks: readonly Pick[], most = MOST): Picked {
  const likely = picks.filter((pick) => pick.score >= LEAST)
  const unit = likely.filter((pick) => UNIT.test(pick.file))
  const elsewhere = [BROWSER, INTEGRATION].flatMap((kind) =>
    likely.filter((pick) => kind.test(pick.file)).slice(0, ELSEWHERE),
  )
  return { unit: unit.slice(0, most), leftOut: unit.slice(most), elsewhere }
}

export function options(args: readonly string[]): { list: boolean; most: number } {
  let list = false
  let most = MOST
  const rest = [...args]
  while (rest.length > 0) {
    const arg = rest.shift()
    if (arg === '--list') list = true
    else if (arg === '--most') {
      most = Number(rest.shift())
      if (!Number.isInteger(most) || most < 1) throw new Error('--most takes a number of files.')
    } else throw new Error(`${arg} is not one of --list and --most <n>.`)
  }
  return { list, most }
}

/** The paths, and those that are new, in what `git diff --name-status -M` prints. */
export function changedPaths(status: string, untracked: readonly string[] = []) {
  const paths = new Set(untracked)
  const added = new Set(untracked)
  for (const line of status.split('\n')) {
    const [kind = '', ...its] = line.split('\t')
    for (const path of its) paths.add(path)
    if (kind === 'A' && its[0]) added.add(its[0])
  }
  return { paths: [...paths], added }
}

function git(...args: string[]): string {
  const run = Bun.spawnSync(['git', '-c', 'core.quotepath=off', ...args], { cwd: ROOT })
  if (run.exitCode !== 0) throw new Error(`git ${args[0]}: ${run.stderr.toString().trim()}`)
  return run.stdout.toString()
}

const lines = (text: string) => text.split('\n').filter(Boolean)

/** Prose about the work itself, and data, which say words of no use in finding a test. */
const UNSAID = [
  ':!tests',
  ':!docs/stories',
  ':!docs/proposals',
  ':!docs/release-notes.md',
  ':!docs/testing.md',
  ':!*.json',
]

const TEXT = /\.([mc]?[jt]sx?|json|md|css)$/
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')

function pickSinceMain(): Pick[] | undefined {
  const base = git('merge-base', 'HEAD', 'main').trim()
  const untracked = lines(git('ls-files', '--others', '--exclude-standard'))
  const { paths, added } = changedPaths(git('diff', '--name-status', '-M', base), untracked)
  if (paths.length === 0) return
  const written = lines(git('ls-files', '--others', '--exclude-standard', '--', '.', ...UNSAID))
    .filter((path) => TEXT.test(path))
    .map((path) => read(path).replace(/^/gm, '+'))
  const diff = [git('diff', '-U0', '--no-renames', base, '--', '.', ...UNSAID), ...written]
  const files = new Map(
    [...lines(git('ls-files')), ...untracked]
      .filter((path) => TEXT.test(path) && existsSync(join(ROOT, path)))
      .map((path) => [path, read(path)]),
  )
  const past = pastOf(git('log', '--no-merges', '--name-status', '-M', '--format=%x01%s', base))
  return affected({ paths, added, diff: diff.join('\n') }, past, files)
}

async function main(args: string[]): Promise<number> {
  const { list, most } = options(args)
  const picks = pickSinceMain()
  if (!picks) {
    console.log('Nothing has changed since main.')
    return 0
  }
  const { unit, leftOut, elsewhere } = choose(picks, most)
  const say = (pick: Pick) =>
    console.log(list ? `  ${pick.file}  (${pick.why.join('; ')})` : `  ${pick.file}`)
  console.log(unit.length > 0 ? `${unit.length} test files:` : 'No unit test looks affected.')
  unit.forEach(say)
  if (leftOut.length > 0)
    console.log(`${leftOut.length} less likely left out; --most <n> takes more.`)
  if (elsewhere.length > 0) {
    console.log('Not run here, browser and integration files it may affect:')
    elsewhere.forEach(say)
  }
  if (list || unit.length === 0) return 0
  const shards = Bun.env.CROMBOLO_TEST_SHARDS
  const run = Bun.spawn(
    [
      ...['docker', 'compose', 'run', '--rm'],
      ...(shards ? ['-e', `CROMBOLO_TEST_SHARDS=${shards}`] : []),
      ...['cms-test-sqlite', 'bun', 'run', 'test'],
      ...unit.map((pick) => `./${pick.file}`),
    ],
    { cwd: ROOT, stdio: ['inherit', 'inherit', 'inherit'] },
  )
  return run.exited
}

if (import.meta.main) {
  try {
    process.exit(await main(process.argv.slice(2)))
  } catch (error) {
    console.error(`docker:test:affected: ${(error as Error).message}`)
    process.exit(1)
  }
}
