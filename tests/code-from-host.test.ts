/**
 * Story 1220: where the host delivers the site's code (`codeFromHost`), no change holds its config,
 * its packages or its server code; and an import on a site that installs nothing while it runs.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { REMOTE_API_PATH, restartPending } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import {
  type Applied,
  CARD,
  type DeployingSite,
  deployingSite,
  deployment,
  sha256,
} from './support/deploying-site.ts'
import { ORIGIN } from './support/harness.ts'

const CONFIG = (name: string) => `export default { siteName: '${name}' }\n`
const ROUTE = `export default { path: '/api/hello', GET: () => new Response('hello') }\n`
const NEW_CARD = 'export const Card = () => <p>New card</p>\n'
const PACKAGES = '{ "name": "site", "crombolo": { "code": ["src/**"] } }\n'
const ELSEWHERE = 'This site’s code is installed elsewhere'

let site: DeployingSite
const config = () => site.h.server.config as { runtimeInstalls: boolean; codeFromHost?: boolean }

beforeAll(async () => {
  site = await deployingSite({
    files: { 'crombolo.config.ts': CONFIG('As it was'), 'package.json': PACKAGES },
  })
}, 60_000)
afterAll(() => site.close())
beforeEach(() => {
  config().runtimeInstalls = false
  config().codeFromHost = true
})

const held = async (key: string) => (await site.diff(key)).files.map((f) => f.path).sort()
const sent = (files: Record<string, string>) =>
  deployment(site.h, (all) => {
    for (const [path, text] of Object.entries(files)) all.set(path, text)
  })
type Answer = Applied & { notStaged?: string[]; publishedToMain?: unknown; rest?: unknown }
const put = async (key: string, path: string, text: string) =>
  site.send('PUT', `${site.workspaces}/${key}/site-files`, { path, text })
const opened = async (name: string) => {
  const made = await site.ok(await site.send('POST', site.workspaces, { name }))
  return ((await made.json()) as { key: string }).key
}

describe(`a site whose code its host delivers (${dialectUnderTest})`, () => {
  test('an import leaves its code out by name, and holds the rest', async () => {
    const bytes = await sent({
      [CARD]: NEW_CARD,
      'code/crombolo.config.ts': CONFIG('Sent'),
      'code/routes/hello.ts': ROUTE,
      'code/package.json': '{ "name": "site", "dependencies": { "ky": "^1.0.0" } }\n',
    })
    const { status, body } = await site.apply(bytes, { workspace: 'Import', aside: true })
    expect(status, JSON.stringify(body)).toBe(200)
    expect(await held(body.workspace?.key as string)).toEqual([CARD])
    expect((body as Answer).notStaged?.sort()).toEqual([
      'code/crombolo.config.ts',
      'code/package.json',
      'code/routes/hello.ts',
    ])
  })

  test('a deploy publishes the rest and writes none of its code beside it', async () => {
    const bytes = await sent({
      [CARD]: NEW_CARD,
      'code/crombolo.config.ts': CONFIG('Sent'),
      'code/routes/hello.ts': ROUTE,
      'code/package.json': '{ "name": "site", "dependencies": { "ky": "^1.0.0" } }\n',
    })
    const { status, body } = await site.apply(bytes, {
      workspace: undefined,
      new: undefined,
      deploys: true,
      publish: true,
    })
    expect(status, JSON.stringify(body)).toBe(200)
    expect((body as Answer).notStaged).toContain('code/crombolo.config.ts')
    expect((body as Answer).rest).toBeUndefined()
    expect(site.text('crombolo.config.ts')).toContain('As it was')
    expect(site.text('package.json')).toBe(PACKAGES)
    expect(existsSync(join(site.root, 'routes', 'hello.ts'))).toBe(false)
    expect(restartPending(site.root)).toBeUndefined()
  })

  test('a workspace is given none', async () => {
    const key = await opened('By hand')
    const refused = await put(key, 'crombolo.config.ts', CONFIG('By hand'))
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain(ELSEWHERE)
    expect(await held(key)).toEqual([])
  })

  test('one that held some already is published once it is taken out', async () => {
    config().codeFromHost = false
    const key = await opened('From before')
    await site.ok(await put(key, 'crombolo.config.ts', CONFIG('From before')))
    config().codeFromHost = true
    for (const rehearse of [true, false]) {
      const refused = await site.send('POST', `${site.workspaces}/${key}/publish`, { rehearse })
      expect(refused.status).toBe(409)
      const { blockers } = (await refused.json()) as { blockers: string[] }
      expect(blockers).toHaveLength(1)
      expect(blockers[0]).toContain(ELSEWHERE)
      expect(blockers[0]).toContain('crombolo.config.ts')
    }
    await site.ok(
      await site.send('DELETE', `${site.workspaces}/${key}/changes`, {
        path: 'site/crombolo.config.ts',
      }),
    )
    expect(await held(key)).toEqual([])
    expect(site.text('crombolo.config.ts')).toContain('As it was')
  })

  test('undoing a change published before that holds some is not published', async () => {
    config().codeFromHost = false
    const key = await opened('Published before')
    await site.ok(await put(key, 'routes/before.ts', ROUTE))
    const published = await site.send('POST', `${site.workspaces}/${key}/publish`, {})
    const { changeId } = (await published.json()) as { changeId: string }
    expect(published.status).toBe(200)
    config().codeFromHost = true
    const undo = await site.send(
      'POST',
      `${site.workspaces.replace(/workspaces$/, 'changes')}/${changeId}/revert`,
      {},
    )
    expect(undo.status).toBe(200)
    const { change } = (await undo.json()) as { change: { key: string } }
    const refused = await site.send('POST', `${site.workspaces}/${change.key}/publish`, {})
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain(ELSEWHERE)
    expect(site.text('routes/before.ts')).toBe(ROUTE)
  })
})

describe('a site that installs no packages while it runs', () => {
  beforeEach(() => {
    config().codeFromHost = false
  })

  test('takes an import whose change it could publish, with the site’s code in it', async () => {
    const bytes = await sent({
      [CARD]: 'export const Card = () => <p>Another</p>\n',
      'code/crombolo.config.ts': CONFIG('Imported'),
      'code/package.json': PACKAGES,
    })
    const { status, body } = await site.apply(bytes, { workspace: 'Code', aside: true })
    expect(status, JSON.stringify(body)).toBe(200)
    const key = body.workspace?.key as string
    expect(await held(key)).toEqual([CARD, 'site/crombolo.config.ts'].sort())
    const published = await site.publish(key)
    expect(published.status, published.says).toBe(200)
  })

  test('refuses a deploy with code in it at its check, and leaves nothing waiting', async () => {
    const bytes = await sent({
      [CARD]: NEW_CARD,
      'code/crombolo.config.ts': CONFIG('Deployed'),
      'code/package.json': '{ "name": "site", "dependencies": { "ky": "^1.0.0" } }\n',
    })
    const waiting = async () => {
      const { items } = (await (await site.send('GET', site.workspaces)).json()) as {
        items: Array<{ key: string }>
      }
      return items.length
    }
    const before = await waiting()
    const { status, body } = await site.apply(bytes, {
      workspace: undefined,
      new: undefined,
      deploys: true,
      publish: true,
    })
    expect(status).toBe(409)
    expect((body as unknown as { code: string }).code).toBe('installs-elsewhere')
    expect(await waiting()).toBe(before)
    expect(site.text('package.json')).toBe(PACKAGES)
    expect(site.text(CARD)).not.toBe(NEW_CARD)
  })
})

// Last: on Postgres the site opened here takes the place of the one above.
describe('a change with a site’s own code in it, sent to a site whose host delivers it', () => {
  test('a workspace pushed there, or a change, is refused with nothing staged', async () => {
    config().codeFromHost = false
    const remote = `${ORIGIN}${REMOTE_API_PATH}/environments/production`
    const take = async (path: string) => {
      const taken = await site.h.server.fetch(
        new Request(`${remote}/${path}`, { headers: { cookie: site.h.cookie() } }),
      )
      expect(taken.status, await taken.clone().text()).toBe(200)
      return new Uint8Array(await taken.arrayBuffer())
    }
    const key = await opened('Away')
    await site.ok(await put(key, 'crombolo.config.ts', CONFIG('Away')))
    const pushed = await take(`workspaces/${key}/change?linked=true`)
    const link = encodeURIComponent(
      JSON.stringify({ workspace: key, name: 'Away', site: { name: 'Riverside' } }),
    )
    const published = await site.send('POST', `${site.workspaces}/${key}/publish`, {})
    const { changeId } = (await published.json()) as { changeId: string }
    const change = await take(`changes/${changeId}/bundle`)

    const hosted = await deployingSite({
      files: { 'crombolo.config.ts': CONFIG('As it was'), 'package.json': PACKAGES },
      config: { codeFromHost: true },
    })
    try {
      const listed = async () => (await hosted.send('GET', hosted.workspaces)).json()
      const before = await listed()
      const sends: Array<[Uint8Array, string]> = [
        [pushed, `?stage=true&link=${link}`],
        [change, '?stage=true'],
        [change, '?check=true'],
        [change, ''],
      ]
      for (const [bytes, asked] of sends) {
        const refused = await hosted.h.server.fetch(
          new Request(`${remote}/changes${asked}`, {
            method: 'PUT',
            body: new Blob([bytes as Uint8Array<ArrayBuffer>]),
            headers: {
              cookie: hosted.h.cookie(),
              'content-type': 'application/gzip',
              'crombolo-sha256': sha256(bytes),
            },
          }),
        )
        const said = await refused.text()
        expect(refused.status, said).toBe(409)
        expect(said).toContain('this site’s code is installed elsewhere')
        expect(said).toContain('crombolo.config.ts')
      }
      expect(await listed()).toEqual(before)
    } finally {
      await hosted.close()
    }
  }, 60_000)
})
