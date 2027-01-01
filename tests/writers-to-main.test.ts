/**
 * Story 789: every writer to Main passes the checkpoint a scheduled workspace is held at. What
 * writes to Main is listed, each named with what holds it, and one new to the list fails here;
 * those that write what the scheduled workspace changes are then made, refused and told to go on.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SYSTEM_CONTENT_TYPE_KEYS, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  ContentTypeRepository,
  SYSTEM_MEMBER_TYPE,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { sharedDictionaryLines } from '../packages/server/src/adapters/workspace-dictionary.ts'
import { databaseFileText } from '../packages/server/src/database-files.ts'
import { MANAGEMENT_WRITES } from '../packages/server/src/locked-writes.ts'
import { listRoutes } from '../packages/server/src/route-table.ts'
import { ROOT } from '../scripts/packages.ts'
import { dialectUnderTest } from './support/db.ts'
import { ASKS_MAIN, askedAgain, V1 } from './support/harness.ts'
import { inMain } from './support/in-main.ts'
import { writeFiles } from './support/schema-files.ts'
import { API, closeSites, site, WORKSPACES } from './support/waiting-workspaces.ts'

afterEach(closeSites)

/** What holds an operation: the lock its tree is written under, or the files it is kept in. */
type Hold = 'tree' | 'files'
const NOT_HELD: Record<string, RegExp> = {
  'no workspace holds it': /Package|UserGroup|Domains$|Notifications$|PreventCleanup$/,
  'a blueprint is not a page': /DocumentBlueprint/,
}
/** Held, and never in the way of what a workspace changes: why, for each. */
const NEVER_IN_THE_WAY: Record<string, RegExp> = {
  'makes something new': /^Post/,
  'a draft of Main is in nobody’s way until it is published':
    /^(Put|Patch)(Document|Element)ById(Patch)?$/,
  'the order of a page among others is not a change a workspace is held by': /Sort/,
  'back from the bin, where a scheduled one could not be published':
    /RecycleBin(Document|Media|Element)/,
  'a folder of nothing a workspace changes, or deleted empty': /Folder(ById(Move)?|ByPath)$/,
  'another of its fields, or written as the change of its type is':
    /^(PutDictionaryByIdMove|Put(Document|Media|Member)TypeByIdImport|Put(Media|Member)TypeByIdMove)$/,
}
/** Story 1119: what Main still takes where a workspace could change it too, and why. The rest is refused there. */
const MAIN_TAKES: Record<string, string> = {
  PutDictionaryById: 'the words are kept in Main until story 918',
  DeleteDictionaryById: 'the words are kept in Main until story 918',
  PutLanguageByIsoCode: 'the languages are the site’s',
  DeleteLanguageByIsoCode: 'the languages are the site’s',
  PutMemberTypeById: 'no workspace holds a member type',
  DeleteMemberTypeById: 'no workspace holds a member type',
  PutDocumentTypeByIdMove: 'it only arranges the types',
  PutDataTypeByIdMove: 'it only arranges the types',
  PutElementFolderByIdMoveToRecycleBin: 'it makes a change of its own (story 1273)',
}

/**
 * The back office's own routes that write content, by what holds each: `tree` is a page, item or
 * file under its tree's lock, `files` a definition, setting or file of the site's code.
 */
