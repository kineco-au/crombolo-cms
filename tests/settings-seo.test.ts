/**
 * Story 544: the search and sharing settings a change carries (site name, title suffix,
 * default image, not-found page) are saved in a workspace's own file there, and in Main as
 * the person's edit; the sitemap, indexing and robots.txt stay with the site, also when locked.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  ChangeRepository,
  readKeyValue,
  SETTINGS_SEO_FILE,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { SEO_SETTINGS_KEY, seoFileWith, withSeoFile } from '@crombolo/server'
import { databaseFileText } from '../packages/server/src/database-files.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { inMain } from './support/in-main.ts'

const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})

const SETTINGS = `${BACKOFFICE}/crombolo/api/seo/settings`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

async function site(extra: Record<string, unknown> = {}) {
  const h = await signedInServer({ config: { workspaces: true, ...extra } as never })
  open.push(h)
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const effective = async (workspace?: string) =>
    (
      (await (await send('GET', SETTINGS, undefined, workspace)).json()) as {
        effective: { siteName: string; sitemap: boolean }
      }
    ).effective
  const saved = async () =>
    JSON.parse((await readKeyValue(h.server.db, SEO_SETTINGS_KEY)) ?? '{}') as Record<
      string,
      unknown
    >
  const edits = async () => {
    const changes = new ChangeRepository(h.server.db)
    const found: Array<{ madeBy: string | null; after: string | null }> = []
    for (const change of (await changes.list()).items)
      for (const item of await changes.itemsOf(change.id))
        if (item.path === SETTINGS_SEO_FILE)
          found.push({ madeBy: change.madeBy, after: item.after })
    return found
  }
  return { h, send, effective, saved, edits }
}

describe('the settings file', () => {
  test('carried values are written to it and read back over Main’s', () => {
    const text = seoFileWith(null, { siteName: 'Spring', sitemap: false })
    expect(text).toBe('{"key":"siteName","value":"Spring"}\n')
    expect(withSeoFile({ siteName: 'Acme', robotsTxt: 'x' }, text)).toEqual({
      siteName: 'Spring',
      robotsTxt: 'x',
    })
    expect(seoFileWith(text, { siteName: null })).toBeNull()
    expect(withSeoFile({ siteName: 'Acme', titleSuffix: ' | A' }, null)).toEqual({})
  })
})

describe(`search and sharing settings travel in a change (${dialectUnderTest})`, () => {
  test('a site name published is the person’s edit, held in the file', async () => {
    const { h, edits } = await site()
    await inMain(h, async (main) => {
      expect((await main.put(SETTINGS, { siteName: 'Acme Spring' })).status).toBe(200)
    })
    expect(await databaseFileText(h.server.db, SETTINGS_SEO_FILE)).toContain('Acme Spring')
    const me = await h.json<{ id: string }>(`${V1}/user/current`)
    const found = await edits()
    expect(found).toHaveLength(1)
    expect(found[0]?.madeBy).toBe(me.id)
  })

  test('the sitemap is saved at once and is not in the file', async () => {
    const { h, send, saved, edits } = await site()
    const { key } = (await (await send('POST', WORKSPACES, { name: 'Spring' })).json()) as {
      key: string
    }
    expect((await send('PUT', SETTINGS, { sitemap: false }, key)).status).toBe(200)
    expect((await saved()).sitemap).toBe(false)
    expect(await databaseFileText(h.server.db, SETTINGS_SEO_FILE)).toBeNull()
    expect(await edits()).toEqual([])
  })

  test('in a workspace a site name is saved in its own file, Main unchanged', async () => {
    const { h, send, effective, saved, edits } = await site()
    const opened = await send('POST', WORKSPACES, { name: 'Spring sale' })
    expect(opened.status).toBe(201)
    const { key } = (await opened.json()) as { key: string }
    expect((await send('PUT', SETTINGS, { siteName: 'Spring' }, key)).status).toBe(200)

    expect((await effective(key)).siteName).toBe('Spring')
    expect((await effective()).siteName).not.toBe('Spring')
    expect((await saved()).siteName).toBeUndefined()
    expect(await edits()).toEqual([])
    const workspace = await new WorkspaceRepository(h.server.db).byKey(key)
    const own = await new WorkspaceFileRepository(h.server.db).held(
      workspace?.id as number,
      SETTINGS_SEO_FILE,
    )
    expect(own?.text).toContain('"Spring"')
  })

  test('a locked site refuses a site name and takes robots.txt', async () => {
    const { send, saved } = await site({
      contentEditing: 'locked',
      contentEditedAt: 'https://edit.example.test/crombolo',
    })
    const refused = await send('PUT', SETTINGS, { siteName: 'Elsewhere' })
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { editedAt?: string }).editedAt).toBe(
      'https://edit.example.test/crombolo',
    )
    expect((await send('PUT', SETTINGS, { robotsTxt: 'User-agent: *\nDisallow:' })).status).toBe(
      200,
    )
    expect(await saved()).toEqual({ robotsTxt: 'User-agent: *\nDisallow:' })
  })
})
