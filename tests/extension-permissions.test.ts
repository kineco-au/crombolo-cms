/**
 * Story 308: each permission an extension asks for says why; the areas are
 * reached through the Management API, held to the grant; and an extension
 * acting as itself holds nothing it was not granted.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import {
  isSchema3Field,
  permissionsProblem,
  readPermissions,
  validateBundlePackage,
} from '@crombolo/backoffice-host'
import { route } from '@crombolo/common'
import { LIVE_NOT_CHANGED, MAIN_MERGE_ONLY_WORDS, MEDIA_NOT_CHANGED } from '@crombolo/content'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { AuditLog, defineBundleTables } from '@crombolo/data'
import {
  ApiRefusedError,
  type BundleApi,
  permissionsFor,
  type ServerBundle,
  VERSION,
} from '@crombolo/server'
import { extensionPrincipal } from '../packages/server/src/bundle-api.ts'
import { siteDeclaring } from './support/bundles.ts'
import { ASKS_MAIN, BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { typesInMain } from './support/in-main.ts'

const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})

describe('the manifest, schema 4', () => {
  test('each permission with its reason, http.outbound with its origins', () => {
    const read = readPermissions({
      'content.read': 'Shows where each rule goes',
      'http.outbound': { reason: 'Checks the target', origins: ['https://api.acme.com'] },
    })
    expect(read).toEqual({
      declared: [
        { permission: 'content.read', reason: 'Shows where each rule goes' },
        {
          permission: 'http.outbound',
          reason: 'Checks the target',
          origins: ['https://api.acme.com'],
        },
      ],
    })
  })

  test('refuses a missing reason, an unknown permission, users.write and a bad origin, naming each', () => {
    const problem = permissionsProblem({
      'content.read': '',
      'pages.read': 'x',
      'users.write': 'To make editors',
      'http.outbound': { reason: 'x', origins: ['ftp://files.acme.com'] },
    })
    expect(problem).toContain('"content.read" gives no reason')
    expect(problem).toContain('"pages.read" is not a permission')
    expect(problem).toContain('"users.write" is never offered')
    expect(problem).toContain('"ftp://files.acme.com", which is not an origin')
  })

  test('schema 3 is still read, and known for what it is', () => {
    expect(permissionsProblem(['documents.read'], 3)).toBeUndefined()
    expect(isSchema3Field({ server: 'x', schemaVersion: 3, permissions: ['documents.read'] })).toBe(
      true,
    )
    expect(isSchema3Field({ server: 'x', schemaVersion: 4, permissions: {} })).toBe(false)
    const json = {
      name: '@acme/x',
      version: '1.0.0',
      peerDependencies: { '@crombolo/crombolo': `>=${VERSION}` },
      crombolo: {
        bundleType: 'extension',
        id: 'acme-x',
        server: 'x',
        schemaVersion: 4,
        permissions: ['content.read'],
      },
    }
    expect(validateBundlePackage(json).join()).toContain('is an object')
  })
})

describe('what each permission reaches', () => {
  test('reads and writes apart, and one area is not another', () => {
    expect(permissionsFor('GET', 'management/api/v1/document/abc')).toEqual(['content.read'])
    expect(permissionsFor('POST', 'management/api/v1/document')).toEqual(['content.write'])
    expect(permissionsFor('GET', 'management/api/v1/document-type/abc')).toEqual([
      'contentTypes.read',
    ])
    expect(permissionsFor('GET', 'crombolo/api/form-entries/entries/abc')).toEqual([
      'formEntries.read',
    ])
    expect(permissionsFor('POST', 'crombolo/api/form-entries/entries/abc/state')).toEqual([
      'formEntries.write',
    ])
    expect(permissionsFor('GET', 'crombolo/api/forms')).toEqual(['forms.read'])
    expect(permissionsFor('PUT', 'crombolo/api/forms')).toEqual(['forms.write'])
  })

  test('users are read only, and the current user is nobody’s', () => {
    expect(permissionsFor('GET', 'management/api/v1/user')).toEqual(['users.read'])
    expect(permissionsFor('POST', 'management/api/v1/user')).toEqual([])
    expect(permissionsFor('GET', 'management/api/v1/user/current')).toEqual([])
  })
})

describe('an extension acting as itself', () => {
  test('holds only what its grant gives, and is never an administrator', () => {
    const principal = extensionPrincipal({ id: 'crm', name: 'CRM' }, ['content.read'])
    expect(principal.isAdmin).toBe(false)
    // Reading pages is Pages', a place under Content (story 385).
    expect(principal.allowedSections).toEqual(['Umb.Section.Content', 'Crombolo.Section.Pages'])
    expect(principal.permissions).toContain('Umb.Document.Read')
    expect(principal.permissions).not.toContain('Umb.Document.Update')
    expect(principal.name).toBe('Extension CRM')
  })

  test('designs forms as Components, and reads entries by their verbs alone (story 542)', () => {
    const designer = extensionPrincipal({ id: 'crm', name: 'CRM' }, ['forms.read', 'forms.write'])
    expect(designer.allowedSections).toEqual(['Crombolo.Section.Code'])
    expect(designer.permissions.filter((verb) => verb.startsWith('Crombolo.Form'))).toEqual([])
    const reviewer = extensionPrincipal({ id: 'crm', name: 'CRM' }, [
      'formEntries.read',
      'formEntries.write',
    ])
    expect(reviewer.allowedSections).toEqual([])
    expect(reviewer.permissions.sort()).toEqual(
      ['Crombolo.FormEntry.Manage', 'Crombolo.FormEntry.Read'].sort(),
    )
  })
})

/** A site whose extension calls the Management API from a back-office route. */
async function extensionSite(permissions: Record<string, unknown>) {
  const dir = siteDeclaring('extension-permissions', {
    '@acme/crm': {
      json: {
        crombolo: { id: 'crm', name: 'CRM', server: 'crm', schemaVersion: 4, permissions },
      },
    },
  })
  const bundle: ServerBundle<'api'> = {
    id: 'crm',
    section: 'settings',
    capabilities: ['api'],
    routes: [
      route<unknown, unknown, { bundle: { api: BundleApi } }>(
        'call',
        {
          async POST(request, { bundle }) {
            const { method, path, body } = (await request.json()) as {
              method: string
              path: string
              body?: unknown
            }
            try {
              const response = await bundle.api.request(method, path, body)
              return new Response(await response.text(), { status: response.status })
            } catch (error) {
              if (error instanceof ApiRefusedError)
                return Response.json({ refused: error.message }, { status: 403 })
              throw error
            }
          },
        },
        { audience: 'backoffice' },
      ),
    ],
  }
  const h = await signedInServer({
    config: {
      siteDir: dir,
      componentsDir: join(dir, 'components'),
      bundles: [bundle as unknown as ServerBundle],
    },
  })
  open.push(h)
  const call = (method: string, path: string, body?: unknown) =>
    h.call(`${BACKOFFICE}/crombolo/api/bundle/crm/call`, {
      method: 'POST',
      body: JSON.stringify({ method, path, body }),
      headers: { 'content-type': 'application/json' },
    })
  return { h, call }
}