const BACK_OFFICE: Record<string, Hold | 'both' | string> = {
  'actions/folders': 'files',
  'routes/:does': 'files',
  'middleware/:does': 'files',
  'types/*rest': 'files',
  'schema-import': 'the site’s files on disk, read as a deploy is: the timer looks within minutes',
  'extensions/*rest': 'both',
  'bundles/*rest': 'both',
  'live/received/:id/library': 'makes something new',
  'schema-transfer/export': 'writes nothing',
  'schema-transfer/import': 'writes nothing: it is looked at first',
  'schema-transfer/import/apply': 'files',
  'synonyms/*rest': 'files',
  'site-forms/*rest': 'files',
  'forms/*rest': 'files',
  'url-options': 'files',
  'languages/*rest': 'both',
}
/** Those let through on a locked site, which write Main's content where it is not locked. */
const BACK_OFFICE_ALLOWED: Record<string, Hold | 'both'> = {
  'seo/*rest': 'files',
  'media-access/*rest': 'files',
  'dictionary/*rest': 'files',
  'extensions/install': 'both',
  'extensions/uninstall': 'both',
  'extensions/settings': 'files',
  'workspaces/*rest': 'both',
  'releases/*rest': 'both',
  'publishing/:action': 'both',
  'changes/*rest': 'both',
  'history/*rest': 'tree',
  'media-history/*rest': 'tree',
  'approvals/*rest': 'both',
  'translation/*rest': 'tree',
}
const REMOTE: Record<string, Hold | 'both' | string> = {
  'jobs/:id/approve': 'both',
  'synonyms/*rest': 'files',
  'content/:key/access': 'tree',
  'translation/page/mark': 'a page’s own mark, no content',
  'translation/jobs': 'tree',
  'translation/file': 'tree',
  'translation/jobs/:id/file': 'tree',
  'translation/jobs/:id/collect': 'tree',
  'translation/jobs/:id/cancel': 'a job’s own state',
  'content/versions/:id/:action': 'tree',
  'recycle-bin/:key/restore': 'tree',
  'media-import': 'writes nothing',
  'media-import/folder': 'tree',
  'media-import/owner': 'writes nothing',
  'media-import/file': 'tree',
  'media-files': 'writes nothing',
  'media-files/:ref': 'writes nothing',
  'media-items': 'tree',
  'media-items/folders': 'tree',
  'media-items/:ref': 'tree',
  'media-items/:ref/file': 'tree',
  'media-items/:ref/access': 'files',
  'media-items/:ref/history': 'writes nothing',
  'media-items/:ref/compare': 'writes nothing',
  'media-items/:ref/versions/:id': 'an earlier version, not what Main shows',
  'media-items/:ref/versions/:id/plan': 'writes nothing',
  'media-items/:ref/versions/:id/rollback': 'tree',
  'media-storage': 'writes nothing',
  'languages/*rest': 'both',
  'changes/:id/revert': 'both',
  'schema/edits': 'files',
  'definitions/edits': 'files',
  bundles: 'both',
  'runs/:id/revert': 'both',
  pushes: 'both',
  'media/*key': 'a stored file no item points at until one is saved',
  // Story 831: the commands that change content.
  'content-changes/new': 'tree',
  'content-changes/update': 'tree',
  'content-changes/plan-update': 'writes nothing',
  'content-changes/copy': 'tree',
  'content-changes/move': 'tree',
  'content-changes/delete': 'tree',
  'content-changes/sort': 'tree',
  'content-changes/publish': 'tree',
  'content-changes/unpublish': 'tree',
  'content-changes/bring-back': 'tree',
  'content-changes/unschedule': 'writes nothing: a page has no time of its own (story 1122)',
  'content-check/repair':
    'an item’s place and deleted mark made to agree with its parent’s, no content',
  'content-blocks/add': 'tree',
  'content-blocks/move': 'tree',
  'content-blocks/remove': 'tree',
  'content-blocks/update': 'tree',
  'menus/:alias/add': 'tree',
  'menus/:alias/move': 'tree',
  'menus/:alias/remove': 'tree',
  'content-blueprints': 'a blueprint is not a page',
  'content-blueprints/:key': 'a blueprint is not a page',
  'media-changes/move': 'tree',
  'media-changes/delete': 'tree',
  'dictionary-items/set': 'files',
  'dictionary-items/rename': 'files',
  'dictionary-items/move': 'files',
  'dictionary-items/remove': 'files',
  'dictionary-items/import': 'files',
  'recycle-bin/plan-empty': 'writes nothing',
  'recycle-bin/empty': 'tree',
}
/** Those let through on a locked site, which write Main's content where it is not locked. */
const REMOTE_ALLOWED: Record<string, Hold> = { 'seo-settings/*rest': 'files' }
const holdOf = (id: string): Hold | string | undefined => {
  for (const [why, ids] of Object.entries(NOT_HELD)) if (ids.test(id)) return why
  if (
    /(DocumentType|MediaType|MemberType|DataType|Template|PartialView|Script|Stylesheet|Dictionary|Language|RedirectManagement)/.test(
      id,
    )
  )
    return 'files'
  if (/(Document|Media|Element)/.test(id)) return 'tree'
  return undefined
}

