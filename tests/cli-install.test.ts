/**
 * Story 087: `crombolo install` refuses a site that would not run on this crombolo before it
 * installs anything, naming the image tag that would, as an image build relies on.
 */
import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { VERSION } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { command } from './support/command.ts'

const ROOT = join(import.meta.dir, '..')
const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const site = (manifest?: object) => {
  const dir = mkdtempSync(join(ROOT, 'output', 'cli-install-'))
  dirs.push(dir)
  if (manifest) writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest))
  return dir
}

const install = (dir: string) => {
  const proc = command(['install'], {
    cwd: dir,
    env: { ...process.env, CROMBOLO_LOG_TO_CONSOLE: 'false' },
  })
  return { code: proc.code, err: proc.err }
}

test('no package.json is no site', () => {
  expect(install(site()).code).toBe(ERROR_KINDS.not_found.exitCode)
})

test('a site without crombolo, or on another version, is refused naming the image tag', () => {
  expect(install(site({ name: 'x', dependencies: {} })).code).toBe(ERROR_KINDS.refused.exitCode)
  const other = install(site({ name: 'x', dependencies: { '@crombolo/crombolo': '0.1.0' } }))
  expect(other.code).toBe(ERROR_KINDS.refused.exitCode)
  expect(other.err).toContain(`and this is ${VERSION}`)
  expect(other.err).toContain('ghcr.io/kineco-au/crombolo:0.1.0')
})

test('a site init made, naming crombolo as a peer, is held to its range too (story 534)', () => {
  const other = install(site({ name: 'x', peerDependencies: { '@crombolo/crombolo': '0.1.0' } }))
  expect(other.code).toBe(ERROR_KINDS.refused.exitCode)
  expect(other.err).toContain(`and this is ${VERSION}`)
  expect(other.err).not.toContain('does not depend on @crombolo/crombolo')
})
