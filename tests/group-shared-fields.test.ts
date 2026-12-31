/**
 * Story 277: whether a group changes what every language of a page shares, and where
 * its blueprints start: from the migration, in a group's file, and on every call.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { deniedSharedWrite, sharedPart } from '@crombolo/content/rules'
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
import { migratedDb, undoGroupSharedFields } from './support/db.ts'
import { type Harness, signedInServer, signIn, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  variesByCulture: true,
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
    footer: { type: textstring, name: 'Footer' },
  },
})
`
const GROUP_FILE = 'schema/user-groups/translators.ts'
const groupFile = (lines = '') => `import { userGroup } from '@crombolo/crombolo/schema'

export const translators = userGroup({
  name: 'Translators',
  sections: ['site'],
  permissions: ['Umb.Document.Read'],
  languages: [],${lines}
})
`

async function site(files: Record<string, string> = {}, schemaWritable = false) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'shared-fields-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    ...files,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      schemaWritable,
    },
  })
  open.push(h)
  const groups = new UserGroupRepository(h.server.db)
  const type = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key as string
  /** Someone in a group of their own, with these settings. */
  const person = async (name: string, settings: Record<string, unknown>) => {
    const group = await h.post(`${V1}/user-group`, {
      name,
      alias: name,
      description: null,
      icon: null,
      sections: ['Umb.Section.Content', 'Crombolo.Section.Pages', 'Umb.Section.Library'],
      languages: [],
      hasAccessToAllLanguages: true,
      hasAccessToInvariantForVariant: false,
      documentRootAccess: true,
      documentStartNode: null,
      mediaRootAccess: false,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      documentBlueprintRootAccess: false,
      documentBlueprintStartNode: null,
      fallbackPermissions: [
        'Umb.Document.Read',
        'Umb.Document.Create',
        'Umb.Document.Update',
        'Umb.Document.Publish',
        'Umb.Document.Rollback',
        'Umb.Document.PropertyValue.Read',
        'Umb.Document.PropertyValue.Write',
      ],
      permissions: [],
      ...settings,
    })
    expect(group.status, await group.clone().text()).toBe(201)
    const email = `${name}@example.com`
    const created = await h.post(`${V1}/user`, {
      kind: 'Default',
      email,
      userName: email,
      name,
      userGroupIds: [{ id: group.headers.get('umb-generated-resource') }],
    })
    const key = created.headers.get('umb-generated-resource') as string
    const reset = await h.json<{ resetPassword: string }>(`${V1}/user/${key}/reset-password`, {
      method: 'POST',
    })
    return signIn(h.server, { username: email, password: reset.resetPassword })
  }
  const body = (title: string, footer: string) => ({
    values: [
      { alias: 'title', culture: 'en-US', segment: null, value: title },
      { alias: 'footer', culture: null, segment: null, value: footer },
    ],
    variants: [{ culture: 'en-US', segment: null, name: 'Home' }],
  })
  const made = async (response: Response) => {
    expect(response.status, await response.clone().text()).toBe(201)
    return response.headers.get('umb-generated-resource') as string
  }
  return { h, root, groups, type, person, body, made }
}

describe('the fields every language shares', () => {
  test('are left as they are by someone who may not change them, who still saves and publishes', async () => {
    const { h, type, person, body, made } = await site()
    const home = await made(
      await h.post(`${V1}/document`, {
        documentType: { id: type },
        parent: null,
        template: null,
        ...body('Welcome', 'Main'),
      }),
    )
    const translator = await person('translator2', {})
    const save = (title: string, footer: string, as = translator) =>
      as.put(`${V1}/document/${home}`, body(title, footer))

    expect((await save('Hello', 'Main')).status).toBe(200)
    const refused = await save('Hello', 'Changed')
    expect(refused.status).toBe(403)
    expect(await refused.text()).toContain('footer')
    const both = await translator.put(`${V1}/document/${home}/update-and-publish`, {
      ...body('Hello', 'Changed'),
      cultures: ['en-US'],
    })
    expect(both.status).toBe(403)
    const published = await translator.put(`${V1}/document/${home}/publish`, {
      publishSchedules: [{ culture: 'en-US' }],
    })
    expect(published.status).toBe(200)

    const editor = await person('editor2', { hasAccessToInvariantForVariant: true })
    expect((await save('Hello', 'Changed', editor)).status).toBe(200)

    const { items } = await h.json<{ items: Array<{ id: string }> }>(
      `${V1}/document-version?documentId=${home}&skip=0&take=10`,
    )
    const first = items.at(-1)?.id
    const restored = await translator.post(`${V1}/document-version/${first}/rollback`, {})
    expect(restored.status).toBe(403)
    const me = await translator.json<Record<string, unknown>>(`${V1}/user/current`)
    expect(me.hasAccessToInvariantForVariant).toBe(false)
  })

  test("a block's own languages may change while what they share may not", () => {
    const value = (english: string, shared: string, placeKey?: string) => ({
      layout: {
        'Umbraco.BlockList': [{ contentKey: 'a', ...(placeKey ? { key: placeKey } : {}) }],
      },
      contentData: [
        {
          key: 'a',
          contentTypeKey: 't',
          values: [
            { alias: 'heading', culture: 'en-US', value: english },
            { alias: 'colour', culture: null, value: shared },
          ],
        },
      ],
      settingsData: [],
      expose: [{ contentKey: 'a', culture: 'en-US', segment: null }],
    })
    const principal = {
      groups: [{ key: 'g', alias: 'g', defaults: [], granular: new Map(), sharedFields: false }],
    }
    const before = {
      variants: [{ culture: 'en-US' }],
      values: [{ alias: 'blocks', culture: null, segment: null, value: value('Hi', 'red') }],
    }
    const changed = (after: unknown) =>
      deniedSharedWrite(principal, before, [
        { alias: 'blocks', culture: null, segment: null, value: after },
      ])
    expect(changed(value('Hello', 'red', 'place-1'))).toBeUndefined()
    expect(changed(JSON.stringify(value('Hello', 'red')))).toBeUndefined()
    expect(changed(value('Hi', 'blue'))).toBe('blocks')
    expect(deniedSharedWrite(principal, before, [])).toBe('blocks')
    // Nothing is shared by a page in no language.
    expect(
      deniedSharedWrite(principal, { ...before, variants: [{ culture: null }] }, []),
    ).toBeUndefined()
    expect(sharedPart('plain')).toBe('plain')
  })
})