const CSS = 'body { color: black; }\n'
const JS = 'export const speed = 1\n'
const VIEW = 'export default () => <p>One</p>\n'

async function held() {
  const s = await site()
  const { admin } = s
  const send = (method: string, path: string, body?: unknown, headers: object = {}) =>
    admin.call(path.startsWith('/') ? path : `${V1}/${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const made = async (path: string, body: unknown) => {
    const answer = await s.ok(await send('POST', path, body), 201)
    return answer.headers.get('umb-generated-resource') as string
  }
  const variant = (name: string) => [{ culture: null, segment: null, name }]
  const types = new ContentTypeRepository(s.db)

  const page = await s.page('note', 'Home')
  const other = await s.page('note', 'Other')
  const third = await s.page('note', 'Third')
  const media = (name: string) =>
    made('media', {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
      parent: null,
      values: [],
      variants: variant(name),
    })
  const [folder, folder2] = [await media('Logos'), await media('Photos')]
  await made('language', {
    name: 'Danish',
    isoCode: 'da-DK',
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  })
  const box = await made('element/folder', { name: 'Menus', parent: null })
  const box2 = await made('element/folder', { name: 'Old', parent: null })
  const element = await made('element', {
    documentType: { id: SYSTEM_CONTENT_TYPE_KEYS.Menu },
    parent: { id: box },
    values: [],
    variants: variant('Footer'),
  })
  await s.ok(await send('PUT', `element/${element}/publish`, { cultures: [] }))
  await made('stylesheet', { name: 'site.css', parent: null, content: CSS })
  await made('script', { name: 'site.js', parent: null, content: JS })
  await made('partial-view', { name: 'card.tsx', parent: null, content: VIEW })
  const dictionary = await made('dictionary', {
    name: 'Greeting',
    parent: null,
    translations: [{ isoCode: 'en-US', translation: 'Hello' }],
  })
  const dataType = await made('data-type', {
    name: 'Short text',
    editorAlias: 'Umbraco.TextBox',
    editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
    parent: null,
    values: [{ alias: 'maxChars', value: 20 }],
  })
  const note = (await types.byAlias('note'))?.key as string
  const { id: _, ...own } = await admin.json<Record<string, unknown>>(`${V1}/document-type/${note}`)
  const nests = { ...own, allowedDocumentTypes: [{ documentType: { id: note }, sortOrder: 0 }] }
  await s.ok(await send('PUT', `document-type/${note}`, nests))
  // One of each kind of type, and folders to put them in.
  const typed = async (area: string, name: string, more: object = {}) => {
    const answer = await admin.json<{ id?: string } & Record<string, unknown>>(
      `${V1}/${area}/configuration`,
    )
    expect(answer).toBeTruthy()
    return made(area, {
      alias: name.toLowerCase(),
      name,
      description: null,
      icon: 'icon-document',
      allowedAsRoot: true,
      variesByCulture: false,
      variesBySegment: false,
      isElement: false,
      properties: [],
      containers: [],
      collection: null,
      parent: null,
      ...more,
    })
  }
  const spare = await typed('document-type', 'Spare', {
    allowedTemplates: [],
    defaultTemplate: null,
    cleanup: { preventCleanup: false },
    allowedDocumentTypes: [],
    compositions: [],
  })
  const audio = await typed('media-type', 'Podcast', { allowedMediaTypes: [], compositions: [] })
  const person = await typed('member-type', 'Patron', { compositions: [] })
  // Whom a page's rule names.
  for (const username of ['a@example.com', 'b@example.com', 'c@example.com'])
    await made('member', {
      memberType: { id: SYSTEM_MEMBER_TYPE.key },
      email: username,
      username,
      password: 'correct-horse-battery',
      isApproved: true,
      groups: [],
      values: [],
      variants: variant(username),
    })
  const folderOf = (area: string) => made(`${area}/folder`, { name: 'Kept', parent: null })
  const typeFolder = await folderOf('document-type')
  const dataFolder = await folderOf('data-type')
  return {
    ...s,
    spare,
    audio,
    person,
    typeFolder,
    dataFolder,
    send,
    made,
    variant,
    page,
    other,
    third,
    folder,
    folder2,
    box,
    box2,
    element,
    dictionary,
    dataType,
    note,
  }
}
type Held = Awaited<ReturnType<typeof held>>

/** A workspace, scheduled, that changes each of what `held` makes. */
async function scheduled(s: Held) {
  const { key } = (await (
    await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name: 'Sale' }), 201)
  ).json()) as { key: string }
  const inIt = { 'crombolo-workspace': key }
  await s.ok(await s.edit(s.page, 'Sale home', key, s.admin))
  await s.ok(await s.edit(s.third, 'Sale third', key, s.admin))
  const rule = { memberUserNames: ['b@example.com'], memberGroupNames: [] }
  const shown = { loginDocument: { id: s.other }, errorDocument: { id: s.other } }
  await s.ok(
    await s.send('POST', `document/${s.page}/public-access`, {
      ...shown,
      ...rule,
      memberUserNames: ['c@example.com'],
    }),
    201,
  )
  await s.ok(await s.send('PUT', `document/${s.page}/public-access`, { ...shown, ...rule }, inIt))
  await s.ok(
    await s.send('PUT', `media/${s.folder}`, { values: [], variants: s.variant('Sale') }, inIt),
  )
  await s.ok(
    await s.send('PUT', `element/${s.element}`, { values: [], variants: s.variant('Sale') }, inIt),
  )
  const id = (await new WorkspaceRepository(s.db).byKey(key))?.id as number
  const files = new WorkspaceFileRepository(s.db)
  const onDisk = (path: string) => join(s.root, path.replace(/^stylesheets/, 'css'))
  const text = async (path: string) =>
    (await databaseFileText(s.db, path).catch(() => null)) ??
    (path === 'content/dictionary.jsonl'
      ? await sharedDictionaryLines(s.db)
      : existsSync(onDisk(path))
        ? readFileSync(onDisk(path), 'utf8')
        : null)
  const change = async (path: string, from: string, to: string) => {
    const now = await text(path)
    if (!now?.includes(from))
      throw new Error(
        `${path}: ${now}\n${[...new Bun.Glob('**/*').scanSync({ cwd: s.root })].filter((f) => !f.startsWith('.')).join('\n')}`,
      )
    await files.rebase(id, path, now, now.replace(from, to))
  }
  return { key, id, text, change, inIt }
}

const schedule = async (s: Held, key: string) => {
  const { findings } = await s.admin.json<{ findings: Array<{ id: string }> }>(
    `${WORKSPACES}/${key}/publish`,
  )
  await s.ok(
    await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/publish`, {
      at: new Date(Date.now() + 40 * 3600_000).toISOString(),
      accept: findings.map((f) => f.id),
    }),
  )
}

