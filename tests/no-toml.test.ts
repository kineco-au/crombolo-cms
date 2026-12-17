/**
 * Story 509: TOML is gone. No file in the repository's code, sites, scripts, docs or
 * tests is a `.toml` file or says "toml", except where the old format is the point:
 * the converter that reads it, the refusal that names it, and the history that
 * records it.
 */
import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../scripts/packages.ts'

const ROOTS = ['packages', 'sites', 'scripts', 'apps', 'docs', 'tests']

/** Where the old format is the point, each with why. */
const ALLOWED: ReadonlyArray<{ path: string; why: string }> = [
  { path: 'packages/cli/src/support/upgrade-definitions.ts', why: 'the converter' },
  { path: 'packages/cli/src/support/legacy-definitions.ts', why: 'the converter’s reader' },
  { path: 'packages/cli/src/commands/upgrade/definitions.ts', why: 'the converter’s command' },
  { path: 'tests/upgrade-definitions', why: 'the converter’s tests and their fixtures' },
  { path: 'packages/cli/src/support/upgrade-workspaces.ts', why: 'the converter, for workspaces' },
  { path: 'tests/upgrade-workspaces.test.ts', why: 'its tests and their fixtures' },
  { path: 'tests/dictionary-files.test.ts', why: 'a .toml dictionary file is refused' },
  { path: 'tests/schema-transfer.test.ts', why: 'a .toml file is not a schema file' },
  { path: 'tests/no-toml.test.ts', why: 'this check' },
  { path: 'tests/shard-weights.json', why: 'the name of this check' },
  { path: 'packages/server/src/served-schema.ts', why: 'a type followed through its conversion' },
  { path: 'tests/served-changes.test.ts', why: 'its tests, converting a site' },
  { path: 'docs/release-notes.md', why: 'history' },
  { path: 'docs/stories/', why: 'history' },
  { path: 'docs/proposals/', why: 'history' },
  { path: 'docs/scans/', why: 'history' },
]

/** Lines that name the old format to refuse it. */
const ALLOWED_LINES = [
  /export const OLD_FORMAT_EXTENSION = '\.toml'/,
  /export const OLD_DEFINITION_EXTENSION = '\.toml'/,
]

/** What is not the repository's own: installed, built or ignored (see .gitignore). */
const SKIPPED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'output',
  '.scaffolds',
  '.crombolo',
  '.next',
  'logs',
])
const SKIPPED_PATHS = [
  /^sites\/[^/]+\/media$/,
  /^apps\/site\/media$/,
  /^packages\/contracts\/generated$/,
  /^docs\/internal$/,
  /^packages\/cli\/templates\/(?!basic$|next$)[^/]+$/,
]
const TEXT = /\.(ts|tsx|js|mjs|cjs|jsx|json|md|css|html|yml|yaml|txt|sh|sql|toml)$/

const TOML = /(?<![a-z])toml(?![a-z])/i

function files(dir: string): string[] {
  const at = join(ROOT, dir)
  if (!existsSync(at)) return []
  return readdirSync(at, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`
    if (entry.isDirectory())
      return SKIPPED_DIRS.has(entry.name) || SKIPPED_PATHS.some((p) => p.test(path))
        ? []
        : files(path)
    return [path]
  })
}

const allowed = (path: string) => ALLOWED.some((a) => path.startsWith(a.path))

describe('no TOML left (story 509)', () => {
  const all = ROOTS.flatMap(files)

  test('every allowed place but history is there, so the list stays short', () => {
    for (const { path, why } of ALLOWED)
      if (why !== 'history')
        expect(
          all.some((file) => file.startsWith(path)),
          path,
        ).toBe(true)
  })

  test('no file is a .toml file', () => {
    expect(all.filter((path) => path.endsWith('.toml') && !allowed(path))).toEqual([])
  })

  test('no file says toml, but where the old format is the point', () => {
    const saying = all
      .filter((path) => TEXT.test(path) && !allowed(path))
      .flatMap((path) =>
        readFileSync(join(ROOT, path), 'utf8')
          .split('\n')
          .flatMap((line, i) =>
            TOML.test(line.replaceAll(/bunfig\.toml/gi, '')) &&
            !ALLOWED_LINES.some((ok) => ok.test(line))
              ? [`${path}:${i + 1}`]
              : [],
          ),
      )
    expect(saying).toEqual([])
  })
})