describe('blueprints', () => {
  test('each group works in its own folder, and none without one', async () => {
    const { h, type, person, body, made } = await site()
    const folder = async (name: string, parent: string | null = null) =>
      made(
        await h.post(`${V1}/document-blueprint/folder`, {
          name,
          parent: parent ? { id: parent } : null,
        }),
      )
    const blueprint = (parent: string | null, as = h) =>
      as.post(`${V1}/document-blueprint`, {
        documentType: { id: type },
        parent: parent ? { id: parent } : null,
        ...body('Draft', 'Main'),
      })
    const top = await folder('Marketing')
    const inner = await folder('Campaigns', top)
    const other = await folder('Legal')
    const mine = await made(await blueprint(inner))
    const theirs = await made(await blueprint(other))

    const marketer = await person('marketer', { documentBlueprintStartNode: { id: inner } })
    interface Tree {
      total: number
      items: Array<{ id: string; noAccess: boolean }>
    }
    const tree = (as: Harness, path: string) =>
      as.json<Tree>(`${V1}/tree/document-blueprint/${path}`)
    const shown = async (as: Harness, path: string) =>
      (await tree(as, path)).items.map((item) => [item.id, item.noAccess])
    expect(await shown(marketer, 'root?skip=0&take=10')).toEqual([[top, true]])
    expect(await shown(marketer, `children?parentId=${top}&skip=0&take=10`)).toEqual([
      [inner, false],
    ])
    expect(await shown(marketer, `children?parentId=${inner}&skip=0&take=10`)).toEqual([
      [mine, false],
    ])
    expect(await shown(marketer, `children?parentId=${other}&skip=0&take=10`)).toEqual([])

    const status = async (path: string) =>
      (await marketer.call(`${V1}/document-blueprint/${path}`)).status
    expect(await status(mine)).toBe(200)
    expect(await status(theirs)).toBe(403)
    expect(await status(`folder/${top}`)).toBe(403)
    // Story 989: a page is started from those in the folder.
    expect(await status(`${mine}/scaffold`)).toBe(200)
    expect(await status(`${theirs}/scaffold`)).toBe(403)
    expect((await blueprint(inner, marketer)).status).toBe(201)
    expect((await blueprint(null, marketer)).status).toBe(403)
    const move = (key: string, target: string | null) =>
      marketer.put(`${V1}/document-blueprint/${key}/move`, {
        target: target ? { id: target } : null,
      })
    expect((await move(mine, other)).status).toBe(403)
    expect((await move(theirs, inner)).status).toBe(403)

    const page = await made(
      await h.post(`${V1}/document`, {
        documentType: { id: type },
        parent: null,
        template: null,
        ...body('Welcome', 'Main'),
      }),
    )
    const fromPage = (as: Harness, parent: string | null) =>
      as.post(`${V1}/document-blueprint/from-document`, {
        document: { id: page },
        name: 'From home',
        parent: parent ? { id: parent } : null,
      })
    expect((await fromPage(marketer, inner)).status).toBe(201)
    const nobody = await person('nobody', {})
    expect(await shown(nobody, 'root?skip=0&take=10')).toEqual([])
    expect((await fromPage(nobody, null)).status).toBe(403)
    expect((await nobody.call(`${V1}/document-blueprint/${mine}`)).status).toBe(403)
  })

  test('a start folder that is not there is refused', async () => {
    const { h, groups } = await site()
    const writer = (await groups.byAlias('writer'))?.key
    const shown = await h.json<Record<string, unknown>>(`${V1}/user-group/${writer}`)
    const refused = await h.put(`${V1}/user-group/${writer}`, {
      ...shown,
      documentBlueprintStartNode: { id: crypto.randomUUID() },
    })
    expect(refused.status).toBe(404)
    expect(await refused.text()).toContain('blueprint folder')
  })
})

