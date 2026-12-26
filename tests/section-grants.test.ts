/**
 * Story 385: each place under Content is a grant of its own. Structure opens the
 * types, data types and languages, Code the templates and files, and Settings
 * keeps its tools and opens neither; Pages opens the pages. Every place needs
 * Content too, which the API, group files and bundles refuse without. Workflow
 * set-up, which a group could hold alone between stories 296 and 322, is
 * Structure's and is read and dropped.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sectionRequirements } from '@crombolo/api-management'
import {
  COMPONENTS_SECTION,
  INBOX_SECTION,
  PROFILE_SECTION,
  placesRefusal,
  RETIRED_SECTIONS,
  SECTION_ALIASES,
  SECTION_NAMES,
} from '@crombolo/core'
import { loadSchemaDirectory } from '@crombolo/schema'
import { type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const allows = (held: string, method: string, path: string) =>
  sectionRequirements({
    method,
    path: `/umbraco/management/api/v1/${path}`,
  } as Parameters<typeof sectionRequirements>[0]).every(
    (need) => need !== 'admin' && need.includes(held as never),
  )

describe('what each place opens on the server', () => {
  test.each([
    ['code', 'get', 'data-type/{id}'],
    ['code', 'post', 'media-type/folder'],
    // Story 419: languages are Translation's, beside the dictionary.
    ['translation', 'post', 'language'],
    ['translation', 'put', 'language/{isoCode}'],
    ['code', 'post', 'document-type/folder'],
    ['code', 'get', 'tree/document-type/root'],
    // Story 854: Code alone changes types and forms, and Members the member types.
    ['code', 'post', 'document-type'],
    ['code', 'put', 'data-type/{id}'],
    ['code', 'post', 'media-type'],
    ['library', 'post', 'document-blueprint'],
    ['members', 'get', 'tree/member-type/root'],
    ['code', 'post', 'partial-view'],
    ['code', 'put', 'stylesheet/{path}'],
    ['code', 'post', 'script'],
    ['code', 'post', 'template'],
    ['code', 'get', 'tree/partial-view/root'],
    ['settings', 'post', 'webhook'],
    ['pages', 'get', 'document/{id}'],
    ['pages', 'put', 'document/{id}'],
    ['members', 'put', 'member-type/{id}'],
    ['members', 'post', 'member-type'],
    ['members', 'delete', 'member-type/{id}'],
  ])('%s may %s %s', (held, method, path) => {
    expect(allows(held, method, path)).toBe(true)
  })

  test.each([
    ['settings', 'post', 'document-type'],
    ['settings', 'post', 'partial-view'],
    ['settings', 'post', 'language'],
    ['code', 'post', 'language'],
    // Story 854: a member type needs Members, and Members changes no other type.
    ['code', 'post', 'member-type'],
    ['code', 'put', 'member-type/{id}'],
    ['settings', 'put', 'member-type/{id}'],
    ['members', 'post', 'document-type'],
    ['members', 'put', 'data-type/{id}'],
    ['site', 'post', 'document-type'],
    ['site', 'get', 'document/{id}'],
    ['code', 'post', 'webhook'],
  ])('%s may not %s %s', (held, method, path) => {
    expect(allows(held, method, path)).toBe(false)
  })
})

describe('the grants', () => {
  test('Pages and Code are sections; Types and forms, Approvals and workflow set-up are not (854)', () => {
    for (const place of ['pages', 'code'])
      expect([place, place in SECTION_ALIASES, RETIRED_SECTIONS.has(place)]).toEqual([
        place,
        true,
        false,
      ])
    expect(SECTION_NAMES.map((section) => section.name)).toEqual(
      expect.arrayContaining(['pages', 'code']),
    )
    for (const gone of ['workflowSetup', 'types', 'approvals'])
      expect([gone, gone in SECTION_ALIASES, RETIRED_SECTIONS.has(gone)]).toEqual([
        gone,
        false,
        true,
      ])
  })

  test('a place without Content is refused, naming each', () => {
    expect(placesRefusal(['site', 'media', 'code'])).toBeUndefined()
    expect(placesRefusal(['settings', 'users'])).toBeUndefined()
    expect(placesRefusal(['media', 'Crombolo.Section.Code'])).toBe(
      'Media, Code are places under Content, so the group needs Content too.',
    )
  })

  test('Library and Translation are places under Content (story 419)', () => {
    expect(placesRefusal(['library'])).toBe(
      'Library is a place under Content, so the group needs Content too.',
    )
    expect(placesRefusal(['Umb.Section.Translation'])).toBe(
      'Translation is a place under Content, so the group needs Content too.',
    )
    expect(placesRefusal(['Umb.Section.Users'])).toBe(
      'Users is in Settings, so the group needs Settings too.',
    )
    expect(placesRefusal(['site', 'library', 'translation'])).toBeUndefined()
  })

  test('a group file naming a place without Content is a problem; workflow set-up is dropped', () => {
    const file = (sections: string) => {
      const root = mkdtempSync(join(tmpdir(), 'crombolo-grants-'))
      try {
        writeFiles(root, {
          'schema/schema.ts': SCHEMA_TS,
          'schema/user-groups/modellers.ts': `import { userGroup } from '@crombolo/crombolo/schema'\n\nexport const modellers = userGroup({ name: 'Modellers', sections: ${sections} })\n`,
        })
        const loaded = loadSchemaDirectory(join(root, 'schema'))
        return { problems: loaded.problems, value: loaded.set.userGroups?.[0] }
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    }
    const loaded = file("['site', 'types', 'code', 'workflowSetup', 'packages']")
    expect(loaded.problems).toEqual([])
    expect(loaded.value?.sections).toEqual(['site', 'code'])
    expect(file("['code']").problems.map((p) => p.message)).toEqual([
      'Code is a place under Content, so the group needs Content too.',
    ])
  })
})

describe('on a real server', () => {
  const open: Harness[] = []
  afterAll(async () => {
    for (const h of open) await h.server.close().catch(() => {})
  })

  const admin = async () => {
    const h = await signedInServer()
    open.push(h)
    return h
  }
  const group = (alias: string, sections: string[]) => ({
    name: alias,
    alias,
    sections,
    languages: [],
    hasAccessToAllLanguages: true,
    documentRootAccess: true,
    documentStartNode: null,
    mediaRootAccess: true,
    mediaStartNode: null,
    elementRootAccess: false,
    elementStartNode: null,
    fallbackPermissions: ['Umb.Document.Read'],
    permissions: [],
  })
  const asGroup = async (alias: string, sections: string[]) => {
    const h = await admin()
    const created = await h.post(`${V1}/user-group`, group(alias, sections))
    expect(created.status).toBe(201)
    return signInAsGroup(h, alias)
  }

  test('Code opens the types and its own, and nothing of Settings; the Components menu comes with it (854)', async () => {
    const sections = [SECTION_ALIASES.site, SECTION_ALIASES.code]
    const h = await asGroup('modellers', sections)
    expect((await h.call(`${V1}/tree/document-type/root?take=10`)).status).toBe(200)
    expect((await h.call(`${V1}/tree/partial-view/root?take=10`)).status).toBe(200)
    expect((await h.call(`${V1}/tree/member-type/root?take=10`)).status).toBe(403)
    expect((await h.call(`${V1}/webhook?take=10`)).status).toBe(403)
    const user = await h.json<{ allowedSections: string[] }>(`${V1}/user/current`)
    // The Inbox shows to everyone with Content (story 583).
    expect([...user.allowedSections].sort()).toEqual(
      [...sections, COMPONENTS_SECTION, INBOX_SECTION, PROFILE_SECTION].sort(),
    )
  })

  test('a group sent with Types and forms or Approvals is kept without them, never with Code (854)', async () => {
    const h = await admin()
    const sent = await h.post(
      `${V1}/user-group`,
      group('before', [
        SECTION_ALIASES.site,
        'Crombolo.Section.Types',
        'Crombolo.Section.Approvals',
      ]),
    )
    expect(sent.status).toBe(201)
    expect(decodeURIComponent(sent.headers.get('umb-notifications') ?? '')).toContain(
      'Types and forms is no longer a section, so it was left out',
    )
    const as = await signInAsGroup(h, 'before')
    const user = await as.json<{ allowedSections: string[] }>(`${V1}/user/current`)
    expect([...user.allowedSections].sort()).toEqual(
      [SECTION_ALIASES.site, INBOX_SECTION, PROFILE_SECTION].sort(),
    )
    expect((await as.call(`${V1}/tree/document-type/root?take=10`)).status).toBe(403)
  })

  test('Settings alone opens neither Structure nor Code, and keeps its tools', async () => {
    const h = await asGroup('operators', [SECTION_ALIASES.site, SECTION_ALIASES.settings])
    expect((await h.call(`${V1}/tree/document-type/root?take=10`)).status).toBe(403)
    expect((await h.call(`${V1}/tree/partial-view/root?take=10`)).status).toBe(403)
    expect((await h.call(`${V1}/webhook?take=10`)).status).toBe(200)
  })

  test('a group with a place and without Content is refused, saying why', async () => {
    const h = await admin()
    const refused = await h.post(`${V1}/user-group`, group('loose', [SECTION_ALIASES.media]))
    expect(refused.status).toBe(400)
    expect(await refused.json()).toMatchObject({
      operationStatus: 'PlacesNeedContent',
      detail: 'Media is a place under Content, so the group needs Content too.',
    })
  })
})