const refused = async (answer: Response, what: string) => {
  const text = await answer.clone().text()
  expect(answer.status, `${what}: ${text}`).toBe(409)
  const body = (await answer.json()) as {
    operationStatus?: string
    scheduled?: Array<{ workspace?: { name: string }; items: Array<{ name: string }> }>
  }
  expect(body.operationStatus, `${what}: ${text}`).toBe('ScheduledChange')
  expect(body.scheduled?.[0]?.workspace?.name, what).toBe('Sale')
  return body.scheduled ?? []
}

/** How Main refuses what is made in a workspace, whatever is scheduled. */
const NOT_IN_MAIN =
  /Main takes changes only from a workspace|This folder has \w+ in it\. (Delete|Change) them/

type Write = [what: string, method: string, path: string, sent?: unknown]

/**
 * Each asked of Main as it is: refused outright, or by the scheduled change and then made once
 * told to go on. `after` are not made, for what follows one that took its item away.
 */
async function tried(s: Held, writes: readonly Write[], after = /^$/) {
  const ask = ([, method, path, sent]: Write, headers: Record<string, string> = {}) =>
    s.send(method, path, sent, { [ASKS_MAIN]: 'true', ...headers })
  const taken: Write[] = []
  const wrong: string[] = []
  for (const write of writes) {
    const answer = await ask(write)
    const text = await answer.clone().text()
    if (NOT_IN_MAIN.test(text)) continue
    taken.push(write)
    await refused(answer, write[0]).catch((error) =>
      wrong.push(`${write[0]}: ${String(error.message).slice(0, 400)}`),
    )
  }
  for (const write of taken.filter(([what]) => !after.test(what))) {
    const answer = await ask(write, { 'crombolo-accept': 'scheduled' })
    if (!answer.ok) wrong.push(`${write[0]}, told: ${answer.status} ${await answer.text()}`)
  }
  return { taken: taken.map(([what]) => what), wrong }
}

