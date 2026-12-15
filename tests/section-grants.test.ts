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
import { placesRefusal, RETIRED_SECTIONS, SECTION_ALIASES, SECTION_NAMES } from '@crombolo/core'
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
    ['structure', 'get', 'data-type/{id}'],
    ['structure', 'post', 'media-type/folder'],
    // Story 419: languages are Translation's, beside the dictionary.
    ['translation', 'post', 'language'],
    ['translation', 'put', 'language/{isoCode}'],
    ['structure', 'post', 'document-type/folder'],
    ['structure', 'get', 'tree/document-type/root'],
    ['components', 'post', 'partial-view'],
    ['components', 'put', 'stylesheet/{path}'],
    ['components', 'post', 'script'],
    ['components', 'post', 'template'],
    ['components', 'get', 'tree/partial-view/root'],
    ['settings', 'post', 'webhook'],
    ['pages', 'get', 'document/{id}'],
    ['pages', 'put', 'document/{id}'],
    // Story 540: a member type is the site's setting, changed with Structure alone.
    ['structure', 'put', 'member-type/{id}'],
  ])('%s may %s %s', (held, method, path) => {
    expect(allows(held, method, path)).toBe(true)
  })

  test.each([
    ['settings', 'post', 'document-type'],
    ['settings', 'post', 'partial-view'],
    ['settings', 'post', 'language'],
    ['structure', 'post', 'language'],
    ['structure', 'post', 'partial-view'],
    ['components', 'post', 'document-type'],
    // Story 501: a page or block type is changed with its template, so it needs Code as well.
    ['structure', 'post', 'document-type'],
    // Story 527: a data or media type is kept with the code, so it needs Code as well.
    ['structure', 'put', 'data-type/{id}'],
    ['structure', 'post', 'media-type'],
    ['content', 'post', 'document-type'],
    ['content', 'get', 'document/{id}'],
    ['structure', 'post', 'webhook'],
  ])('%s may not %s %s', (held, method, path) => {
    expect(allows(held, method, path)).toBe(false)
  })

  test('Structure and Code together change a page or block type (501)', () => {
    const needs = sectionRequirements({
      method: 'post',
      path: '/umbraco/management/api/v1/document-type',
    } as Parameters<typeof sectionRequirements>[0])
    const held = new Set(['structure', 'components'])
    expect(needs.every((need) => need !== 'admin' && need.some((s) => held.has(s)))).toBe(true)
  })
})

describe('the grants', () => {
  test('Pages, Structure and Code are sections; workflow set-up is not', () => {
    for (const place of ['pages', 'structure', 'components'])
      expect([place, place in SECTION_ALIASES, RETIRED_SECTIONS.has(place)]).toEqual([
        place,
        true,
        false,
      ])
    expect(SECTION_NAMES.map((section) => section.name)).toEqual(
      expect.arrayContaining(['pages', 'structure', 'components']),
    )
    expect(RETIRED_SECTIONS.has('workflowSetup')).toBe(true)
  })

  test('a place without Content is refused, naming each', () => {
    expect(placesRefusal(['content', 'media', 'structure'])).toBeUndefined()
    expect(placesRefusal(['settings', 'users'])).toBeUndefined()
    expect(placesRefusal(['media', 'Crombolo.Section.Components'])).toBe(
      'Media, Code are places under Content, so the group needs Content too.',
    )
  })

  test('Library and Translation are places under Content; Approvals is not (story 419)', () => {
    expect(placesRefusal(['library'])).toBe(
      'Library is a place under Content, so the group needs Content too.',
    )
    expect(placesRefusal(['Umb.Section.Translation'])).toBe(
      'Translation is a place under Content, so the group needs Content too.',
    )
    expect(placesRefusal(['Umb.Section.Users'])).toBe(
      'Users is in Settings, so the group needs Settings too.',
    )
    expect(placesRefusal(['workflow'])).toBeUndefined()
    expect(placesRefusal(['content', 'library', 'translation'])).toBeUndefined()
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
    const loaded = file("['content', 'structure', 'components', 'workflowSetup', 'packages']")
    expect(loaded.problems).toEqual([])
    expect(loaded.value?.sections).toEqual(['content', 'structure', 'components'])
    expect(file("['structure']").problems.map((p) => p.message)).toEqual([
      'Structure is a place under Content, so the group needs Content too.',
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

  test('Structure alone opens the types and nothing of Code or Settings, and is told as itself', async () => {
    const sections = [SECTION_ALIASES.content, SECTION_ALIASES.structure]
    const h = await asGroup('modellers', sections)
    expect((await h.call(`${V1}/tree/document-type/root?take=10`)).status).toBe(200)
    expect((await h.call(`${V1}/tree/partial-view/root?take=10`)).status).toBe(403)
    expect((await h.call(`${V1}/webhook?take=10`)).status).toBe(403)
    const user = await h.json<{ allowedSections: string[] }>(`${V1}/user/current`)
    // The Inbox shows to everyone with Content (story 583).
    expect([...user.allowedSections].sort()).toEqual([...sections, SECTION_ALIASES.workflow].sort())
  })

  test('Settings alone opens neither Structure nor Code, and keeps its tools', async () => {
    const h = await asGroup('operators', [SECTION_ALIASES.content, SECTION_ALIASES.settings])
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