describe(`the api capability`, () => {
  test('reads what its grant covers, and refuses the rest before calling', async () => {
    const { call } = await extensionSite({ 'contentTypes.read': 'Lists the types' })
    const types = await call('GET', 'management/api/v1/tree/document-type/root?skip=0&take=10')
    expect(types.status, await types.clone().text()).toBe(200)
    const refused = await call('POST', 'management/api/v1/document-type', { name: 'X' })
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { refused: string }).refused).toContain(
      'it needs contentTypes.write',
    )
    const elsewhere = await call('GET', 'management/api/v1/user')
    expect(((await elsewhere.json()) as { refused: string }).refused).toContain('users.read')
  })

  test('acting as itself, what it writes is audited as the extension', async () => {
    const { h, call } = await extensionSite({ 'dictionary.write': 'Adds its words' })
    const made = await call('POST', 'management/api/v1/dictionary', {
      name: 'Crm.Greeting',
      parent: null,
      translations: [],
    })
    expect(made.status, await made.clone().text()).toBeLessThan(300)
    const entries = (await new AuditLog(h.server.db).query({}, { skip: 0, take: 50 })).items
    expect(entries.some((entry) => entry.userName === 'Extension CRM')).toBe(true)
  })

  test('the Management API refuses what its principal does not hold, even under a grant', async () => {
    // Reads of content need content.read; its principal has no Settings section for types.
    const { call } = await extensionSite({ 'content.read': 'Shows pages' })
    const pages = await call('GET', 'management/api/v1/tree/document/root?skip=0&take=10')
    expect(pages.status, await pages.clone().text()).toBe(200)
    expect(
      (await call('GET', `${V1.replace(/^.*?management/, 'management')}/document-type/x`)).status,
    ).toBe(403)
  })
})

