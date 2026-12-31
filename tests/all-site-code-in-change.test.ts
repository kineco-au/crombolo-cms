/**
 * Story 1220: every file of its own code a site's package carries goes in the change an import makes,
 * its packages and its extensions' among them, and is published and undone with it.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { dialectUnderTest } from './support/db.ts'
import { type DeployingSite, deployingSite, deployment } from './support/deploying-site.ts'
import { BACKOFFICE } from './support/harness.ts'
import { type TestRegistry, testRegistry } from './support/package-registry.ts'
import { writeFiles } from './support/schema-files.ts'

const JSON_HERE = '{ "name": "site", "crombolo": { "code": ["src/**"] } }\n'
const ROUTE = `export default { path: '/api/hello', GET: () => new Response('hello') }\n`

let registry: TestRegistry
let site: DeployingSite

beforeAll(async () => {
  registry = testRegistry()
  site = await deployingSite({
    files: {
      'package.json': JSON_HERE,
      'bunfig.toml': registry.bunfig,
      'extensions/shop/bunfig.toml': registry.bunfig,
    },
  })
}, 60_000)
afterAll(async () => {
  await site.close()
  await registry.stop()
})

const held = async (key: string) => (await site.diff(key)).files.map((f) => f.path).sort()
const there = (path: string) => existsSync(join(site.root, path))
const imported = async (workspace: string, code: Record<string, string>) => {
  const bytes = await deployment(site.h, (files) => {
    for (const [path, text] of Object.entries(code)) files.set(`code/${path}`, text)
  })
  const { status, body } = await site.apply(bytes, { workspace, aside: true })
  expect(status, JSON.stringify(body)).toBe(200)
  return {
    key: body.workspace?.key as string,
    notStaged: (body as { notStaged?: string[] }).notStaged,
  }
}
const publish = async (key: string) => {
  const done = await site.publish(key)
  expect(done.status, done.says).toBe(200)
  return JSON.parse(done.says) as { changeId: string; warnings: string[] }
}
const undo = async (id: string) =>
  site.ok(await site.send('POST', `${BACKOFFICE}/crombolo/api/changes/${id}/revert`, {}))
const put = (key: string, path: string, text: string) =>
  site.send('PUT', `${site.workspaces}/${key}/site-files`, { path, text })

describe(`all of a site's own code in a change (${dialectUnderTest})`, () => {
  test('an import holds its packages, config, a route and what else is its code', async () => {
    const word = registry.package()
    const code = {
      'package.json': word.json,
      'bun.lock': word.lock,
      'crombolo.config.ts': "export default { siteName: 'Sent' }\n",
      'routes/hello.ts': ROUTE,
      'src/words/greeting.ts': "export const greeting = 'hello'\n",
    }
    const { key, notStaged } = await imported('All', code)
    expect(notStaged).toEqual([])
    expect(await held(key)).toEqual(
      Object.keys(code)
        .map((path) => `site/${path}`)
        .sort(),
    )
    const { changeId, warnings } = await publish(key)
    expect(warnings).toEqual(['Its code takes effect once the site restarts.'])
    expect(site.text('src/words/greeting.ts')).toContain('hello')
    expect(there(`node_modules/${word.name}/package.json`)).toBe(true)
    await undo(changeId)
    expect(site.text('package.json')).toBe(JSON_HERE)
    expect(there('src/words/greeting.ts')).toBe(false)
    expect(there('bun.lock')).toBe(false)
  }, 60_000)

  test('an extension’s own folder is tried, installed, and installed again by the undo', async () => {
    const [first, second, missing] = [registry.package(), registry.package(), registry.package()]
    const installed = ({ name }: { name: string }) =>
      there(`extensions/shop/node_modules/${name}/package.json`)
    const of = ({ json, lock }: { json: string; lock: string }) => ({
      'extensions/shop/package.json': json,
      'extensions/shop/bun.lock': lock,
    })
    await publish((await imported('First', of(first))).key)
    expect(installed(first)).toBe(true)
    const { changeId } = await publish((await imported('Second', of(second))).key)
    expect(installed(second)).toBe(true)
    rmSync(join(site.root, 'extensions/shop/node_modules'), { recursive: true })
    await undo(changeId)
    expect(site.text('extensions/shop/package.json')).toBe(first.json)
    expect([installed(first), installed(second)]).toEqual([true, false])

    registry.gone(missing.name)
    const { key } = await imported('Missing', of(missing))
    const refused = await site.publish(key)
    expect(refused.status, refused.says).toBe(409)
    expect(refused.says).toContain(missing.name)
    expect(site.text('extensions/shop/package.json')).toBe(first.json)
  }, 60_000)

  test('a file by hand is one the site says is its code, and never its secrets', async () => {
    writeFiles(site.root, { 'package.json': JSON_HERE })
    const made = await site.ok(await site.send('POST', site.workspaces, { name: 'By hand' }))
    const { key } = (await made.json()) as { key: string }
    for (const [path, status] of [
      ['src/a.ts', 200],
      ['extensions/shop/package.json', 200],
      ['crombolo.extensions.json', 200],
      ['elsewhere/a.ts', 400],
      ['src/.env', 400],
      ['.env', 400],
      ['.ENV', 400],
      ['src/node_modules/a/index.js', 400],
      ['Components/shared/card.tsx', 400],
    ] as const)
      expect([path, (await put(key, path, 'a')).status]).toEqual([path, status])
  })
})