const completed = (story: number) =>
  readdirSync(join(ROOT, 'docs/stories/05_completed')).some((name) => name.startsWith(`${story}-`))

describe(`what writes to Main (${dialectUnderTest}, story 789)`, () => {
  test('every write of the Management API is held, or exempt for its reason', () => {
    const content = Object.entries(MANAGEMENT_WRITES).flatMap(([id, lock]) =>
      lock === 'content' ? [id] : [],
    )
    expect(content.length).toBeGreaterThan(100)
    expect(content.filter((id) => holdOf(id) === undefined)).toEqual([])
  })

  test('every content route of the back office and the remote protocol is named with what holds it', async () => {
    const s = await site()
    const paths = (table: unknown, lock: string) => [
      ...new Set(
        listRoutes(table as never)
          .filter((route) => route.lock === lock && route.method !== 'GET')
          .map((route) => route.path.replace(/^environments\/production\//, '')),
      ),
    ]
    const { pluginApiRoutes, remoteRoutes } = s.admin.server
    expect(paths(pluginApiRoutes, 'content').sort()).toEqual(Object.keys(BACK_OFFICE).sort())
    expect(paths(remoteRoutes, 'content').sort()).toEqual(Object.keys(REMOTE).sort())
    expect(paths(pluginApiRoutes, 'allowed')).toEqual(
      expect.arrayContaining(Object.keys(BACK_OFFICE_ALLOWED)),
    )
    expect(paths(remoteRoutes, 'allowed')).toEqual(
      expect.arrayContaining(Object.keys(REMOTE_ALLOWED)),
    )
  })

  /** Moved there too: a type only changed there may be moved in Main (story 996). */
  const movedThere = async (
    s: Awaited<ReturnType<typeof held>>,
    inIt: Record<string, string>,
    of: 'pages' | 'data',
    alias: string,
  ) => s.ok(await s.send('POST', `${API}/types/tree-move`, { of, alias, folder: 'there' }, inIt))

  test('each write of the Management API to what a scheduled one changes is refused, then made', async () => {
    const s = await held()
    const space = await scheduled(s)
    await space.change('stylesheets/site.css', 'black', 'red')
    await space.change('scripts/site.js', 'speed = 1', 'speed = 2')
    await space.change('components/shared/card.tsx', 'One', 'Two')
    await space.change('components/content-types/note.type.ts', "'Note'", "'Memo'")
    await space.change('content/dictionary.jsonl', 'Hello', 'Hiya')
    const { isoCode: _, ...english } = await s.admin.json<Record<string, unknown>>(
      `${V1}/language/en-US`,
    )
    await s.ok(await s.send('PUT', 'language/en-US', { ...english, name: 'US' }, space.inIt))
    const danish = { name: 'Dansk', isDefault: false, isMandatory: false, fallbackIsoCode: null }
    await s.ok(await s.send('PUT', 'language/da-DK', danish, space.inIt))
    await space.change('components/data-types/shortText.type.ts', 'maxChars: 20', 'maxChars: 30')
    await movedThere(s, space.inIt, 'data', 'shortText')
    await space.change('components/content-types/note.tsx', '<main />', '<main>Sale</main>')
    await space.change('components/content-types/spare.type.ts', "'Spare'", "'Extra'")
    await movedThere(s, space.inIt, 'pages', 'spare')
    await space.change('components/media-types/podcast.type.ts', "'Podcast'", "'Show'")
    await space.change('schema/member-types/patron.type.ts', "'Patron'", "'Donor'")
    await schedule(s, space.key)

    const body = (value: string) => [{ alias: 'body', culture: null, segment: null, value }]
    const page = (name: string) => ({
      template: null,
      values: body('Fix'),
      variants: s.variant(name),
    })
    const named = (name: string) => ({ values: [], variants: s.variant(name) })
    const get = async (path: string) => {
      const { id: _, ...rest } = await s.admin.json<Record<string, unknown>>(`${V1}/${path}`)
      return rest
    }
    const css = encodeURIComponent('/site.css')
    const js = encodeURIComponent('/site.js')
    const view = encodeURIComponent('/shared/card.tsx')
    const rules = {
      loginDocument: { id: s.other },
      errorDocument: { id: s.other },
      memberUserNames: ['a@example.com'],
      memberGroupNames: [],
    }
    const template = (
      await s.admin.json<{ items: Array<{ id: string; name: string }> }>(
        `${V1}/tree/template/root?skip=0&take=100`,
      )
    ).items.find((t) => t.name === 'Note')?.id
    const writes: Write[] = [
      [
        'PutDocumentByIdPublish',
        'PUT',
        `document/${s.page}/publish`,
        { publishSchedules: [{ culture: null }] },
      ],
      [
        'PutDocumentByIdPublishWithDescendants',
        'PUT',
        `document/${s.page}/publish-with-descendants`,
        { includeUnpublishedDescendants: true, cultures: [] },
      ],
      [
        'PutDocumentByIdUpdateAndPublish',
        'PUT',
        `document/${s.page}/update-and-publish`,
        { ...page('Fix'), cultures: [] },
      ],
      ['PutDocumentByIdUnpublish', 'PUT', `document/${s.page}/unpublish`, { cultures: null }],
      ['PutDocumentByIdMove', 'PUT', `document/${s.page}/move`, { target: { id: s.other } }],
      ['PutDocumentByIdMoveToRecycleBin', 'PUT', `document/${s.page}/move-to-recycle-bin`],
      ['PutMediaById', 'PUT', `media/${s.folder}`, named('Fix')],
      ['PutMediaByIdMove', 'PUT', `media/${s.folder}/move`, { target: { id: s.folder2 } }],
      ['PutMediaByIdMoveToRecycleBin', 'PUT', `media/${s.folder}/move-to-recycle-bin`],
      ['PutElementByIdPublish', 'PUT', `element/${s.element}/publish`, { cultures: [] }],
      [
        'PutElementByIdUpdateAndPublish',
        'PUT',
        `element/${s.element}/update-and-publish`,
        { ...named('Fix'), cultures: [] },
      ],
      ['PutElementByIdUnpublish', 'PUT', `element/${s.element}/unpublish`, { cultures: null }],
      ['PutElementByIdMove', 'PUT', `element/${s.element}/move`, { target: { id: s.box2 } }],
      [
        'PutElementFolderByIdMoveToRecycleBin',
        'PUT',
        `element/folder/${s.box}/move-to-recycle-bin`,
      ],
      ['DeleteDocumentById', 'DELETE', `document/${s.third}`],
      ['DeleteMediaById', 'DELETE', `media/${s.folder}`],
      ['DeleteElementById', 'DELETE', `element/${s.element}`],
      ['PutDocumentByIdPublicAccess', 'PUT', `document/${s.page}/public-access`, rules],
      ['DeleteDocumentByIdPublicAccess', 'DELETE', `document/${s.page}/public-access`],
      ['DeleteLanguageByIsoCode', 'DELETE', 'language/da-DK'],
      [
        'PutTemplateById',
        'PUT',
        `template/${template}`,
        { name: 'Note', alias: 'note', content: VIEW },
      ],
      ['DeleteTemplateById', 'DELETE', `template/${template}`],
      ['PutElementByIdMoveToRecycleBin', 'PUT', `element/${s.element}/move-to-recycle-bin`],
      ['PutStylesheetByPath', 'PUT', `stylesheet/${css}`, { content: 'body { color: blue; }\n' }],
      ['PutStylesheetByPathRename', 'PUT', `stylesheet/${css}/rename`, { name: 'new.css' }],
      ['DeleteStylesheetByPath', 'DELETE', `stylesheet/${css}`],
      ['PutScriptByPath', 'PUT', `script/${js}`, { content: 'export const speed = 3\n' }],
      ['PutScriptByPathRename', 'PUT', `script/${js}/rename`, { name: 'new.js' }],
      ['DeleteScriptByPath', 'DELETE', `script/${js}`],
      [
        'PutPartialViewByPath',
        'PUT',
        `partial-view/${view}`,
        { content: VIEW.replace('One', '3') },
      ],
      ['PutPartialViewByPathRename', 'PUT', `partial-view/${view}/rename`, { name: 'new.tsx' }],
      ['DeletePartialViewByPath', 'DELETE', `partial-view/${view}`],
      [
        'PutDictionaryById',
        'PUT',
        `dictionary/${s.dictionary}`,
        { name: 'Greeting', translations: [{ isoCode: 'en-US', translation: 'Good day' }] },
      ],
      ['DeleteDictionaryById', 'DELETE', `dictionary/${s.dictionary}`],
      ['PutLanguageByIsoCode', 'PUT', 'language/en-US', { ...english, name: 'English' }],
      [
        'PutDocumentTypeById',
        'PUT',
        `document-type/${s.note}`,
        { ...(await get(`document-type/${s.note}`)), name: 'Jotting' },
      ],
      [
        'PutMediaTypeById',
        'PUT',
        `media-type/${s.audio}`,
        { ...(await get(`media-type/${s.audio}`)), name: 'Episode' },
      ],
      [
        'PutMemberTypeById',
        'PUT',
        `member-type/${s.person}`,
        { ...(await get(`member-type/${s.person}`)), name: 'Friend' },
      ],
      [
        'PutDocumentTypeByIdMove',
        'PUT',
        `document-type/${s.spare}/move`,
        { target: { id: s.typeFolder } },
      ],
      [
        'PutDataTypeByIdMove',
        'PUT',
        `data-type/${s.dataType}/move`,
        { target: { id: s.dataFolder } },
      ],
      ['DeleteDocumentTypeById', 'DELETE', `document-type/${s.spare}?force=true`],
      ['DeleteMediaTypeById', 'DELETE', `media-type/${s.audio}?force=true`],
      ['DeleteMemberTypeById', 'DELETE', `member-type/${s.person}?force=true`],
      [
        'PutDataTypeById',
        'PUT',
        `data-type/${s.dataType}`,
        {
          ...(await get(`data-type/${s.dataType}`)),
          values: [{ alias: 'maxChars', value: 40 }],
        },
      ],
      ['DeleteDataTypeById', 'DELETE', `data-type/${s.dataType}?force=true`],
    ]
    // Each write is tried here, or is never in the way for its reason.
    const listed = new Set(writes.map(([id]) => id))
    const untried = Object.entries(MANAGEMENT_WRITES).flatMap(([id, lock]) =>
      lock === 'content' &&
      ['tree', 'files'].includes(holdOf(id) ?? '') &&
      !listed.has(id) &&
      !Object.values(NEVER_IN_THE_WAY).some((ids) => ids.test(id))
        ? [id]
        : [],
    )
    expect(untried).toEqual([])
    const gone = /RecycleBin$|Rename$|^Delete(Document|Media|Element|Template)ById$/
    const { taken, wrong } = await tried(s, writes, gone)
    expect(wrong).toEqual([])
    expect(taken.filter((id) => !MAIN_TAKES[id])).toEqual([])
    expect(Object.keys(MAIN_TAKES).filter((id) => !taken.includes(id))).toEqual([])
    expect(askedAgain(s.admin)).toEqual([])
  }, 60_000)

  test("the back office's own routes and the remote protocol are refused the same, then made", async () => {
    const s = await held()
    const space = await scheduled(s)
    const plugin = (path: string) => `${API}/${path}`
    await inMain(s.admin, async (main) =>
      s.ok(await main.put(plugin('seo/settings'), { siteName: 'Harbour' })),
    )
    await space.change('settings/seo.jsonl', 'Harbour', 'Quay')
    const rule = (name: string) => ({
      rule: { publicRead: false, groups: [{ name, read: true, write: false }] },
    })
    await s.made('member-group', { name: 'One' })
    await s.made('member-group', { name: 'Two' })
    await s.ok(await s.send('PUT', plugin(`media-access/${s.folder}`), rule('One'), space.inIt))
    await space.change(
      'components/content-types/note.type.ts',
      'allowAtRoot: true,',
      "allowAtRoot: true,\n  seo: { title: 'more' },",
    )
    await space.change('schema/member-types/patron.type.ts', "'Patron'", "'Donor'")
    writeFiles(s.root, {
      'components/actions/forms/signup.ts':
        "'use server'\n\nexport async function signUp() {\n  return 1\n}\n",
    })
    await space.change('components/actions/forms/signup.ts', 'return 1', 'return 2')
    await space.change('components/content-types/note.tsx', '<main />', '<main>Sale</main>')
    await space.change('content/dictionary.jsonl', 'Hello', 'Hiya')
    await space.change('components/content-types/spare.type.ts', "'Spare'", "'Extra'")
    await movedThere(s, space.inIt, 'pages', 'spare')
    await schedule(s, space.key)

    const source = readFileSync(
      join(s.root, 'components/content-types/spare.type.ts'),
      'utf8',
    ).replace("'Spare'", "'Other'")
    const patron = readFileSync(join(s.root, 'schema/member-types/patron.type.ts'), 'utf8').replace(
      "'Patron'",
      "'Friend'",
    )
    const at = (path: string) => `/crombolo/remote/v1/environments/production/${path}`
    const writes: Write[] = [
      ['words', 'PUT', plugin('dictionary/words/Greeting'), { words: { 'en-US': 'Good day' } }],
      ['seo settings', 'PUT', plugin('seo/settings'), { siteName: 'Pier' }],
      ['seo of a type', 'PUT', plugin('seo/type'), { contentType: 'note', seo: { title: 'body' } }],
      ['media access', 'PUT', plugin(`media-access/${s.folder}`), rule('Two')],
      ['a type’s source', 'PUT', plugin(`types/${s.spare}/source`), { content: source }],
      ['a template', 'PUT', plugin(`types/${s.note}/template`), { content: VIEW }],
      ['a type moved', 'POST', plugin('types/tree-move'), { alias: 'spare', folder: 'kept' }],
      ['an action’s folder', 'PUT', plugin('actions/folders'), { from: 'forms', to: 'letters' }],
      ['publishing', 'POST', plugin('publishing/publish'), { page: s.page }],
      ['remote media', 'PATCH', at(`media-items/${s.folder}`), { name: 'Fix' }],
      ['remote media access', 'PUT', at(`media-items/${s.folder}/access`), { groups: ['Two'] }],
      [
        'remote page access',
        'PUT',
        at(`content/${s.page}/access`),
        { groups: ['Two'], loginPage: s.other, noAccessPage: s.other },
      ],
      [
        'schema edits',
        'POST',
        at('schema/edits'),
        { edits: { 'member-types/patron.type.ts': patron } },
      ],
      [
        'definitions edits',
        'POST',
        at('definitions/edits'),
        { edits: { 'schema/member-types/patron.type.ts': patron } },
      ],
    ]
    const { taken, wrong } = await tried(s, writes)
    expect(wrong).toEqual([])
    // What the last two carry is a member type, which no workspace holds.
    expect(taken).toEqual(['words', 'a type moved', 'schema edits', 'definitions edits'])
    expect(askedAgain(s.admin)).toEqual([])
  }, 60_000)

  test('a whole site is put in place of another in Main only until story 1222 has it staged', () => {
    const read = (path: string) => readFileSync(join(import.meta.dir, '..', path), 'utf8')
    const replaces = read('packages/server/src/bundle-install.ts').includes('pruneSite(')
    const row = /^\| Everything on a site replaced: .*Until story `1222`/m
    expect(row.test(read('docs/workspaces.md'))).toBe(replaces)
  })

  test('the dictionary is changed in Main only until story 918 lets a workspace alone change it', () => {
    expect(completed(918) && Object.values(MAIN_TAKES).some((why) => why.includes('918'))).toBe(
      false,
    )
  })
})