describe('the boot', () => {
  test('refuses event handlers without events.content, and site routes without routes.public', async () => {
    const dir = siteDeclaring('extension-permissions-boot', {
      '@acme/hooks': {
        json: {
          crombolo: {
            id: 'hooks',
            name: 'Hooks',
            server: 'hooks',
            schemaVersion: 4,
            permissions: {},
          },
        },
      },
    })
    const bundle = {
      id: 'hooks',
      section: 'settings',
      capabilities: [],
      events: { 'Crombolo.ContentPublish': () => ({ ok: true }) },
      routes: [route('/hello', { GET: () => new Response('hi') })],
    } as unknown as ServerBundle
    await expect(
      signedInServer({
        config: { siteDir: dir, componentsDir: join(dir, 'components'), bundles: [bundle] },
      }),
    ).rejects.toThrow(/needs "events\.content"[\s\S]*needs "routes\.public"/)
  })

  // Story 321: a host reads it before installing, to make the extension's role and schema.
  test('refuses tables without data.tables, and data.tables without tables', async () => {
    const dir = siteDeclaring('extension-permissions-tables', {
      '@acme/keeper': {
        json: {
          crombolo: {
            id: 'keeper',
            name: 'Keeper',
            server: 'keeper',
            schemaVersion: 4,
            permissions: {},
          },
        },
      },
      '@acme/claimer': {
        json: {
          crombolo: {
            id: 'claimer',
            name: 'Claimer',
            server: 'claimer',
            schemaVersion: 4,
            permissions: { 'data.tables': 'Keeps notes' },
          },
        },
      },
    })
    const keeper = {
      id: 'keeper',
      section: 'settings',
      capabilities: [],
      tables: defineBundleTables('keeper', [
        {
          name: 'notes',
          release: '0.0.1',
          up: (s) => s.createTable('note', { id: s.integer().primaryKey() }),
        },
      ]),
    } as unknown as ServerBundle
    const claimer = {
      id: 'claimer',
      section: 'settings',
      capabilities: [],
    } as unknown as ServerBundle
    await expect(
      signedInServer({
        config: {
          siteDir: dir,
          componentsDir: join(dir, 'components'),
          bundles: [keeper, claimer],
        },
      }),
    ).rejects.toThrow(
      /"keeper" declares tables, and so needs "data\.tables"[\s\S]*"claimer" declares "data\.tables" but no tables/,
    )
  })
})

