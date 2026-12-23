/**
 * Story 527: data, media and member types, forms and workflows are code, kept in `components/`.
 * Their folder is the folder their file is in, and changing one needs the Code section beside
 * its own, where the code may change at all.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { SECTION_ALIASES } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { loadSchemaDirectory } from '@crombolo/schema'
import type { CromboloConfig } from '@crombolo/server'
import { withFormsBefore } from './support/forms-before.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

withFormsBefore()

const roots: string[] = []
const open: Harness[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const PAGE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`
const STARS = `import { dataType } from '@crombolo/crombolo/schema'

export const stars = dataType({ name: 'Stars', editor: 'Umbraco.TextBox' })
`
const PHOTO = `import { mediaType } from '@crombolo/crombolo/schema'

export const photo = mediaType({ name: 'Photo', allowAtRoot: true })
`
const ENQUIRY = `import { form } from '@crombolo/crombolo/schema'

export const enquiry = form({
  name: 'Enquiry',
  pages: [{ groups: [{ fields: [{ alias: 'email', type: 'email', caption: 'Email' }] }] }],
})
`
const SIGN_OFF = `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../content-types/contentPage.type.ts'

export const signOff = workflow({
  name: 'Sign-off',
  appliesTo: { contentTypes: [contentPage] },
  stages: [{ alias: 'review', approvers: ['admin'] }],
})
`

const FILES: Record<string, string> = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/contentPage.type.ts': PAGE,
  'components/data-types/Ratings/stars.type.ts': STARS,
  'components/media-types/photo.type.ts': PHOTO,
  'components/forms/contact/enquiry.form.ts': ENQUIRY,
  'components/forms/contact/enquiry.tsx': 'export default () => null\n',
  'components/workflows/signOff.ts': SIGN_OFF,
}

function files(extra: Record<string, string> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'definitions-as-code-'))
  roots.push(root)
  for (const [path, text] of Object.entries({ ...FILES, ...extra })) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

async function site(config: Partial<CromboloConfig> = {}) {
  const root = files()
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      schemaWritable: true,
      ...config,
    },
  })
  open.push(h)
  return { h, root }
}

describe('read from components/', () => {
  test('each kind from its folder, its folder the one its file is in', () => {
    const root = files()
    const loaded = loadSchemaDirectory(join(root, 'schema'), {
      componentsDir: join(root, 'components'),
    })
    expect(loaded.problems).toEqual([])
    expect(loaded.set.dataTypes.find((d) => d.alias === 'stars')?.folder).toBe('Ratings')
    expect(loaded.set.mediaTypes?.map((t) => t.alias)).toContain('photo')
    expect(loaded.set.forms?.map((f) => f.alias)).toEqual(['enquiry'])
    expect(loaded.set.workflows?.map((w) => w.alias)).toEqual(['signOff'])
    expect(loaded.files.get('form:enquiry')).toEndWith('components/forms/contact/enquiry.form.ts')
  })

  test('a folder line is refused, and schema/ no longer holds them', () => {
    const root = files({
      'components/data-types/Ratings/stars.type.ts': STARS.replace(
        "editor: 'Umbraco.TextBox'",
        "editor: 'Umbraco.TextBox', folder: 'Ratings'",
      ),
      'schema/data-types/old.type.ts': STARS.replaceAll('stars', 'old'),
      'schema/forms/old.ts': ENQUIRY.replaceAll('enquiry', 'old'),
    })
    const loaded = loadSchemaDirectory(join(root, 'schema'), {
      componentsDir: join(root, 'components'),
    })
    expect(loaded.problems.map((p) => p.message)).toContain(
      'the folder the file is in is its folder',
    )
    expect(loaded.set.dataTypes.some((d) => d.alias === 'old')).toBe(false)
    expect(loaded.set.forms?.some((f) => f.alias === 'old')).toBe(false)
  })
})

describe('who may change them, and where', () => {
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
  const FORMS = `${BACKOFFICE}/crombolo/api/forms`
  const WORKFLOWS = `${BACKOFFICE}/crombolo/api/approvals/workflows`

  test('without Code they open read-only, saying why, and a change is refused', async () => {
    const { h, root } = await site()
    await h.post(
      `${V1}/user-group`,
      group('modellers', [SECTION_ALIASES.site, SECTION_ALIASES.types, SECTION_ALIASES.approvals]),
    )
    const modeller = await signInAsGroup(h, 'modellers')

    const forms = await modeller.json<{ readOnlyBecause: string | null }>(FORMS)
    expect(forms.readOnlyBecause).toBe('code')
    // Story 674: workflows are Settings', not Types and forms'.
    expect((await modeller.call(WORKFLOWS)).status).toBe(403)
    await h.post(`${V1}/user-group`, group('setters', [SECTION_ALIASES.settings]))
    const setter = await signInAsGroup(h, 'setters')
    const workflows = await setter.json<{ readOnlyBecause: string | null; editable: boolean }>(
      WORKFLOWS,
    )
    expect(workflows).toMatchObject({ readOnlyBecause: 'code', editable: false })
    const refused = await setter.del(`${WORKFLOWS}/signOff`)
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { message: string }).message).toBe(
      "You don't have permissions to edit this page",
    )
    expect(existsSync(join(root, 'components/workflows/signOff.ts'))).toBe(true)

    const photo = await new ContentTypeRepository(h.server.db, { kind: 'media' }).byAlias('photo')
    const model = await modeller.json<Record<string, unknown>>(`${V1}/media-type/${photo?.key}`)
    const saved = await modeller.put(`${V1}/media-type/${photo?.key}`, { ...model, name: 'Pic' })
    expect(saved.status).toBe(403)
    expect(readFileSync(join(root, 'components/media-types/photo.type.ts'), 'utf8')).toBe(PHOTO)
  })

  test('with Code a data type is saved into its file', async () => {
    const { h, root } = await site()
    const list = await h.json<{ items: { id: string; name: string }[] }>(
      `${V1}/item/data-type/search?query=Stars&skip=0&take=10`,
    )
    const id = list.items.find((item) => item.name === 'Stars')?.id
    const model = await h.json<Record<string, unknown>>(`${V1}/data-type/${id}`)
    const saved = await h.put(`${V1}/data-type/${id}`, { ...model, name: 'Star rating' })
    expect(saved.status, await saved.clone().text()).toBe(200)
    const text = readFileSync(join(root, 'components/data-types/Ratings/stars.type.ts'), 'utf8')
    expect(text).toContain("name: 'Star rating'")
    expect(text).not.toContain('folder')
  })

  test('where the code is locked, nothing changes them', async () => {
    const { h, root } = await site({ contentEditing: 'locked' })
    const forms = await h.json<{ readOnlyBecause: string | null }>(FORMS)
    expect(forms.readOnlyBecause).toBe('locked')

    const photo = await new ContentTypeRepository(h.server.db, { kind: 'media' }).byAlias('photo')
    expect((await h.del(`${V1}/media-type/${photo?.key}`)).status).toBe(409)
    expect(existsSync(join(root, 'components/media-types/photo.type.ts'))).toBe(true)
    const model = await h.json<Record<string, unknown>>(`${V1}/media-type/${photo?.key}`)
    expect((await h.put(`${V1}/media-type/${photo?.key}`, { ...model, name: 'Pic' })).status).toBe(
      409,
    )
    expect(readFileSync(join(root, 'components/media-types/photo.type.ts'), 'utf8')).toBe(PHOTO)
  })

  test('the Code tree leaves them to their own places', async () => {
    const { h } = await site()
    const listed = await h.json<{ items: { name: string }[] }>(
      `${V1}/tree/partial-view/root?skip=0&take=100`,
    )
    const names = listed.items.map((item) => item.name)
    for (const hidden of ['content-types', 'data-types', 'media-types', 'workflows'])
      expect(names).not.toContain(hidden)
    const contact = await h.json<{ items: { name: string }[] }>(
      `${V1}/tree/partial-view/children?parentPath=${encodeURIComponent('forms/contact')}&skip=0&take=100`,
    )
    expect(contact.items.map((item) => item.name)).toEqual(['enquiry.tsx'])
  })
})
