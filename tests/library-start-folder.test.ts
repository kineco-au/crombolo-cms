/**
 * Story 635: a group given one Library folder sees and changes what is in it alone, through the
 * Management API and the Library operations alike; a group given the Library with no folder has all
 * of it, on upgrade and when made.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createElementOperations, ELEMENT_VERBS, operatorActor, userActor } from '@crombolo/content'
import { ROOT_ACCESS } from '@crombolo/core'
import {
  ContentTypeRepository,
  compositionOrderMigration,
  cromboloPlan,
  entryAnswersMarkedMigration,
  entryWorkMigration,
  formsTablesDroppedMigration,
  formTypesMigration,
  handlerRunsEmptiedMigration,
  jobPlacesMigration,
  linkedWorkspacesMigration,
  migrate,
  personPicturesMigration,
  publishRequestsMigration,
  rejectionThreadsMigration,
  scheduledClashesMigration,
  scratchRecordPeopleMigration,
  scratchRecordsMigration,
  UserGroupRepository,
  userHandlesMigration,
  valuesAsTheyAreMigration,
  workspaceHoldsMigration,
  workspaceUntilMigration,
} from '@crombolo/data'
import { createElementEventSink, createElementPort } from '@crombolo/server'
import { migratedDb, undoGroupLibraryStart } from './support/db.ts'
import { type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const QUOTE = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const quote = blockType({
  name: 'Quote',
  icon: 'icon-quote',
  allowInLibrary: true,
  properties: { body: { type: textstring, name: 'Body' } },
})
`

const LIBRARY_VERBS = [...new Set(Object.values(ELEMENT_VERBS).flat())]

const group = (name: string, sections: string[], element: { id: string } | null) => ({
  name,
  alias: name.toLowerCase(),
  sections,
  languages: [],
  hasAccessToAllLanguages: true,
  documentRootAccess: false,
  documentStartNode: null,
  mediaRootAccess: false,
  mediaStartNode: null,
  elementRootAccess: false,
  elementStartNode: element,
  fallbackPermissions: LIBRARY_VERBS,
  permissions: [],
})

/** A Library with folders Ours and Theirs, an element in each, and a group given Ours alone. */
async function site() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'library-start-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/quote.type.ts': QUOTE,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components') },
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('quote'))?.key as string
  const made = async (response: Response) => {
    if (response.status !== 201) throw new Error(`${response.status}: ${await response.text()}`)
    return response.headers.get('umb-generated-resource') as string
  }
  const folder = (name: string, parent: string | null = null) =>
    h.post(`${V1}/element/folder`, { name, parent: parent ? { id: parent } : null })
  const element = (name: string, parent: string | null) =>
    h.post(`${V1}/element`, {
      documentType: { id: typeKey },
      values: [{ alias: 'body', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
      parent: parent ? { id: parent } : null,
    })
  const ours = await made(await folder('Ours'))
  const theirs = await made(await folder('Theirs'))
  const inner = await made(await folder('Inner', ours))
  const mine = await made(await element('Mine', inner))
  const other = await made(await element('Other', theirs))
  await made(
    await h.post(
      `${V1}/user-group`,
      group('Shelf', ['Umb.Section.Content', 'Umb.Section.Library'], { id: ours }),
    ),
  )
  const shelf = await signInAsGroup(h, 'shelf')
  return { h, shelf, typeKey, element, folder, ours, theirs, inner, mine, other }
}

describe('the Management API', () => {
  test('the tree, its siblings and search show the folder and the way to it alone', async () => {
    const { shelf, ours, inner, mine, theirs } = await site()
    const root = await shelf.json<{ items: Array<{ id: string; noAccess: boolean }> }>(
      `${V1}/tree/element/root?skip=0&take=100`,
    )
    expect(root.items).toEqual([expect.objectContaining({ id: ours, noAccess: false })])
    const below = await shelf.json<{ items: Array<{ id: string }> }>(
      `${V1}/tree/element/children?parentId=${inner}&skip=0&take=100`,
    )
    expect(below.items.map((i) => i.id)).toEqual([mine])
    const outside = await shelf.json<{ items: unknown[] }>(
      `${V1}/tree/element/children?parentId=${theirs}&skip=0&take=100`,
    )
    expect(outside.items).toEqual([])
    const siblings = await shelf.json<{ items: Array<{ id: string }> }>(
      `${V1}/tree/element/siblings?target=${ours}&before=10&after=10`,
    )
    expect(siblings.items.map((i) => i.id)).toEqual([ours])
    const found = await shelf.json<{ items: Array<{ id: string }> }>(
      `${V1}/item/element/search?query=&skip=0&take=100`,
    )
    expect(found.items.map((i) => i.id)).not.toContain(theirs)
    const bin = await shelf.json<{ items: unknown[] }>(
      `${V1}/recycle-bin/element/root?skip=0&take=100`,
    )
    expect(bin.items).toEqual([])
  })

  test('reads outside the folder are refused, and inside it allowed', async () => {
    const { shelf, mine, other, theirs } = await site()
    expect((await shelf.call(`${V1}/element/${mine}`)).status).toBe(200)
    expect((await shelf.call(`${V1}/element/${other}`)).status).toBe(403)
    const batch = await shelf.call(`${V1}/element/batch?id=${mine}&id=${other}`)
    expect(((await batch.json()) as { items: unknown[] }).items).toMatchObject([{ id: mine }])
    expect((await shelf.call(`${V1}/element/folder/${theirs}`)).status).toBe(403)
    expect(
      (await shelf.call(`${V1}/element-version?elementId=${other}&skip=0&take=10`)).status,
    ).toBe(403)
  })

  test('writes outside the folder, or into one outside it, are refused', async () => {
    const { h, shelf, typeKey, ours, mine, other, theirs } = await site()
    const as = (who: Harness) => ({
      element: (name: string, parent: string | null) =>
        who.post(`${V1}/element`, {
          documentType: { id: typeKey },
          values: [],
          variants: [{ culture: null, segment: null, name }],
          parent: parent ? { id: parent } : null,
        }),
    })
    expect((await as(shelf).element('Top', null)).status).toBe(403)
    expect((await as(shelf).element('Theirs too', theirs)).status).toBe(403)
    expect((await as(shelf).element('Ours too', ours)).status).toBe(201)
    const save = {
      values: [],
      variants: [{ culture: null, segment: null, name: 'Changed' }],
    }
    expect((await shelf.put(`${V1}/element/${other}`, save)).status).toBe(403)
    expect((await shelf.put(`${V1}/element/${mine}`, save)).status).toBe(200)
    expect((await shelf.put(`${V1}/element/${mine}/move`, { target: { id: theirs } })).status).toBe(
      403,
    )
    expect((await shelf.put(`${V1}/element/${mine}/move`, { target: null })).status).toBe(403)
    expect((await shelf.put(`${V1}/element/${mine}/move`, { target: { id: ours } })).status).toBe(
      200,
    )
    expect((await shelf.post(`${V1}/element/${other}/copy`, { target: { id: ours } })).status).toBe(
      403,
    )
    expect((await shelf.put(`${V1}/element/${other}/move-to-recycle-bin`, {})).status).toBe(403)
    expect((await shelf.post(`${V1}/element/folder`, { name: 'X', parent: null })).status).toBe(403)
    expect((await shelf.put(`${V1}/element/folder/${theirs}`, { name: 'Mine now' })).status).toBe(
      403,
    )
    expect((await shelf.put(`${V1}/element/${mine}/move-to-recycle-bin`, {})).status).toBe(200)
    expect((await shelf.put(`${V1}/recycle-bin/element/${mine}/restore`, {})).status).toBe(403)
    expect((await h.put(`${V1}/recycle-bin/element/${mine}/restore`, {})).status).toBe(200)
    // Story 930: a folder as an item.
    const made = await shelf.post(`${V1}/element/folder`, { name: 'Sub', parent: { id: ours } })
    const inside = made.headers.get('umb-generated-resource') as string
    const folder = `${V1}/element/folder/${inside}`
    expect((await shelf.put(`${folder}/move-to-recycle-bin`, {})).status).toBe(200)
    const back = `${V1}/recycle-bin/element/folder/${inside}`
    expect((await shelf.put(`${back}/restore`, {})).status).toBe(403)
    expect((await shelf.put(`${folder}/move`, { target: { id: ours } })).status).toBe(403)
    expect(await shelf.json<unknown>(`${V1}/recycle-bin/element/root`)).toEqual({
      total: 0,
      items: [],
    })
    expect((await h.put(`${back}/restore`, {})).status).toBe(200)
  })
})

describe('the Library operations', () => {
  test('a user is held to their folder from the command line too; an operator is not', async () => {
    const { h, typeKey, ours, inner, mine, other, theirs } = await site()
    const db = h.server.db
    const operations = createElementOperations({
      db,
      store: (tx) => createElementPort(tx, { nodeState: h.server.schema.nodeState }),
      events: { record: (tx, event, actor) => createElementEventSink().record(tx, event, actor) },
    })
    const user = userActor({
      id: crypto.randomUUID(),
      name: 'Shelf',
      isAdmin: false,
      allowedSections: ['Umb.Section.Content', 'Umb.Section.Library'],
      hasAccessToAllLanguages: true,
      languages: [],
      startNodes: {
        document: ROOT_ACCESS,
        media: ROOT_ACCESS,
        element: { root: false, keys: [ours] },
      },
      groups: [{ key: 'g', alias: 'shelf', defaults: LIBRARY_VERBS, granular: new Map() }],
    })
    const input = (name: string, parentKey: string | null) => ({
      key: crypto.randomUUID(),
      contentTypeKey: typeKey,
      componentKey: null,
      parentKey,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    const refused = { ok: false, kind: 'forbidden', status: 403 }
    expect(await operations.create(user, input('Top', null))).toMatchObject(refused)
    expect(await operations.create(user, input('Theirs', theirs))).toMatchObject(refused)
    expect((await operations.create(user, input('Ours', inner))).ok).toBe(true)
    expect(await operations.save(user, other, input('Other', theirs))).toMatchObject(refused)
    expect(await operations.publish(user, other, null)).toMatchObject(refused)
    expect(await operations.move(user, mine, theirs)).toMatchObject(refused)
    expect(await operations.copy(user, other, ours)).toMatchObject(refused)
    expect(await operations.trashFolder(user, theirs)).toMatchObject(refused)
    expect(await operations.createFolder(user, { name: 'X', parentKey: null })).toMatchObject(
      refused,
    )
    expect(await operations.emptyBin(user)).toMatchObject(refused)
    expect((await operations.publish(user, mine, null)).ok).toBe(true)
    expect((await operations.move(operatorActor('ops'), other, ours)).ok).toBe(true)
    expect((await operations.publish(user, other, null)).ok).toBe(true)
  })
})

describe('groups with the Library and no folder', () => {
  test('a group made with the Library has all of it; one given a folder keeps the folder', async () => {
    const { h, ours } = await site()
    const read = async (id: string) =>
      h.json<{ elementRootAccess: boolean; elementStartNode: { id: string } | null }>(
        `${V1}/user-group/${id}`,
      )
    const made = async (body: unknown) =>
      (await h.post(`${V1}/user-group`, body)).headers.get('umb-generated-resource') as string
    const whole = await made(group('Whole', ['Umb.Section.Content', 'Umb.Section.Library'], null))
    expect(await read(whole)).toMatchObject({ elementRootAccess: true, elementStartNode: null })
    const kept = await read(
      await made(group('Kept', ['Umb.Section.Content', 'Umb.Section.Library'], { id: ours })),
    )
    expect(kept).toMatchObject({ elementRootAccess: false, elementStartNode: { id: ours } })

    const later = await made(group('Later', ['Umb.Section.Content'], null))
    expect(await read(later)).toMatchObject({ elementRootAccess: false })
    const given = { ...group('Later', ['Umb.Section.Content', 'Umb.Section.Library'], null) }
    expect((await h.put(`${V1}/user-group/${later}`, given)).status).toBe(200)
    expect(await read(later)).toMatchObject({ elementRootAccess: true })
    // Once it has the Library, none of it is a choice the group keeps.
    expect((await h.put(`${V1}/user-group/${later}`, given)).status).toBe(200)
    expect(await read(later)).toMatchObject({ elementRootAccess: false, elementStartNode: null })
  })

  test('migration 135 gives the whole Library to each group with it and no folder', async () => {
    const db = await migratedDb()
    try {
      const groups = new UserGroupRepository(db)
      const none = { root: false, key: null }
      const add = (alias: string, sections: string[]) =>
        groups.save({
          key: crypto.randomUUID(),
          alias,
          name: alias,
          description: null,
          icon: null,
          sections,
          languages: [],
          hasAccessToAllLanguages: true,
          sharedFields: true,
          startNodes: { document: none, media: none, element: none, blueprint: none },
          permissions: [],
          granular: [],
        })
      await add('shelvers', ['library'])
      await add('writers', ['content'])
      await db.exec("UPDATE user_group SET start_element_id = NULL WHERE alias = 'shelvers'")
      expect(await groups.byAlias('shelvers')).toMatchObject({
        startNodes: { element: { root: false } },
      })
      await undoGroupLibraryStart(db)
      const {
        agentSignInMigration,
        analyticsFiguresMigration,
        areaNamesMigration,
        groupLibraryStartMigration,
        mainWorkspaceMigration,
        mergeChoicesMigration,
        webhooksInDatabaseMigration,
        pageRequestsRemovedMigration,
        workspaceActionsMigration,
        remoteTrustGroupsMigration,
        translationServiceMigration,
        workspaceRequestsMigration,
        workspaceMarksMigration,
        mergedCommentsMigration,
        workspaceHandoversMigration,
        workflowsInMainMigration,
        approvalNoticesMigration,
        ownWorkspacesNamedMigration,
        rolledBackToMigration,
      } = await import('@crombolo/data')
      // Undoing 135 undoes what came after it too.
      await db.exec(
        'UPDATE key_value SET value = ? WHERE value IN (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          groupLibraryStartMigration.from,
          groupLibraryStartMigration.to,
          translationServiceMigration.to,
          mainWorkspaceMigration.to,
          agentSignInMigration.to,
          remoteTrustGroupsMigration.to,
          areaNamesMigration.to,
          workspaceRequestsMigration.to,
          workspaceMarksMigration.to,
          mergedCommentsMigration.to,
          workspaceHandoversMigration.to,
          workflowsInMainMigration.to,
          approvalNoticesMigration.to,
          ownWorkspacesNamedMigration.to,
          rolledBackToMigration.to,
          analyticsFiguresMigration.to,
          mergeChoicesMigration.to,
          webhooksInDatabaseMigration.to,
          pageRequestsRemovedMigration.to,
          workspaceActionsMigration.to,
          jobPlacesMigration.to,
          scratchRecordsMigration.to,
          scratchRecordPeopleMigration.to,
          linkedWorkspacesMigration.to,
          formTypesMigration.to,
          entryAnswersMarkedMigration.to,
          handlerRunsEmptiedMigration.to,
          entryWorkMigration.to,
          formsTablesDroppedMigration.to,
          workspaceHoldsMigration.to,
          scheduledClashesMigration.to,
          rejectionThreadsMigration.to,
          personPicturesMigration.to,
          userHandlesMigration.to,
          compositionOrderMigration.to,
          valuesAsTheyAreMigration.to,
          workspaceUntilMigration.to,
          publishRequestsMigration.to,
        ],
      )
      await migrate(db, cromboloPlan, { by: 'test' })
      expect(await groups.byAlias('shelvers')).toMatchObject({
        startNodes: { element: { root: true } },
      })
      expect(await groups.byAlias('writers')).toMatchObject({
        startNodes: { element: { root: false, key: null } },
      })
    } finally {
      await db.close()
    }
  })
})
