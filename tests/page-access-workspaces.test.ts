/**
 * Story 460: who may see a page is part of the page. Set, changed or removed in a
 * workspace it lands there, is served on the workspace's address, and its merge puts it
 * in Main; changed on both sides it is a conflict on `@access`, settled either way; set
 * straight in Main it closes the person's change and is announced, as a publish is.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const PAGE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
})
`

const VIEW = `export default function Page({ model }) {
  return <main><h1>{model.name}</h1></main>
}
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const label = (key: string) => key.replaceAll('-', '')
const heading = (body: string) => /<h1>([^<]*)<\/h1>/.exec(body)?.[1]

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'page-access-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
    'components/content-types/contentPage.tsx': VIEW,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
    },
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
    ?.key as string
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const page = async (name: string, parent: string | null = null) => {
    const created = await send('POST', `${V1}/document`, {
      documentType: { id: typeKey },
      parent: parent ? { id: parent } : null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    const published = await send('PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status).toBe(200)
    return key
  }
  const group = async (name: string) => {
    const made = await send('POST', `${V1}/member-group`, { name })
    expect(made.status).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  const opened = async (name: string) => {
    const response = await send('POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    return ((await response.json()) as { key: string }).key
  }
  const home = await page('Home')
  const login = await page('Login')
  const denied = await page('Denied')
  await group('Subscribers')
  await group('Gold')
  const rule = (groups: string[]) => ({
    memberUserNames: [],
    memberGroupNames: groups,
    loginDocument: { id: login },
    errorDocument: { id: denied },
  })
  /** Who may see Home: its groups, or null for no rule; in a workspace when one is named. */
  const groupsOn = async (key: string, workspace?: string) => {
    const read = await send('GET', `${V1}/document/${key}/public-access`, undefined, workspace)
    if (read.status === 404) return null
    expect(read.status, await read.clone().text()).toBe(200)
    return ((await read.json()) as { groups: Array<{ name: string }> }).groups.map((g) => g.name)
  }
  const merge = async (workspace: string, accept: string[] = []) =>
    send('POST', `${WORKSPACES}/${workspace}/publish`, { accept })
  const visit = (url: string, cookie?: string) =>
    h.server.fetch(new Request(url, { headers: cookie ? { cookie } : {}, redirect: 'manual' }))
  return { h, send, page, group, opened, home, login, denied, rule, groupsOn, merge, visit }
}

