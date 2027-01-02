import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { HANDED_OFF, siteCli } from '../packages/cli/src/handoff.ts'

const ROOT = resolve(import.meta.dir, '..')
const SELF = join(ROOT, 'packages/cli/bin/crombolo.ts')
const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

/** A site with a CLI of its own installed, as `bun install` leaves one. */
function site(script = 'process.exit(0)\n'): { dir: string; bin: string } {
  mkdirSync(join(ROOT, 'output'), { recursive: true })
  const dir = mkdtempSync(join(ROOT, 'output', 'handoff-'))
  dirs.push(dir)
  const bin = join(dir, 'node_modules', '@crombolo', 'cli', 'bin', 'crombolo.ts')
  mkdirSync(join(bin, '..'), { recursive: true })
  writeFileSync(bin, script)
  return { dir, bin }
}

/** Every file `from` loads as it starts, by its path in the repository. */
function loadedAtOnce(from: string, seen = new Set<string>()): string[] {
  if (seen.has(from)) return []
  seen.add(from)
  const loader = new Bun.Transpiler({ loader: 'ts' })
  for (const { path, kind } of loader.scanImports(readFileSync(from, 'utf8').replace(/^#!.*/, '')))
    if (kind === 'import-statement' && !path.startsWith('node:') && path !== 'bun')
      loadedAtOnce(Bun.resolveSync(path, dirname(from)), seen)
  return [...seen].map((file) => relative(ROOT, file)).sort()
}

test('what stays beside a running site loads five small files and no more (story 698)', () => {
  expect(loadedAtOnce(SELF)).toEqual([
    'packages/cli/bin/crombolo.ts',
    'packages/cli/src/handoff.ts',
    'packages/cli/src/support/supervise.ts',
    'packages/server/src/atomic-write.ts',
    'packages/server/src/packages-wait.ts',
  ])
})

describe('a global crombolo inside a site (story 533)', () => {
  test("runs the site's own CLI, from the site or any folder below it", () => {
    const { dir, bin } = site()
    mkdirSync(join(dir, 'components', 'shared'), { recursive: true })
    expect(siteCli(dir, SELF, {})).toBe(bin)
    expect(siteCli(join(dir, 'components', 'shared'), SELF, {})).toBe(bin)
  })

  test('runs itself where the site has no CLI of its own, or the one it has is this one', () => {
    const { dir } = site()
    const linked = join(dir, 'self')
    mkdirSync(join(linked, 'node_modules', '@crombolo'), { recursive: true })
    symlinkSync(join(ROOT, 'packages/cli'), join(linked, 'node_modules', '@crombolo', 'cli'))
    expect(siteCli(linked, SELF, {})).toBeUndefined()
    expect(siteCli(ROOT, SELF, {})).toBeUndefined()
    expect(siteCli('/', SELF, {})).toBeUndefined()
  })

  test('never hands a command on twice', () => {
    const { dir } = site()
    expect(siteCli(dir, SELF, { [HANDED_OFF]: '1' })).toBeUndefined()
  })

  test("the site's CLI takes the arguments, and its exit code is the command's", async () => {
    const { dir } = site(
      `console.log(JSON.stringify({ args: Bun.argv.slice(2), handed: Bun.env.${HANDED_OFF} }))\nprocess.exit(3)\n`,
    )
    const run = Bun.spawn(['bun', SELF, 'start', '--bundle', '.'], {
      cwd: dir,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env, [HANDED_OFF]: '' },
    })
    const out = await new Response(run.stdout).text()
    expect(await run.exited).toBe(3)
    expect(JSON.parse(out)).toEqual({ args: ['start', '--bundle', '.'], handed: '1' })
  })
})
