/**
 * What the scripts behind `bun run generate` share (story 798). Each works out the text of
 * its files, and only `generateStep` writes them, so `--check` has nothing to undo.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { ROOT } from './packages.ts'

export interface Generated {
  /** Each file's whole text, by absolute path. */
  files: ReadonlyMap<string, string>
  /** Folders that hold nothing but these files: anything else in one is out of date. */
  folders?: readonly string[]
  /** What to say beside the files' names. */
  notes?: readonly string[]
}

export interface Change {
  /** From the repository's root, with forward slashes. */
  path: string
  change: 'written' | 'removed'
}

export interface Report {
  changes: Change[]
  notes: readonly string[]
}

/** The text in the repository's own format, as Biome writes it for that path. */
export function formatted(path: string, text: string): string {
  const run = Bun.spawnSync(
    ['bunx', 'biome', 'format', `--stdin-file-path=${relative(ROOT, path)}`],
    { cwd: ROOT, stdin: new TextEncoder().encode(text), stdout: 'pipe', stderr: 'pipe' },
  )
  if (run.exitCode !== 0) throw new Error(`biome could not format ${path}: ${run.stderr}`)
  return run.stdout.toString()
}

/**
 * Replaces a file whole: written beside it, then renamed over it. The suite runs on this
 * checkout (bind-mounted into its container), so a test reading the file meanwhile sees the
 * old text or the new, never half of one. A file already holding the text is left alone:
 * renamed over, it is a new file, and the container can find the name gone for a moment
 * (story 689).
 */
export function replaceFile(path: string, text: string): void {
  if (existsSync(path) && readFileSync(path, 'utf8') === text) return
  const beside = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`)
  writeFileSync(beside, text)
  renameSync(beside, path)
}

const filesIn = (folder: string): string[] =>
  existsSync(folder)
    ? readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => !entry.isDirectory() && entry.name !== '.DS_Store')
        .map((entry) => join(entry.parentPath, entry.name))
    : []

/** The files that differ from what they should hold. Reads only. */
export function outOfDate({ files, folders = [] }: Generated): Change[] {
  const named = (path: string) => relative(ROOT, path).split(sep).join('/')
  return [
    ...[...files]
      .filter(([path, text]) => !existsSync(path) || readFileSync(path, 'utf8') !== text)
      .map(([path]): Change => ({ path: named(path), change: 'written' })),
    ...folders
      .flatMap(filesIn)
      .filter((path) => !files.has(path))
      .map((path): Change => ({ path: named(path), change: 'removed' })),
  ].sort((a, b) => a.path.localeCompare(b.path))
}

/** Brings the files up to date, and says which it changed. */
export function writeGenerated(generated: Generated): Change[] {
  const changes = outOfDate(generated)
  for (const { path, change } of changes) {
    const file = join(ROOT, path)
    if (change === 'removed') {
      rmSync(file)
      if (readdirSync(dirname(file)).length === 0) rmdirSync(dirname(file))
    } else {
      mkdirSync(dirname(file), { recursive: true })
      replaceFile(file, generated.files.get(file) as string)
    }
  }
  return changes
}

/** One line for each change, in the words of a run or of a check. */
export const changeLine = ({ path, change }: Change, check: boolean): string =>
  check
    ? `${path}${change === 'removed' ? ' (should not be there)' : ''}`
    : `${path}${change === 'removed' ? ' (removed)' : ''}`

/**
 * A generating script's whole run. `--check` writes nothing and exits 1 when a file is out
 * of date; `--json` ends with the report on a line, for `bun run generate` to read.
 */
export async function generateStep(build: () => Generated | Promise<Generated>): Promise<void> {
  const check = process.argv.includes('--check')
  const generated = await build()
  const changes = check ? outOfDate(generated) : writeGenerated(generated)
  const notes = generated.notes ?? []
  if (check && changes.length > 0) process.exitCode = 1
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ changes, notes } satisfies Report))
    return
  }
  if (changes.length === 0) console.log('  up to date')
  for (const change of changes)
    console.log(`  ${check ? 'out of date' : 'wrote'}  ${changeLine(change, check)}`)
  for (const note of notes) console.log(`  ${note}`)
  if (check && changes.length > 0) console.error('  run `bun run generate`')
}
