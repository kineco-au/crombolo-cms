/**
 * Story 236: the Content section's Overview. Pages by last change, how many are
 * drafts or published, and what people did, each narrowed to the pages the
 * signed-in user may see; and the words the dashboard puts on them.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, SUPER_USER_KEY } from '@crombolo/data'
import {
  activityWords,
  ago,
  codeSettingOf,
  firstName,
} from '../packages/backoffice-host/plugin/overview-format.js'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const OVERVIEW = `${BACKOFFICE}/crombolo/api/overview`

const PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Story page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`

interface Overview {
  pages: {
    total: number
    items: Array<{
      key: string
      name: string
      type: string
      state: string
      author: { key: string; name: string } | null
    }>
  }
  counts: { drafts: number; published: number }
  activity: Array<{ key: string; name: string; action: string; who: string; by: string | null }>
  newPageUnder: string | null
  mayReadAudit: boolean
}

let h: Harness
let root: string
let typeKey: string
const keys: Record<string, string> = {}

async function create(name: string, parent: string | null): Promise<string> {
  const response = await h.post(`${V1}/document`, {
    documentType: { id: typeKey },
    parent: parent ? { id: parent } : null,
    template: null,
    values: [],
    variants: [{ culture: null, segment: null, name }],
  })
  if (response.status !== 201) throw new Error(`create ${name}: ${await response.text()}`)
  return response.headers.get('umb-generated-resource') as string
}

const publish = async (key: string) => {
  const response = await h.put(`${V1}/document/${key}/publish`, {
    publishSchedules: [{ culture: null }],
  })
  if (!response.ok) throw new Error(`publish: ${await response.text()}`)
}

beforeAll(async () => {
  root = mkdtempSync(join(process.cwd(), 'output', 'overview-'))
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
  })
  aboutMain('1123')
  h = await signedInServer({
    eachPublished: true,
    config: { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components') },
  })
  typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key as string
  keys.harbour = await create('Harbour', null)
  keys.vault = await create('Vault', null)
  keys.lights = await create('Harbour lights', keys.harbour)
  keys.secret = await create('Secret plans', keys.vault)
  await publish(keys.harbour)
  await publish(keys.vault)
  await publish(keys.secret)
}, 60_000)

afterAll(async () => {
  await h.db.close().catch(() => {})
  rmSync(root, { recursive: true, force: true })
})

describe(`the Overview (${dialectUnderTest})`, () => {
  test('an administrator sees every page, newest change first, with its type, state and author', async () => {
    const overview = await h.json<Overview>(OVERVIEW)
    expect(overview.pages.total).toBe(4)
    expect(overview.pages.items.map((p) => p.name)).toEqual([
      'Secret plans',
      'Vault',
      'Harbour',
      'Harbour lights',
    ])
    expect(overview.pages.items[0]).toMatchObject({ type: 'Story page', state: 'published' })
    expect(overview.pages.items[0]?.author?.name).toBeTruthy()
    expect(overview.counts).toEqual({ drafts: 1, published: 3 })
    expect(overview.newPageUnder).toBeNull()
    expect(overview.mayReadAudit).toBe(true)
    // Newest first, and the administrator's own actions are theirs.
    expect(overview.activity[0]).toMatchObject({ name: 'Secret plans', action: 'Publish' })
    expect(overview.activity.every((a) => a.by === SUPER_USER_KEY)).toBe(true)
  })

  test('a list of drafts or of published pages, a page at a time', async () => {
    const drafts = await h.json<Overview>(`${OVERVIEW}?list=drafts`)
    expect(drafts.pages.items.map((p) => p.name)).toEqual(['Harbour lights'])
    const published = await h.json<Overview>(`${OVERVIEW}?list=published&take=2&skip=1`)
    expect(published.pages.total).toBe(3)
    expect(published.pages.items.map((p) => p.name)).toEqual(['Vault', 'Harbour'])
  })

  test('someone confined to a branch sees only that branch: pages, counts and activity', async () => {
    const created = await h.post(`${V1}/user-group`, {
      name: 'Harbour editors',
      alias: 'harbourEditors',
      sections: ['Umb.Section.Content'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: false,
      documentStartNode: { id: keys.harbour },
      mediaRootAccess: true,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: ['Umb.Document.Read'],
      permissions: [],
    })
    expect(created.status).toBe(201)
    const editor = await signInAsGroup(h, 'harbourEditors')
    const overview = await editor.json<Overview>(OVERVIEW)
    expect(overview.pages.items.map((p) => p.name).sort()).toEqual(['Harbour', 'Harbour lights'])
    expect(overview.counts).toEqual({ drafts: 1, published: 1 })
    const named = overview.activity.map((a) => a.name)
    expect(named).not.toContain('Secret plans')
    expect(named).not.toContain('Vault')
    expect(named).toContain('Harbour')
    expect(overview.activity.every((a) => a.by === SUPER_USER_KEY)).toBe(true)
    expect(overview.newPageUnder).toBe(keys.harbour as string)
    expect(overview.mayReadAudit).toBe(false)
  })

  test('it needs someone signed in with the Content section', async () => {
    const anonymous = await h.server.fetch(new Request(`http://localhost${OVERVIEW}`))
    expect(anonymous.status).toBe(401)
    // Sensitive data holds no section: Translators hold Content beside Translation (story 419).
    const outsider = await signInAsGroup(h, 'sensitiveData')
    expect((await outsider.call(OVERVIEW)).status).toBe(403)
  })
})

describe("the Overview's words", () => {
  test('a greeting by first name', () => {
    expect(firstName('Alex Morgan')).toBe('Alex')
    expect(firstName('')).toBe('')
  })

  test('how long ago, then the date', () => {
    const now = new Date('2026-11-01T12:00:00Z')
    expect(ago('2026-11-01T11:59:30Z', now)).toBe('just now')
    expect(ago('2026-11-01T11:55:00Z', now)).toBe('5m ago')
    expect(ago('2026-11-01T10:00:00Z', now)).toBe('2h ago')
    expect(ago('2026-10-29T12:00:00Z', now)).toBe('3d ago')
    expect(ago('2026-09-01T12:00:00Z', now)).toMatch(/2026/)
  })

  test('a line for each thing someone did', () => {
    expect(activityWords({ action: 'Publish', name: 'Home' })).toBe('Published “Home”')
    expect(activityWords({ action: 'Trash', name: 'Old' })).toBe('Moved “Old” to the recycle bin')
    expect(activityWords({ action: 'PublishWithDescendants', name: 'News' })).toBe(
      'Published “News” and the pages below it',
    )
  })
})

describe("Home's System information (story 343)", () => {
  test('says whether the code is locked in words, not the runtime mode it comes from', () => {
    expect(codeSettingOf('Production')).toBe('Locked')
    expect(codeSettingOf('BackofficeDevelopment')).toBe('Editable')
    expect(codeSettingOf(undefined)).toBe('…')
  })
})
