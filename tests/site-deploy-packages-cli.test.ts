/**
 * Story 1220: a CI job's `site deploy` publishes the site's packages with the rest of its change and
 * has them installed; where they aren't, the site isn't restarted. `crombolo revert` puts them back.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { atStopPoints, RemotePermissions } from '@crombolo/core'
import { commandBeside } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { hostedContent } from './support/hosted-content.ts'
import { type TestRegistry, testRegistry } from './support/package-registry.ts'
import { writeFiles } from './support/schema-files.ts'
import { undoneByCommand } from './support/undone.ts'

const RIGHTS = [
  RemotePermissions.PushProtected,
  RemotePermissions.ApplyTypes,
  RemotePermissions.InstallCode,
]

let registry: TestRegistry
let site: Awaited<ReturnType<typeof hostedContent>>
let laptop: string
let watching = () => {}

beforeAll(async () => {
  registry = testRegistry()
  site = await hostedContent(
    { runtimeInstalls: true },
    {
      access: 'all',
      files: { 'package.json': '{ "name": "site" }\n', 'bunfig.toml': registry.bunfig },
    },
  )
  laptop = mkdtempSync(join(process.cwd(), 'output', 'site-deploy-packages-'))
  for (const part of ['schema', 'components'])
    cpSync(join(site.root, part), join(laptop, part), { recursive: true })
  git('init', '--quiet', '--initial-branch', 'main')
}, 60_000)
afterAll(async () => {
  watching()
  rmSync(laptop, { recursive: true, force: true })
  await site.close()
  await registry.stop()
})

const git = (...args: string[]) => {
  const who = ['-c', 'user.name=t', '-c', 'user.email=t@example.com']
  const ran = Bun.spawnSync(['git', ...who, ...args], { cwd: laptop })
  expect(ran.exitCode, ran.stderr.toString()).toBe(0)
}
const run = (token: string, args: string[]) =>
  commandBeside([...args, '--profile', 'prod', '-o', 'json'], {
    cwd: laptop,
    env: {
      ...process.env,
      CROMBOLO_DB: 'sqlite',
      CROMBOLO_SQLITE_FILE: ':memory:',
      CROMBOLO_PROFILES_FILE: join(site.dir, 'profiles'),
      CROMBOLO_TOKEN: token,
    },
  })
const deploy = async (name: string, word: ReturnType<TestRegistry['package']>, more: string[]) => {
  writeFiles(laptop, { 'package.json': word.json, 'bun.lock': word.lock })
  git('add', '-A')
  git('commit', '--quiet', '-m', name)
  return run(await site.ci(name, {}, RIGHTS), ['site', 'deploy', '--yes', ...more])
}
/** `run` asks for JSON itself. */
const withoutOutput = (args: readonly string[]) => args.filter((a) => a !== '-o' && a !== 'json')
const installed = ({ name }: { name: string }) =>
  existsSync(join(site.root, 'node_modules', name, 'package.json'))

describe(`packages in a deploy (${dialectUnderTest}, story 1220)`, () => {
  test('are published by a CI job and installed, and its undo puts the files back', async () => {
    const word = registry.package()
    const ran = await deploy('first', word, ['--no-restart'])
    expect(ran.code, ran.out + ran.err).toBe(0)
    const { change, notStaged } = JSON.parse(ran.out) as { change: string; notStaged: string[] }
    expect(notStaged).toEqual([])
    expect(readFileSync(join(site.root, 'package.json'), 'utf8')).toBe(word.json)
    expect(installed(word)).toBe(true)
    const token = await site.ci('undoes', {}, RIGHTS)
    await undoneByCommand((args) => run(token, withoutOutput(args)), change, ['file-removed'])
    expect(readFileSync(join(site.root, 'package.json'), 'utf8')).toBe('{ "name": "site" }\n')
  }, 60_000)

  test('kept in the site as files are in the change, and its undo takes them away (story 1259)', async () => {
    const word = registry.package()
    const [asked = ''] = Object.values(JSON.parse(word.lock).packages) as string[][]
    const [, at = '', , integrity] = asked
    const bytes = await (await fetch(at)).bytes()
    const kept = join('bundles', `${word.name}-1.0.0.tgz`)
    await Bun.write(join(laptop, kept), bytes)
    const dependencies = { [word.name]: `file:${kept}` }
    const ran = await deploy(
      'kept',
      {
        name: word.name,
        json: JSON.stringify({ name: 'site', dependencies }),
        lock: JSON.stringify({
          lockfileVersion: 1,
          workspaces: { '': { name: 'site', dependencies } },
          packages: { [word.name]: [`${word.name}@${kept}`, {}, integrity] },
        }),
      },
      ['--no-restart'],
    )
    expect(ran.code, ran.out + ran.err).toBe(0)
    const { change, runId, notStaged } = JSON.parse(ran.out) as {
      change: string
      runId: string | null
      notStaged: string[]
    }
    expect([runId, notStaged]).toEqual([null, []])
    expect(readFileSync(join(site.root, kept)).equals(bytes)).toBe(true)
    expect(installed(word)).toBe(true)
    const token = await site.ci('undoes it', {}, RIGHTS)
    await undoneByCommand((args) => run(token, withoutOutput(args)), change, ['file-removed'])
    expect(existsSync(join(site.root, kept))).toBe(false)
    rmSync(join(laptop, kept))
  }, 60_000)

  test('that can’t be had once it is live leave the site as it runs', async () => {
    const word = registry.package()
    watching = atStopPoints((point) => {
      if (point === 'publish:committed') registry.gone(word.name)
    })
    const ran = await deploy('second', word, [])
    watching()
    expect(ran.code, ran.out + ran.err).not.toBe(0)
    expect(ran.out + ran.err).toContain('it was not restarted')
    expect(ran.out + ran.err).toContain('aren’t installed yet')
    expect(ran.out + ran.err).not.toContain('Restarting')
  }, 60_000)
})
