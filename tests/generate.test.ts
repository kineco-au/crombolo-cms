/**
 * Story 798: `bun run generate` brings every generated file up to date in one run, and
 * `--check` only says which are not. Run on a copy of the checkout, whose sources a test
 * can change.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { localizationFiles } from '../scripts/build-localizations.ts'
import { STEPS } from '../scripts/generate.ts'
import { outOfDate } from '../scripts/generated.ts'
import { ROOT } from '../scripts/packages.ts'
import { checkoutCopy } from './support/checkout-copy.ts'

const COMMAND = 'packages/cli/src/commands/workspaces.ts'
const REFERENCE = 'docs/cli/commands.md'
const SPEC = 'docs/cli/clispec.json'
const PAGE = 'sites/crombolo-demo/content/pages/home/documentation/command-line/workspaces.ts'
const SURFACE = 'docs/api/surface.json'
const ENTRY = 'packages/crombolo/src/workspace.ts'
const EDITORS = 'packages/schema/src/editors.gen.ts'
const WORDING = 'packages/backoffice-host/plugin/localizations'
const CONFIGURATION = 'docs/configuration.md'
const MANIFEST = 'packages/cli/oclif.manifest.json'
const TIMEOUT = 120_000

let copy = ''
beforeAll(() => {
  copy = checkoutCopy()
}, TIMEOUT)
afterAll(() => {
  if (copy) rmSync(copy, { recursive: true, force: true })
})

const read = (path: string) => readFileSync(join(copy, path), 'utf8')
const edit = (path: string, from: string, to: string) => {
  const text = read(path)
  expect(text, path).toContain(from)
  writeFileSync(join(copy, path), text.replace(from, to))
}
const start = (...args: string[]) =>
  Bun.spawn([process.execPath, 'run', '--silent', 'generate', ...args], {
    cwd: copy,
    env: { ...process.env, NO_COLOR: '1' },
    stdout: 'pipe',
    stderr: 'pipe',
  })
async function generate(...args: string[]) {
  const child = start(...args)
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { code, out, err, all: out + err }
}

/** Every file and folder of the copy, with what any write to it would change. */
function everything(): Record<string, string> {
  const found: Record<string, string> = {}
  const walk = (dir: string) => {
    for (const name of readdirSync(join(copy, dir))) {
      if (name === 'node_modules') continue
      const path = join(dir, name)
      const at = lstatSync(join(copy, path))
      found[path] = `${at.ino} ${at.size} ${at.mtimeMs}`
      if (at.isDirectory()) walk(path)
    }
  }
  walk('.')
  return found
}

