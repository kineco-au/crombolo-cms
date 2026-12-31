/**
 * Story 1222: an extension that comes with the site's code is in that change, its code and its
 * content, and both go live as it is published. One installed on the site itself is live at once.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { NodeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type DeployingSite, deployingSite, deployment } from './support/deploying-site.ts'
import { type TestRegistry, testRegistry } from './support/package-registry.ts'

const SITE = '{ "name": "site" }\n'

let registry: TestRegistry
let site: DeployingSite

beforeAll(async () => {
  registry = testRegistry()
  site = await deployingSite({ files: { 'package.json': SITE, 'bunfig.toml': registry.bunfig } })
}, 60_000)
afterAll(async () => {
  await site.close()
  await registry.stop()
})

const live = async (key: string) => {
  const node = await new NodeRepository(site.h.server.db).byKey(key)
  return node !== undefined && node.workspaceId === null
}

describe(`an extension that comes with the site’s code (${dialectUnderTest})`, () => {
  test('is in its change, code and content, and live once that is published', async () => {
    await site.page('notice', 'Notice')
    const shop = registry.package()
    const added = crypto.randomUUID()
    const files = {
      'crombolo.extensions.json': `${JSON.stringify({ shop: { name: shop.name, version: '1.0.0' } }, null, 2)}\n`,
      'extensions/shop/package.json': shop.json,
      'extensions/shop/bun.lock': shop.lock,
    }
    const bytes = await deployment(site.h, (all, set) => {
      all.set('code/package.json', SITE)
      for (const [path, text] of Object.entries(files)) all.set(`code/${path}`, text)
      const like = set.nodes.find((node) => node.variants[0]?.name === 'Notice')
      if (!like) throw new Error('The site has no notice to copy')
      set.nodes.push({
        ...structuredClone(like),
        key: added,
        variants: like.variants.map((variant) => ({ ...variant, name: 'Shop' })),
      })
    })
    const { status, body } = await site.apply(bytes, { workspace: 'Shop', aside: true })
    expect(status, JSON.stringify(body)).toBe(200)
    expect((body as { notStaged?: string[] }).notStaged ?? []).toEqual([])

    const root = join(site.root, 'extensions', 'shop')
    const key = body.workspace?.key as string
    expect((await site.diff(key)).files.map((f) => f.path)).toEqual(
      expect.arrayContaining(Object.keys(files).map((path) => `site/${path}`)),
    )
    expect(existsSync(root)).toBe(false)
    expect(existsSync(join(site.root, 'crombolo.extensions.json'))).toBe(false)
    expect(await live(added)).toBe(false)

    const done = await site.publish(key)
    expect(done.status, done.says).toBe(200)
    for (const [path, text] of Object.entries(files)) expect(site.text(path)).toBe(text)
    expect(existsSync(join(root, 'node_modules', shop.name, 'package.json'))).toBe(true)
    expect(await live(added)).toBe(true)
  }, 60_000)
})
