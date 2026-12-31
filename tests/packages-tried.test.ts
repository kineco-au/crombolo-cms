/**
 * Story 1220: a publish that changes the site's packages installs them in a folder of its own first,
 * and is refused with nothing written where they can't be installed.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dialectUnderTest } from './support/db.ts'
import { type DeployingSite, deployingSite } from './support/deploying-site.ts'
import { type TestRegistry, testRegistry } from './support/package-registry.ts'

const CANNOT = 'Its packages can’t be installed'
const BEFORE = '{ "name": "site" }\n'

let registry: TestRegistry
let site: DeployingSite

beforeAll(async () => {
  registry = testRegistry()
  site = await deployingSite({ files: { 'package.json': BEFORE, 'bunfig.toml': registry.bunfig } })
}, 60_000)
afterAll(async () => {
  await site.close()
  await registry.stop()
})

const holding = async (files: Record<string, string>) => {
  const made = await site.ok(await site.send('POST', site.workspaces, { name: 'Packages' }))
  const { key } = (await made.json()) as { key: string }
  for (const [path, text] of Object.entries(files))
    await site.ok(await site.send('PUT', `${site.workspaces}/${key}/site-files`, { path, text }))
  return key
}
const publish = async (key: string, rehearse = false) => {
  const answered = await site.send('POST', `${site.workspaces}/${key}/publish`, { rehearse })
  return {
    status: answered.status,
    ...((await answered.json()) as { blockers?: string[]; changeId?: string }),
  }
}
const trials = () => {
  const dir = join(site.root, '.crombolo', 'trying')
  return existsSync(dir) ? readdirSync(dir) : []
}
const until = async (check: () => boolean) => {
  for (let i = 0; i < 200 && !check(); i++) await Bun.sleep(25)
  expect(check()).toBe(true)
}
const asWas = () => {
  expect(site.text('package.json')).toBe(BEFORE)
  expect(existsSync(join(site.root, 'bun.lock'))).toBe(false)
  expect(existsSync(join(site.root, 'node_modules'))).toBe(false)
  expect(trials()).toEqual([])
}

describe(`a publish that changes packages (${dialectUnderTest})`, () => {
  test('is refused where a package doesn’t exist, with the reason and nothing written', async () => {
    const word = registry.package()
    registry.gone(word.name)
    const key = await holding({ 'package.json': word.json, 'bun.lock': word.lock })
    const refused = await publish(key)
    expect(refused.status, JSON.stringify(refused)).toBe(409)
    expect(refused.blockers).toEqual([expect.stringContaining(CANNOT)])
    expect(refused.blockers?.[0]).toContain(word.name)
    expect(refused.blockers?.[0]).not.toContain(site.root)
    asWas()
  })

  test('is refused where the lockfile doesn’t match', async () => {
    const [word, other] = [registry.package(), registry.package()]
    const key = await holding({ 'package.json': word.json, 'bun.lock': other.lock })
    const refused = await publish(key)
    expect(refused.status, JSON.stringify(refused)).toBe(409)
    expect(refused.blockers?.[0]).toContain(CANNOT)
    expect(refused.blockers?.[0]).toContain('lockfile')
    asWas()
  })

  test('is not tried by the rehearsal, nor where something else refuses it', async () => {
    const word = registry.package()
    registry.gone(word.name)
    const key = await holding({ 'package.json': word.json, 'bun.lock': word.lock })
    expect((await publish(key, true)).status).toBe(200)
    const broken = await holding({ 'package.json': word.json, 'bun.lock': word.lock })
    await site.ok(
      await site.send('PUT', `${site.workspaces}/${broken}/site-files`, {
        path: 'crombolo.config.ts',
        text: 'export default {}\n',
      }),
    )
    writeFileSync(join(site.root, 'crombolo.config.ts'), "export default { siteName: 'Mine' }\n")
    const refused = await publish(broken)
    rmSync(join(site.root, 'crombolo.config.ts'))
    expect(refused.status).toBe(409)
    expect(refused.blockers?.[0]).not.toContain(CANNOT)
    expect(registry.asked(word.name)).toBe(0)
  })

  test('is refused where the site’s packages were changed while it was tried', async () => {
    const word = registry.package()
    const key = await holding({ 'bun.lock': word.lock, 'package.json': word.json })
    const release = registry.hold()
    const publishing = publish(key)
    await until(() => registry.asked(word.name) > 0)
    expect(trials()).toHaveLength(1)
    writeFileSync(join(site.root, 'bun.lockb'), 'another')
    release()
    const refused = await publishing
    rmSync(join(site.root, 'bun.lockb'))
    expect(refused.status, JSON.stringify(refused)).toBe(409)
    expect(refused.blockers).toEqual([
      'The site’s packages were changed meanwhile. Publish it again.',
    ])
    asWas()
  })

  test('goes live where they can be, and leaves nothing behind it', async () => {
    const word = registry.package()
    const key = await holding({ 'package.json': word.json, 'bun.lock': word.lock })
    const done = await publish(key)
    expect(done.status, JSON.stringify(done)).toBe(200)
    // Tried, then installed.
    expect(registry.asked(word.name)).toBe(2)
    expect(site.text('package.json')).toBe(word.json)
    expect(site.text('bun.lock')).toBe(word.lock)
    expect(trials()).toEqual([])
  })
})
