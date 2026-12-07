import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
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
