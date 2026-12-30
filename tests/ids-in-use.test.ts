/**
 * Story 1007: what is made with an id another item holds is refused with why, whatever is made
 * and whatever holds it, and the item that holds it is as it was.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { loadSpec } from '@crombolo/contracts'
import { IdInUse, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  ContentTypeRepository,
  DataTypeRepository,
  NodeRepository,
  UserGroupRepository,
} from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(180_000)
const API = `${BACKOFFICE}/crombolo/api`
const S = "from '@crombolo/crombolo/schema'"

const roots: string[] = []
const open: Harness[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** What is made with an id it is given: where, and the body but for the id, named `name`. */
type Makes = Record<string, { path: string; body: (name: string) => Record<string, unknown> }>

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'ids-in-use-'))
  roots.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'schema/member-types/customer.type.ts': `import { memberType } ${S}\nexport const customer = memberType({ name: 'Customer' })\n`,
    'components/content-types/plain.type.ts': `import { pageType } ${S}\nexport const plain = pageType({ name: 'Plain', allowAtRoot: true })\n`,
    'components/content-types/note.type.ts': `import { blockType } ${S}\nexport const note = blockType({ name: 'Note', allowInLibrary: true })\n`,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      schemaWritable: true,
      workspaces: true,
    },
  })
  open.push(h)
  const { db } = h.server
  const typeId = async (alias: string, kind: 'document' | 'member' = 'document') => ({
    id: (await new ContentTypeRepository(db, { kind }).byAlias(alias))?.key as string,
  })
  const plain = await typeId('plain')
  const note = await typeId('note')
  const customer = await typeId('customer', 'member')
  const group = { id: (await new UserGroupRepository(db).byAlias('admin'))?.key as string }

  const item = (name: string) => ({
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name }],
  })
  const page = (name: string) => ({ ...item(name), documentType: plain, template: null })
  const block = (name: string) => ({ ...item(name), documentType: note })
  const folder = (name: string) => ({ parent: null, name })
  const type = (name: string) => ({
    alias: name,
    name,
    icon: 'icon-document',
    description: null,
    allowedAsRoot: true,
    variesByCulture: false,
    variesBySegment: false,
    isElement: false,
    allowedInLibrary: false,
    collection: null,
    cleanup: {
      preventCleanup: false,
      keepAllVersionsNewerThanDays: null,
      keepLatestVersionPerDayForDays: null,
    },
    properties: [],
    containers: [],
    compositions: [],
    allowedDocumentTypes: [],
    allowedMediaTypes: [],
    allowedTemplates: [],
    defaultTemplate: null,
    parent: null,
  })
  const person = (name: string) => ({
    kind: 'Default',
    email: `${name}@example.test`,
    userName: `${name}@example.test`,
    name,
    userGroupIds: [group],
  })
  const makes: Makes = {
    PostDocument: { path: 'document', body: page },
    PostDocumentCreateAndPublish: {
      path: 'document/create-and-publish',
      body: (name) => ({ ...page(name), culturesToPublish: [] }),
    },
    PostMedia: {
      path: 'media',
      body: (name) => ({ ...item(name), mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder } }),
    },
    PostElement: { path: 'element', body: block },
    PostElementCreateAndPublish: {
      path: 'element/create-and-publish',
      body: (name) => ({ ...block(name), culturesToPublish: [] }),
    },
    PostElementFolder: { path: 'element/folder', body: folder },
    PostDocumentBlueprint: {
      path: 'document-blueprint',
      body: (name) => ({ ...item(name), documentType: plain }),
    },
    PostDocumentBlueprintFolder: { path: 'document-blueprint/folder', body: folder },
    PostDocumentType: { path: 'document-type', body: type },
    PostDocumentTypeFolder: { path: 'document-type/folder', body: folder },
    PostMediaType: { path: 'media-type', body: type },
    PostMediaTypeFolder: { path: 'media-type/folder', body: folder },
    PostMemberType: { path: 'member-type', body: type },
    PostMemberTypeFolder: { path: 'member-type/folder', body: folder },
    PostDataType: {
      path: 'data-type',
      body: (name) => ({
        parent: null,
        name,
        editorAlias: 'Umbraco.TextBox',
        editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
        values: [],
      }),
    },
    PostDataTypeFolder: { path: 'data-type/folder', body: folder },
    PostMember: {
      path: 'member',
      body: (name) => ({
        ...item(name),
        memberType: customer,
        email: `${name}@example.test`,
        username: name,
        password: 'correct-horse-battery',
        isApproved: true,
        groups: [],
      }),
    },
    PostMemberGroup: { path: 'member-group', body: (name) => ({ name }) },
    PostDictionary: { path: 'dictionary', body: (name) => ({ ...folder(name), translations: [] }) },
    PostUser: { path: 'user', body: person },
    PostUserGroup: {
      path: 'user-group',
      body: (name) => ({
        name,
        alias: name,
        sections: ['Umb.Section.Content'],
        languages: [],
        hasAccessToAllLanguages: true,
        documentRootAccess: true,
        mediaRootAccess: true,
        elementRootAccess: true,
        fallbackPermissions: [],
        permissions: [],
      }),
    },
    PostWebhook: {
      path: 'webhook',
      body: () => ({
        enabled: true,
        contentTypeKeys: [],
        headers: {},
        url: 'https://hooks.example.test/',
        events: ['Crombolo.ContentPublish'],
      }),
    },
    PostPackageCreated: {
      path: 'package/created',
      body: (name) => ({
        name,
        contentNodeId: null,
        contentLoadChildNodes: false,
        mediaIds: [],
        mediaLoadChildNodes: false,
        documentTypes: [],
        mediaTypes: [],
        dataTypes: [],
        components: [],
        partialViews: [],
        stylesheets: [],
        scripts: [],
        languages: [],
        dictionaryItems: [],
      }),
    },
  }
  let names = 0
  const fresh = () => `made${++names}`
  const make = async (
    operationId: string,
    id: string,
    { as = h, workspace, more = {} }: { as?: Harness; workspace?: string; more?: object } = {},
  ) => {
    const { path, body } = makes[operationId] as Makes[string]
    const answer = await as
      .call(`${V1}/${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        },
        body: JSON.stringify({ ...body(fresh()), id, ...more }),
      })
      .catch((error) => new Response(String(error), { status: 500 }))
    return { status: answer.status, said: await answer.text() }
  }
  /** Made with an id of its own, which it answers. */
  const made = async (operationId: string, how: Parameters<typeof make>[2] = {}) => {
    const id = randomUUID()
    expect([operationId, await make(operationId, id, how)]).toEqual([
      operationId,
      { status: 201, said: expect.any(String) },
    ])
    return id
  }
  /** What was answered where it isn't a refusal saying why, or undefined. */
  const accepted = async (
    operationId: string,
    id: string,
    how: Parameters<typeof make>[2] = {},
  ) => {
    const { status, said } = await make(operationId, id, how)
    const refusal = [400, 409].includes(status) && /\bid\b.*(in use|exists)/i.test(said)
    return refusal ? undefined : `${status} ${said.slice(0, 120)}`
  }
  const refused = async (...asked: Parameters<typeof make>) => {
    const answer = await make(...asked)
    expect([asked[0], answer]).toEqual([
      asked[0],
      { status: 400, said: expect.stringMatching(/\bid\b.*in use/i) },
    ])
    return answer
  }
  const nodes = async () =>
    (
      await db.q
        .selectFrom('node')
        .select(['id', 'unique_id', 'text', 'node_object_type', 'parent_id', 'trashed'])
        .orderBy('id')
        .execute()
    ).map((row) => JSON.stringify(row))
  const workspace = async (name: string) =>
    ((await (await h.post(`${API}/workspaces`, { name })).json()) as { key: string }).key
  const publish = async (key: string) => {
    const answer = await h.post(`${API}/workspaces/${key}/publish`, {})
    return { status: answer.status, said: await answer.text() }
  }
  return { h, db, makes, make, made, accepted, refused, nodes, workspace, publish }
}

/** Kinds whose ids are their own; every other shares one set. */
const APART = ['PostDictionary', 'PostUser', 'PostUserGroup', 'PostWebhook', 'PostPackageCreated']
/** Takes an id and makes nothing of it, or makes its own: a template's comes from its type. */
const NOT_MADE_BY_ID = [
  'PostDocumentBlueprintFromDocument',
  'PostInstallValidateDatabase',
  'PostTemplate',
  'PostUserInvite',
]

describe(`an id in use (${dialectUnderTest})`, () => {
  test('every route of the contract that makes something by an id is tried', async () => {
    const { makes } = await site()
    const spec = loadSpec()
    const properties = (schema: Record<string, unknown> | undefined): string[] => {
      if (!schema) return []
      const ref = (schema.$ref as string | undefined)?.split('/').at(-1)
      if (ref) return properties(spec.components.schemas[ref] as Record<string, unknown>)
      return [
        ...Object.keys((schema.properties as object | undefined) ?? {}),
        ...((schema.allOf as Record<string, unknown>[]) ?? []).flatMap(properties),
        ...((schema.oneOf as Record<string, unknown>[]) ?? []).flatMap(properties),
      ]
    }
    const taking = Object.values(spec.paths).flatMap((path) => {
      const post = (path as Record<string, unknown>).post as
        | { operationId: string; requestBody?: { content?: Record<string, { schema?: object }> } }
        | undefined
      const schema = post?.requestBody?.content?.['application/json']?.schema
      return post && properties(schema as Record<string, unknown>).includes('id')
        ? [post.operationId]
        : []
    })
    const asks = taking.filter((id) => !/Validate$|AvailableCompositions$/.test(id))
    expect(asks.sort()).toEqual([...Object.keys(makes), ...NOT_MADE_BY_ID].sort())
  })

  test('is refused with why for everything made with one, whatever holds it', async () => {
    const { makes, made, accepted, nodes } = await site()
    const wrong: string[] = []
    const held: Record<string, string> = {}
    for (const operationId of Object.keys(makes)) held[operationId] = await made(operationId)
    const before = await nodes()
    for (const operationId of Object.keys(makes))
      for (const [holder, id] of Object.entries(held)) {
        if (APART.includes(operationId) ? holder !== operationId : APART.includes(holder)) continue
        const answer = await accepted(operationId, id)
        if (answer) wrong.push(`${operationId} with the id of ${holder}: ${answer}`)
      }
    expect(wrong).toEqual([])
    expect(await nodes()).toEqual(before)
  })

  test('is refused for a blueprint made from a page, and a language is by its code', async () => {
    const { h, made, nodes } = await site()
    const page = await made('PostDocument')
    const before = await nodes()
    const blueprint = await h.post(`${V1}/document-blueprint/from-document`, {
      document: { id: page },
      id: page,
      name: 'From it',
      parent: null,
    })
    expect([blueprint.status, await blueprint.text()]).toEqual([
      400,
      expect.stringMatching(/\bid\b.*in use/i),
    ])
    const language = await h.post(`${V1}/language`, {
      isoCode: 'en-US',
      name: 'English',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    })
    expect([language.status, await language.text()]).toEqual([
      400,
      expect.stringContaining('DuplicateIsoCode'),
    ])
    expect(await nodes()).toEqual(before)
  })

  test('a built-in type or data type is never written over', async () => {
    const { db, refused, nodes } = await site()
    const before = await nodes()
    const textstring = (await new DataTypeRepository(db).byAlias('textstring'))?.key as string
    await refused('PostDataType', textstring)
    await refused('PostMediaType', SYSTEM_MEDIA_TYPE_KEYS.Image)
    await refused('PostDocumentType', SYSTEM_MEDIA_TYPE_KEYS.Image)
    expect(await nodes()).toEqual(before)
  })

  test('someone limited to part of the site is not told what holds it', async () => {
    const { h, made, refused, make } = await site()
    const mine = await made('PostDocument')
    const theirs = await made('PostDocument')
    const starts = { root: false, key: mine }
    const groups = new UserGroupRepository(h.server.db)
    const { id: _, ...admins } = (await groups.byAlias('admin')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    const saved = await groups.save({
      ...admins,
      key: randomUUID(),
      alias: 'limited',
      name: 'Limited',
      startNodes: { ...admins.startNodes, document: starts },
    } as never)
    expect(saved).toBe('saved')
    const limited = await signInAsGroup(h, 'limited')
    const answer = await refused('PostElement', theirs, { as: limited })
    expect(answer.said).not.toMatch(/page|document|made\d/i)
    expect(answer).toEqual(await make('PostElement', mine, { as: limited }))
  })

  test('is held by what is in the recycle bin, and free once that is deleted for good', async () => {
    const { h, made, refused, make } = await site()
    for (const [operationId, path] of [
      ['PostDocument', 'document'],
      ['PostMedia', 'media'],
      ['PostElement', 'element'],
    ] as const) {
      const id = await made(operationId)
      expect((await h.put(`${V1}/${path}/${id}/move-to-recycle-bin`, {})).status).toBe(200)
      await refused('PostDocument', id)
      await refused(operationId, id)
      expect((await h.del(`${V1}/recycle-bin/${path}/${id}`)).status).toBe(200)
      expect((await make('PostDocument', id)).status).toBe(201)
    }
  })

  test('of a deleted type or data type brings that one back, and makes nothing else', async () => {
    const { h, db, made, refused, make } = await site()
    for (const [operationId, path] of [
      ['PostDocumentType', 'document-type'],
      ['PostDataType', 'data-type'],
    ] as const) {
      const id = await made(operationId)
      expect((await h.del(`${V1}/${path}/${id}`)).status).toBe(200)
      if (await new NodeRepository(db).byKey(id)) await refused('PostMedia', id)
      expect([operationId, (await make(operationId, id)).status]).toEqual([operationId, 201])
      expect((await h.call(`${V1}/${path}/${id}`)).status).toBe(200)
    }
  })
})

describe(`an id in use, in a workspace (${dialectUnderTest})`, () => {
  const IN_ONE = [
    'PostDocument',
    'PostMedia',
    'PostElement',
    'PostDocumentBlueprint',
    'PostDocumentType',
    'PostMediaType',
    'PostDataType',
    'PostDictionary',
  ]

  test('is refused there when Main holds it, or the workspace itself', async () => {
    const { makes, made, accepted, nodes, workspace } = await site()
    const wrong: string[] = []
    const work = await workspace('Work')
    const held: Record<string, string> = {}
    for (const operationId of [...IN_ONE, 'PostMember', 'PostDocumentTypeFolder'])
      held[operationId] = await made(operationId)
    const own: Record<string, string> = {}
    for (const operationId of IN_ONE)
      own[operationId] = await made(operationId, { workspace: work })
    const before = await nodes()
    for (const operationId of IN_ONE.filter((id) => makes[id]))
      for (const [where, ids] of [
        ['Main', held],
        ['the workspace', own],
      ] as const)
        for (const [holder, id] of Object.entries(ids)) {
          if (APART.includes(operationId) !== APART.includes(holder)) continue
          const answer = await accepted(operationId, id, { workspace: work })
          if (answer) wrong.push(`${operationId} with the id of ${holder} of ${where}: ${answer}`)
        }
    expect(wrong).toEqual([])
    expect(await nodes()).toEqual(before)
  })

  test('is free in Main and in another workspace, and is one item once each is published', async () => {
    const { h, made, make, workspace, publish } = await site()
    const [one, two] = [await workspace('One'), await workspace('Two')]
    const id = await made('PostDocument', { workspace: one })
    expect((await make('PostDocument', id, { workspace: two })).status).toBe(201)
    expect((await publish(one)).status).toBe(200)
    expect((await h.call(`${V1}/document/${id}`)).status).toBe(200)
    expect([200, 409]).toContain((await publish(two)).status)
    expect((await h.call(`${V1}/document/${id}`)).status).toBe(200)
  })

  test('taken in Main by something else since, stops the publish and says so', async () => {
    const { h, made, make, nodes, workspace, publish } = await site()
    for (const [mine, theirs] of [
      ['PostDocument', 'PostMedia'],
      ['PostDocumentType', 'PostDocument'],
      ['PostDataType', 'PostDocument'],
      ['PostMedia', 'PostDocumentTypeFolder'],
    ] as const) {
      const work = await workspace(`${mine} beside ${theirs}`)
      const id = await made(mine, { workspace: work })
      const taken = await make(theirs, id)
      expect([mine, theirs, taken]).toEqual([
        mine,
        theirs,
        { status: 201, said: expect.any(String) },
      ])
      const before = await nodes()
      const answer = await publish(work)
      expect([mine, theirs, answer]).toEqual([
        mine,
        theirs,
        { status: 409, said: expect.stringMatching(/\bid\b.*in use/i) },
      ])
      expect(await nodes()).toEqual(before)
    }
    expect((await h.call(`${V1}/document-type`)).status).toBeLessThan(500)
  })
})

test('the refusal says what to do and names nothing', () => {
  expect(new IdInUse().message).toBe('That id is already in use. Use another, or leave it out.')
})
