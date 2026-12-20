/**
 * The command line's spec, kept in the repository (story 256): `docs/cli/clispec.json`
 * for a machine and `docs/cli/commands.md` for a person, both from the
 * commands themselves. `tests/cli-spec.test.ts` fails when either is stale.
 *
 *   bun run cli:spec
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { buildManifest } from '../packages/cli/src/manifest.ts'
import { cliMarkdown, cliSpecJson } from '../packages/cli/src/reference.ts'
import { ROOT } from './packages.ts'

export const SPEC_DIR = join(ROOT, 'docs/cli')
export const SPEC_JSON = join(SPEC_DIR, 'clispec.json')
export const SPEC_MARKDOWN = join(SPEC_DIR, 'commands.md')

/** What the two files should hold, for the code as it is. */
export async function currentSpec(): Promise<{ json: string; markdown: string }> {
  const manifest = await buildManifest()
  return { json: cliSpecJson(manifest), markdown: cliMarkdown(manifest) }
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

if (import.meta.main) {
  const { json, markdown } = await currentSpec()
  mkdirSync(SPEC_DIR, { recursive: true })
  replaceFile(SPEC_JSON, formatted(SPEC_JSON, json))
  replaceFile(SPEC_MARKDOWN, markdown)
  console.log('  wrote    docs/cli/clispec.json and docs/cli/commands.md')
}