describe('a group’s file', () => {
  const NAMED = groupFile("\n  sharedFields: true,\n  blueprints: 'Marketing/Campaigns',")

  test('names both, makes the blueprint folder, and holds them', async () => {
    const { h, groups } = await site({ [GROUP_FILE]: NAMED })
    const group = await groups.byAlias('translators')
    expect(group?.sharedFields).toBe(true)
    const folder = await h.json<{ name: string }>(
      `${V1}/document-blueprint/folder/${group?.startNodes.blueprint.key}`,
    )
    expect(folder.name).toBe('Campaigns')
    const shown = await h.json<Record<string, unknown>>(`${V1}/user-group/${group?.key}`)
    const put = (change: Record<string, unknown>) =>
      h.put(`${V1}/user-group/${group?.key}`, { ...shown, ...change })
    expect((await put({ hasAccessToInvariantForVariant: false })).status).toBe(409)
    expect((await put({ documentRootAccess: true })).status).toBe(200)
  })

  test('is written back in development', async () => {
    const { h, root, groups } = await site({ [GROUP_FILE]: NAMED }, true)
    const key = (await groups.byAlias('translators'))?.key
    const shown = await h.json<Record<string, unknown>>(`${V1}/user-group/${key}`)
    const saved = await h.put(`${V1}/user-group/${key}`, {
      ...shown,
      hasAccessToInvariantForVariant: false,
      documentBlueprintStartNode: null,
      documentBlueprintRootAccess: true,
    })
    expect(saved.status).toBe(200)
    const file = readFileSync(join(root, ...GROUP_FILE.split('/')), 'utf8')
    expect(file).toContain('sharedFields: false')
    expect(file).toContain("blueprints: 'all'")
  })

  test('naming neither leaves both to the environment', async () => {
    const { h, root, groups } = await site({ [GROUP_FILE]: groupFile() })
    const group = await groups.byAlias('translators')
    expect(group).toMatchObject({ sharedFields: false, startNodes: { blueprint: { root: false } } })
    const shown = await h.json<Record<string, unknown>>(`${V1}/user-group/${group?.key}`)
    const saved = await h.put(`${V1}/user-group/${group?.key}`, {
      ...shown,
      hasAccessToInvariantForVariant: true,
      documentBlueprintRootAccess: true,
    })
    expect(saved.status).toBe(200)
    expect(readFileSync(join(root, ...GROUP_FILE.split('/')), 'utf8')).toBe(groupFile())
    const after = await groups.byKey(group?.key as string)
    expect(after).toMatchObject({ sharedFields: true, startNodes: { blueprint: { root: true } } })
  })
})

test('an upgrade keeps what each group could do', async () => {
  const db = await migratedDb()
  try {
    const none = { root: false, key: null }
    const groups = new UserGroupRepository(db)
    const add = (alias: string, sections: string[], everyLanguage: boolean) =>
      groups.save({
        key: crypto.randomUUID(),
        alias,
        name: alias,
        description: null,
        icon: null,
        sections,
        languages: [],
        hasAccessToAllLanguages: everyLanguage,
        sharedFields: false,
        startNodes: { document: none, media: none, element: none, blueprint: none },
        permissions: [],
        granular: [],
      })
    await add('designers', ['content'], true)
    // As a release before 0.114 kept it: saving a group drops the area now (story 854).
    await db.exec(
      "INSERT INTO user_group_section (user_group_id, app_alias) SELECT id, 'structure' FROM user_group WHERE alias = 'designers'",
    )
    await add('danes', ['content'], false)
    await undoGroupSharedFields(db)
    const {
      agentSignInMigration,
      analyticsFiguresMigration,
      areaNamesMigration,
      groupLibraryStartMigration,
      groupSharedFieldsMigration,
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
    // Undoing 134 undoes what came after it too.
    await db.exec(
      'UPDATE key_value SET value = ? WHERE value IN (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        groupSharedFieldsMigration.from,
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
    expect(await groups.byAlias('designers')).toMatchObject({
      sharedFields: true,
      startNodes: { blueprint: { root: true } },
    })
    expect(await groups.byAlias('danes')).toMatchObject({
      sharedFields: false,
      startNodes: { blueprint: { root: false, key: null } },
    })
  } finally {
    await db.close()
  }
})