describe('bun run generate', () => {
  test('runs package scripts, each there to run alone', () => {
    const { scripts } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
    for (const step of STEPS) expect(scripts[step], step).toStartWith('bun run scripts/')
  })

  test(
    '--check passes on what is committed, and writes nothing',
    async () => {
      const before = everything()
      const { code, all } = await generate('--check')
      expect(code, all).toBe(0)
      expect(all).toContain('Every generated file is up to date')
      expect(everything()).toEqual(before)
    },
    TIMEOUT,
  )

  test(
    'a changed flag, an API change and a spoilt file are named, then put right in one run',
    async () => {
      edit(COMMAND, 'all: Flags.boolean', "'every-one': Flags.boolean")
      edit(ENTRY, '  WORKSPACE_CHOSEN,\n', '')
      edit(ENTRY, '  type ChosenWorkspace,\n', '  type ChosenWorkspace,\n  type WorkspaceNamed,\n')
      writeFileSync(join(copy, EDITORS), `${read(EDITORS)}// spoilt\n`)
      rmSync(join(copy, WORDING, 'fr.js'))
      writeFileSync(join(copy, WORDING, 'xx.js'), 'export default {}\n')
      const files = [
        REFERENCE,
        SPEC,
        PAGE,
        SURFACE,
        EDITORS,
        `${WORDING}/fr.js`,
        `${WORDING}/xx.js`,
      ]
      const named = (out: string) =>
        [...out.matchAll(/^ {4}((?:docs|packages|sites)\/\S+)/gm)].map((match) => match[1]).sort()

      const before = everything()
      const check = await generate('--check')
      expect(check.code).toBe(1)
      expect(named(check.out)).toEqual([...files].sort())
      expect(check.err).toContain('7 files out of date: run `bun run generate`.')
      expect(everything()).toEqual(before)

      const run = await generate()
      expect(run.code, run.all).toBe(0)
      expect(named(run.out)).toEqual([...files].sort())
      expect(run.out).toContain('7 files changed.')
      expect(run.out).toContain('+ @crombolo/crombolo/workspace: type WorkspaceNamed')
      expect(run.out).toContain('- @crombolo/crombolo/workspace: WORKSPACE_CHOSEN')
      for (const file of [REFERENCE, SPEC, PAGE]) expect(read(file), file).toContain('every-one')
      expect(read(EDITORS)).toBe(readFileSync(join(ROOT, EDITORS), 'utf8'))
      expect(existsSync(join(copy, WORDING, 'xx.js'))).toBe(false)
      expect(existsSync(join(copy, MANIFEST))).toBe(false)

      const format = Bun.spawnSync(['bunx', 'biome', 'format', SPEC, SURFACE, PAGE], { cwd: copy })
      expect(format.exitCode, format.stderr.toString()).toBe(0)

      const after = everything()
      const again = await generate()
      expect(again.code, again.all).toBe(0)
      expect(again.out).toContain('none changed')
      expect(everything()).toEqual(after)
    },
    TIMEOUT,
  )

  test(
    '--check stopped part way has written nothing',
    async () => {
      edit(COMMAND, "'every-one': Flags.boolean", 'all: Flags.boolean')
      const before = everything()
      for (const wait of ['editors:table', 'api:snapshot', 'cli:spec']) {
        const child = start('--check')
        let out = ''
        for await (const chunk of child.stdout) {
          out += new TextDecoder().decode(chunk)
          if (out.includes(wait)) break
        }
        expect(out).toContain(wait)
        child.kill('SIGKILL')
        await child.exited
        // The step it was running outlives it, and must write nothing either.
        await Bun.sleep(1_500)
        expect(everything()).toEqual(before)
      }
    },
    TIMEOUT,
  )

  test(
    'a step that fails stops it, and is named',
    async () => {
      edit(CONFIGURATION, '<!-- settings:end -->', '')
      const before = everything()
      const page = read(PAGE)
      const check = await generate('--check')
      expect(check.code).toBe(1)
      expect(check.err).toContain('has no settings:start / settings:end markers')
      expect(check.err).toContain('docs:config failed, so nothing after it was checked.')
      expect(everything()).toEqual(before)

      const run = await generate()
      expect(run.code).toBe(1)
      expect(run.err).toContain('docs:config failed, so nothing after it was run.')
      expect(run.out).not.toContain('build:template')
      expect(read(PAGE)).toBe(page)
      writeFileSync(join(copy, CONFIGURATION), readFileSync(join(ROOT, CONFIGURATION)))
    },
    TIMEOUT,
  )

  test(
    'a command that cannot be loaded fails it, rather than leaving the reference',
    async () => {
      const text = read(COMMAND)
      const reference = read(REFERENCE)
      writeFileSync(join(copy, COMMAND), `import '../not-there.ts'\n${text}`)
      const run = await generate()
      expect(run.code).toBe(1)
      expect(run.err).toContain('could not load the commands workspaces')
      expect(run.err).toContain('not-there')
      expect(run.err).toContain('cli:spec failed')
      expect(read(REFERENCE)).toBe(reference)
      writeFileSync(join(copy, COMMAND), text)
    },
    TIMEOUT,
  )

  test(
    'an editors table that does not load is named by --check, and put right',
    async () => {
      writeFileSync(join(copy, EDITORS), '<<<<<<< HEAD\n')
      const check = await generate('--check')
      expect(check.code).toBe(1)
      expect(check.out).toContain(EDITORS)
      expect(check.err).toContain('A file out of date above may be why: run `bun run generate`.')
      const run = await generate()
      expect(run.code, run.all).toBe(0)
      expect(read(EDITORS)).toBe(readFileSync(join(ROOT, EDITORS), 'utf8'))
    },
    TIMEOUT,
  )

  test(
    'a manifest left by a pack is named, then removed',
    async () => {
      writeFileSync(join(copy, MANIFEST), read(SPEC))
      const check = await generate('--check')
      expect(check.code).toBe(1)
      expect(check.all).toContain(MANIFEST)
      expect(existsSync(join(copy, MANIFEST))).toBe(true)
      const run = await generate()
      expect(run.code, run.all).toBe(0)
      expect(existsSync(join(copy, MANIFEST))).toBe(false)
      expect(read(REFERENCE)).toBe(readFileSync(join(ROOT, REFERENCE), 'utf8'))
    },
    TIMEOUT,
  )

  test(
    'refuses an option it does not know, rather than writing',
    async () => {
      const before = everything()
      const { code, err } = await generate('--chek')
      expect(code).toBe(1)
      expect(err).toContain('not --chek')
      expect(everything()).toEqual(before)
    },
    TIMEOUT,
  )
})

test("the back office's wording is what its script writes: run `bun run generate`", async () => {
  expect(outOfDate(await localizationFiles()), 'run `bun run generate`').toEqual([])
})