describe(`who may see a page, in a workspace (${dialectUnderTest}, story 460)`, () => {
  test('set, changed and removed in a workspace it lands there, and its merge puts it in Main', async () => {
    const s = await site()
    const work = await s.opened('Members only')
    const set = await s.send(
      'POST',
      `${V1}/document/${s.home}/public-access`,
      s.rule(['Subscribers']),
      work,
    )
    expect(set.status, await set.clone().text()).toBe(201)
    expect(await s.groupsOn(s.home, work)).toEqual(['Subscribers'])
    expect(await s.groupsOn(s.home)).toBeNull()
    const changed = await s.send(
      'PUT',
      `${V1}/document/${s.home}/public-access`,
      s.rule(['Gold', 'Subscribers']),
      work,
    )
    expect(changed.status).toBe(200)
    expect(await s.groupsOn(s.home, work)).toEqual(['Gold', 'Subscribers'])

    const preview = (await (await s.send('GET', `${WORKSPACES}/${work}/publish`)).json()) as {
      pages: Array<{ key: string; changes: string[] }>
    }
    expect(preview.pages.find((p) => p.key === s.home)?.changes).toEqual(['who may see it'])
    const merged = await s.merge(work)
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(await s.groupsOn(s.home)).toEqual(['Gold', 'Subscribers'])
    // A visitor signed out is shown the sign-in page in its place.
    expect(heading(await (await s.visit('http://localhost/')).text())).toBe('Login')

    // Removed in another, Main's rule stays until that one merges.
    const again = await s.opened('Open again')
    expect(
      (await s.send('DELETE', `${V1}/document/${s.home}/public-access`, undefined, again)).status,
    ).toBe(200)
    expect(await s.groupsOn(s.home, again)).toBeNull()
    expect(
      (await s.send('DELETE', `${V1}/document/${s.home}/public-access`, undefined, again)).status,
    ).toBe(404)
    expect(await s.groupsOn(s.home)).toEqual(['Gold', 'Subscribers'])
    expect((await s.merge(again)).status).toBe(200)
    expect(await s.groupsOn(s.home)).toBeNull()
    expect(heading(await (await s.visit('http://localhost/')).text())).toBe('Home')
  }, 30_000)

  test('set straight in Main, it closes the change and is announced, as a publish is', async () => {
    aboutMain('1119')
    const s = await site()
    const announced = async () =>
      (
        await s.h.server.db.q
          .selectFrom('content_event')
          .select('facts')
          .where('kind', '=', 'change-published')
          .execute()
      ).map(
        (e) =>
          (JSON.parse(String(e.facts)) as { webhook: { change: { key: string; kind?: string } } })
            .webhook.change,
      )
    const access = async () => (await announced()).filter((c) => c.kind === 'access')
    expect(await access()).toEqual([])
    const set = await s.send('POST', `${V1}/document/${s.home}/public-access`, s.rule(['Gold']))
    expect(set.status, await set.clone().text()).toBe(201)
    const once = await access()
    expect(once).toHaveLength(1)
    const removed = await s.send('DELETE', `${V1}/document/${s.home}/public-access`)
    expect(removed.status).toBe(200)
    const twice = await access()
    expect(twice).toHaveLength(2)
    // Each closed a change of its own.
    expect(new Set(twice.map((c) => c.key)).size).toBe(2)
  }, 30_000)

  test("a workspace's address serves its rule; Main's is as it was", async () => {
    const s = await site()
    const work = await s.opened('Members only')
    expect(
      (
        await s.send(
          'POST',
          `${V1}/document/${s.home}/public-access`,
          s.rule(['Subscribers']),
          work,
        )
      ).status,
    ).toBe(201)
    const opening = (await (
      await s.send('POST', `${WORKSPACES}/${work}/open`, { path: '/' })
    ).json()) as { url: string }
    const handed = await s.visit(opening.url)
    const cookie = (handed.headers.getSetCookie()[0] ?? '').split(';')[0] as string
    const there = await s.visit(`http://${label(work)}.preview.test/`, cookie)
    expect(there.status).toBe(200)
    expect(heading(await there.text())).toBe('Login')
    expect(heading(await (await s.visit('http://localhost/')).text())).toBe('Home')
  }, 30_000)

  test('a rule changed in the workspace and in Main is a conflict on who may see it, settled either way', async () => {
    for (const side of ['mine', 'theirs'] as const) {
      const s = await site()
      const work = await s.opened(`Settled ${side}`)
      await s.send('POST', `${V1}/document/${s.home}/public-access`, s.rule(['Gold']), work)
      expect(
        (await s.send('POST', `${V1}/document/${s.home}/public-access`, s.rule(['Subscribers'])))
          .status,
      ).toBe(201)
      const refused = await s.merge(work)
      expect(refused.status).toBe(409)
      expect(await refused.text()).toContain('who may see it')
      const answered = await s.send('POST', `${WORKSPACES}/${work}/conflicts`, {
        page: s.home,
        answers: { '@access': side },
      })
      expect(answered.status, await answered.clone().text()).toBe(200)
      expect(await s.groupsOn(s.home, work)).toEqual(side === 'mine' ? ['Gold'] : ['Subscribers'])
      const merged = await s.merge(work)
      expect(merged.status, await merged.clone().text()).toBe(200)
      expect(await s.groupsOn(s.home)).toEqual(side === 'mine' ? ['Gold'] : ['Subscribers'])
      await open.pop()?.db.close()
    }
  }, 60_000)

  test('a rule naming a group the site lacks merges, and the merge view says so', async () => {
    const s = await site()
    const work = await s.opened('Platinum')
    const platinum = await s.group('Platinum')
    await s.send('POST', `${V1}/document/${s.home}/public-access`, s.rule(['Platinum']), work)
    expect((await s.h.del(`${V1}/member-group/${platinum}`)).status).toBe(200)
    const preview = (await (await s.send('GET', `${WORKSPACES}/${work}/publish`)).json()) as {
      notes?: Array<{ key: string; group: string }>
    }
    expect(preview.notes?.map((n) => [n.key, n.group])).toEqual([[s.home, 'Platinum']])
    expect((await s.merge(work)).status).toBe(200)
    expect(heading(await (await s.visit('http://localhost/')).text())).toBe('Login')
  }, 30_000)

  test('a page made in a workspace takes its rule with it', async () => {
    const s = await site()
    const work = await s.opened('New section')
    const typeKey = (await new ContentTypeRepository(s.h.server.db).byAlias('contentPage'))
      ?.key as string
    const made = await s.send(
      'POST',
      `${V1}/document`,
      {
        documentType: { id: typeKey },
        parent: { id: s.home },
        values: [],
        variants: [{ culture: null, segment: null, name: 'Members' }],
      },
      work,
    )
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    expect(
      (await s.send('POST', `${V1}/document/${key}/public-access`, s.rule(['Gold']), work)).status,
    ).toBe(201)
    expect(await s.groupsOn(key, work)).toEqual(['Gold'])
    expect((await s.merge(work)).status).toBe(200)
    expect(await s.groupsOn(key)).toEqual(['Gold'])
  }, 30_000)

  test('on a locked site it is refused, as a page write is', async () => {
    const s = await site()
    s.h.server.config.contentEditing = 'locked'
    const refused = await s.send('POST', `${V1}/document/${s.home}/public-access`, s.rule(['Gold']))
    expect(refused.status).toBe(409)
    expect(await s.groupsOn(s.home)).toBeNull()
  }, 30_000)
})