describe(`an extension acting as itself in Main (story 1119)`, () => {
  const DOCUMENT = 'management/api/v1/document'
  const MEDIA = 'management/api/v1/media'
  const medium = (id: string, name: string, parent: string | null) => ({
    id,
    mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
    parent: parent && { id: parent },
    values: [],
    variants: [{ culture: null, segment: null, name }],
  })
  const site = async () => {
    const { h, call } = await extensionSite({
      'content.read': 'Reads pages',
      'content.write': 'Brings pages in',
    })
    const [type] = await typesInMain(h, [
      {
        kind: 'document-type',
        body: {
          alias: 'brought',
          name: 'Brought',
          description: null,
          icon: 'icon-document',
          allowedAsRoot: true,
          variesByCulture: false,
          variesBySegment: false,
          isElement: false,
          properties: [],
          containers: [],
          allowedDocumentTypes: [],
          compositions: [],
          allowedTemplates: [],
          defaultTemplate: null,
          collection: null,
          cleanup: {
            preventCleanup: false,
            keepAllVersionsNewerThanDays: null,
            keepLatestVersionPerDayForDays: null,
          },
        },
      },
    ])
    const page = (id: string, name: string) => ({
      id,
      documentType: { id: type },
      template: null,
      parent: null,
      variants: [{ culture: null, segment: null, name }],
      values: [],
    })
    const made = async (name: string) => {
      const id = crypto.randomUUID()
      const done = await call('POST', DOCUMENT, page(id, name))
      expect(done.status, await done.clone().text()).toBeLessThan(300)
      return id
    }
    const does = async (method: string, path: string, body?: unknown) => {
      const done = await call(method, `${DOCUMENT}/${path}`, body)
      return { status: done.status, said: await done.text() }
    }
    const state = async (id: string) =>
      (await h.json<{ variants: Array<{ name: string; state: string }> }>(`${V1}/document/${id}`))
        .variants[0]
    return { h, page, made, does, state }
  }
  const PUBLISH = { publishSchedules: [{ culture: null }] }

  test('makes, publishes, takes down and deletes a page, naming no workspace', async () => {
    const { h, made, does, state } = await site()
    const id = await made('Brought in')
    expect(await does('PUT', `${id}/publish`, PUBLISH)).toMatchObject({ status: 200 })
    expect(await state(id)).toMatchObject({ name: 'Brought in', state: 'Published' })
    expect(await does('PUT', `${id}/unpublish`, { cultures: null })).toMatchObject({ status: 200 })
    expect((await state(id))?.state).toBe('Draft')
    expect(await does('PUT', `${id}/move-to-recycle-bin`, {})).toMatchObject({ status: 200 })
    expect((await h.call(`${V1}/recycle-bin/document/${id}/original-parent`)).status).toBe(200)
  })

  test('a live page is neither changed nor moved, in the words the site’s code is told', async () => {
    const { page, made, does, state } = await site()
    const [live, other] = [await made('Live'), await made('Other')]
    await does('PUT', `${live}/publish`, PUBLISH)
    for (const [path, body] of [
      [live, page(live, 'Changed')],
      [`${live}/move`, { target: { id: other } }],
    ] as const) {
      const refused = await does('PUT', path, body)
      expect(refused.status, refused.said).toBe(400)
      expect(refused.said).toContain(LIVE_NOT_CHANGED)
    }
    expect(await state(live)).toMatchObject({ name: 'Live', state: 'Published' })
  })

  test('a page that is there is not saved: no call of its own carries the revision it was read at', async () => {
    const { page, made, does, state } = await site()
    const id = await made('As it was')
    const refused = await does('PUT', id, page(id, 'Changed'))
    expect(refused.status, refused.said).toBe(428)
    expect(refused.said).toContain('Read the page first and send back the revision it came with')
    expect(await state(id)).toMatchObject({ name: 'As it was', state: 'Draft' })
  })

  test('its grant still holds: without content.write nothing is made', async () => {
    const { call } = await extensionSite({ 'content.read': 'Reads pages' })
    const refused = await call('POST', DOCUMENT, {})
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { refused: string }).refused).toContain('content.write')
  })

  test('adds a media folder and an item in it, and deletes one, naming no workspace', async () => {
    const { h, call } = await extensionSite({
      'media.read': 'Finds its pictures',
      'media.write': 'Brings pictures in',
    })
    const add = async (name: string, parent: string | null) => {
      const id = crypto.randomUUID()
      const done = await call('POST', MEDIA, medium(id, name, parent))
      expect(done.status, await done.clone().text()).toBeLessThan(300)
      return id
    }
    const folder = await add('Brought', null)
    const inside = await add('Of today', folder)
    const standing = async (id: string) =>
      (await h.json<{ isTrashed: boolean }>(`${V1}/media/${id}`)).isTrashed
    expect([await standing(folder), await standing(inside)]).toEqual([false, false])

    const other = await add('Other', null)
    for (const [path, body] of [
      [inside, medium(inside, 'Renamed', folder)],
      [`${inside}/move`, { target: { id: other } }],
    ] as const) {
      const refused = await call('PUT', `${MEDIA}/${path}`, body)
      expect(refused.status, await refused.clone().text()).toBe(400)
      expect(await refused.text()).toContain(MEDIA_NOT_CHANGED)
    }
    const binned = await call('PUT', `${MEDIA}/${inside}/move-to-recycle-bin`, {})
    expect(binned.status, await binned.clone().text()).toBe(200)
    expect(await standing(inside)).toBe(true)
  })

  test('acting for a person, it is refused as they are', async () => {
    const { h, page } = await site()
    const refused = await h.call(`${V1}/document`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [ASKS_MAIN]: '' },
      body: JSON.stringify(page(crypto.randomUUID(), 'Theirs')),
    })
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain(MAIN_MERGE_ONLY_WORDS)
  })
})
