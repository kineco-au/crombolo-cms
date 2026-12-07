/**
 * The pre-commit hook: a commit of a file Biome would reformat is refused, so the
 * format job in CI is not the first to see it. Run in a scratch repository with
 * this repo's Biome config and modules, as the hook runs in a real one.
 */
import { afterEach, expect, test } from 'bun:test'
import { copyFileSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dir, '..')
const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const run = (cwd: string, ...cmd: string[]) => {
  const p = Bun.spawnSync(cmd, { cwd, stdout: 'pipe', stderr: 'pipe' })
  return { code: p.exitCode, out: `${p.stdout.toString()}${p.stderr.toString()}` }
}

const scratch = () => {
  const dir = mkdtempSync(join(tmpdir(), 'pre-commit-'))
  dirs.push(dir)
  run(dir, 'git', 'init', '-q')
  run(dir, 'git', 'config', 'user.email', 'hook@test.invalid')
  run(dir, 'git', 'config', 'user.name', 'hook test')
  run(dir, 'git', 'config', 'core.hooksPath', join(root, '.githooks'))
  copyFileSync(join(root, 'biome.json'), join(dir, 'biome.json'))
  symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'))
  writeFileSync(join(dir, '.gitignore'), 'node_modules\n')
  run(dir, 'git', 'add', '.gitignore', 'biome.json')
  return dir
}

test('a commit of a badly formatted file is refused, and goes through once formatted', () => {
  const dir = scratch()
  writeFileSync(join(dir, 'a.ts'), 'export const a = {b:1,   c:2}\n')
  run(dir, 'git', 'add', 'a.ts')
  const refused = run(dir, 'git', 'commit', '-q', '-m', 'bad')
  expect(refused.code).not.toBe(0)
  expect(refused.out).toContain('pre-commit:')

  writeFileSync(join(dir, 'a.ts'), 'export const a = { b: 1, c: 2 }\n')
  run(dir, 'git', 'add', 'a.ts')
  expect(run(dir, 'git', 'commit', '-q', '-m', 'good').code).toBe(0)
}, 30_000)

test('a commit of files Biome does not read is not refused', () => {
  const dir = scratch()
  writeFileSync(join(dir, 'notes.txt'), 'anything   at all\n')
  run(dir, 'git', 'add', 'notes.txt')
  expect(run(dir, 'git', 'commit', '-q', '-m', 'notes').code).toBe(0)
}, 30_000)
