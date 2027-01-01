/**
 * Story 794: a workspace is published, by every name a program or a person meets. Migration
 * 165 carries over what a database holds by the names before, so nobody gains or loses a
 * right and a webhook goes on being called; and a site answers and accepts no old name.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { eventNameProblem } from '@crombolo/api-management/domain'
import { hashPassword, passwordConfigJson } from '@crombolo/auth'
import { currentVerb, RENAMED_VERBS, WorkspacePermissions } from '@crombolo/core'
import {
  AuditLog,
  type Db,
  EVENTS_RENAMED_IN_165,
  publishedNamesMigration,
  RemoteTrustRepository,
  seedIdentity,
  UserGroupRepository,
  VERBS_RENAMED_IN_165,
  WebhookDeliveryRepository,
  WebhookRepository,
  webhooksOfEventsBefore,
} from '@crombolo/data'
import {
  type CromboloConfig,
  loadConfig,
  loadSiteConfig,
  REMOTE_API_PATH,
  REMOTE_DISCOVERY_PATH,
  raisedAsNow,
  webhookPayload,
} from '@crombolo/server'
import { eventAliases } from '../packages/cli/src/support/names.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup } from './support/harness.ts'
import { cli, type LocalSite, localSite, withSiteDb } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const BEFORE = 'Crombolo.Workspace.Merge'
const NOW = WorkspacePermissions.Publish
const PAGE = '7d4b2e16-0000-4c9a-a5f8-3b6e1d9c0165'

const dbs: Db[] = []
const servers: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (servers.length > 0)
    await servers
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dbs.length > 0) await dbs.pop()?.close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const setVerbs = async (db: Db, key: string, verbs: string[]) => {
  await db.q.deleteFrom('user_group_permission').where('user_group_key', '=', key).execute()
  for (const permission of verbs)
    await db.q
      .insertInto('user_group_permission')
      .values({ user_group_key: key, permission })
      .execute()
}
const verbRows = async (db: Db, key: string) =>
  (
    await db.q
      .selectFrom('user_group_permission')
      .select('permission')
      .where('user_group_key', '=', key)
      .execute()
  )
    .map((row) => String(row.permission))
    .sort()

describe(`migration 165, publishing a workspace by its name of now (${dialectUnderTest})`, () => {
  async function seeded(): Promise<Db> {
    const db = await migratedDb()
    dbs.push(db)
    await seedIdentity(db, {
      admin: { name: 'A', login: 'a@b.c', email: 'a@b.c', password: 'x' },
      hashPassword,
      passwordConfig: passwordConfigJson(),
    })
    return db
  }

  test('carries every rename the one table of names has since 140, in 0.111.0', () => {
    expect(publishedNamesMigration).toMatchObject({ kind: 'expand', release: '0.111.0' })
    expect(currentVerb(BEFORE)).toBe(NOW)
    for (const [was, now] of VERBS_RENAMED_IN_165) expect(RENAMED_VERBS[was]).toBe(now)
  })

  test('gives each group and CI rule holding the old name the new, and no other; run twice, the same', async () => {
    const db = await seeded()
    const groups = new UserGroupRepository(db)
    const editor = await groups.byAlias('editor')
    const writer = await groups.byAlias('writer')
    const translator = await groups.byAlias('translator')
    if (!editor || !writer || !translator) throw new Error('The seeded groups are missing')
    await setVerbs(db, editor.key, [BEFORE, 'Umb.Document.Read'])
    await setVerbs(db, writer.key, ['Umb.Document.Read'])
    await setVerbs(db, translator.key, [BEFORE, NOW])
    await db.q.deleteFrom('user_group_granular_permission').execute()
    for (const unique_id of [PAGE, null])
      await db.q
        .insertInto('user_group_granular_permission')
        .values({ user_group_key: writer.key, unique_id, context: 'Document', permission: BEFORE })
        .execute()
    const rules = new RemoteTrustRepository(db)
    const rule = async (name: string, permissions: string[]) => {
      const made = await rules.create(
        {
          name,
          issuer: 'https://token.actions.githubusercontent.com',
          repository: `acme/${name}`,
          refKind: 'branch',
          refValue: 'main',
          permissions: [],
          groups: [],
        },
        null,
      )
      await db.q
        .updateTable('remote_trust_rule')
        .set({ permissions: JSON.stringify(permissions) })
        .where('key', '=', made.key)
        .execute()
      return made.key
    }
    const deploys = await rule('deploys', ['Crombolo.Remote.Push', BEFORE])
    const reads = await rule('reads', ['Crombolo.Remote.Pull'])

    for (let run = 0; run < 2; run += 1) {
      await publishedNamesMigration.up(db)
      // Both names, so the release before goes on allowing it while it runs beside this one.
      expect(await verbRows(db, editor.key)).toEqual([BEFORE, NOW, 'Umb.Document.Read'].sort())
      expect(await verbRows(db, translator.key)).toEqual([BEFORE, NOW].sort())
      expect(await verbRows(db, writer.key)).toEqual(['Umb.Document.Read'])
      const granular = await db.q
        .selectFrom('user_group_granular_permission')
        .select(['unique_id', 'permission'])
        .where('user_group_key', '=', writer.key)
        .execute()
      expect(granular).toHaveLength(4)
      const stored = async (key: string) =>
        JSON.parse(
          String(
            (
              await db.q
                .selectFrom('remote_trust_rule')
                .select('permissions')
                .where('key', '=', key)
                .executeTakeFirstOrThrow()
            ).permissions,
          ),
        )
      expect(await stored(deploys)).toEqual(['Crombolo.Remote.Push', BEFORE, NOW])
      expect(await stored(reads)).toEqual(['Crombolo.Remote.Pull'])
    }

    // Read, each right is there once and by its name of now.
    expect((await groups.byAlias('editor'))?.permissions).toEqual([NOW, 'Umb.Document.Read'])
    expect((await groups.byAlias('translator'))?.permissions).toEqual([NOW])
    expect((await groups.byAlias('writer'))?.permissions).toEqual(['Umb.Document.Read'])
    expect(
      (await groups.byAlias('writer'))?.granular.map((g) => [g.key, g.permission]).sort(),
    ).toEqual(
      [
        [PAGE, NOW],
        [null, NOW],
      ].sort(),
    )
    expect((await rules.byKey(deploys))?.permissions).toEqual(['Crombolo.Remote.Push', NOW])
    expect((await rules.byKey(reads))?.permissions).toEqual(['Crombolo.Remote.Pull'])
  })

  test('a right taken from a group afterwards is gone, the name before with it', async () => {
    const db = await seeded()
    const groups = new UserGroupRepository(db)
    const editor = await groups.byAlias('editor')
    if (!editor) throw new Error('No editor group')
    await setVerbs(db, editor.key, [BEFORE, 'Umb.Document.Read'])
    await publishedNamesMigration.up(db)
    const held = await groups.byAlias('editor')
    if (!held) throw new Error('No editor group')
    await groups.save({ ...held, permissions: ['Umb.Document.Read'] } as never)
    expect(await verbRows(db, editor.key)).toEqual(['Umb.Document.Read'])
    expect((await groups.byAlias('editor'))?.permissions).toEqual(['Umb.Document.Read'])
  })

  test('an event named as before is refused in a webhook, naming the new', () => {
    for (const [was, now] of EVENTS_RENAMED_IN_165) {
      expect(eventNameProblem(was)).toContain(`"${was}" is now "${now}"`)
      expect(eventNameProblem(now)).toBeUndefined()
      expect(() => eventAliases([was])).toThrow(`"${was}" is now "${now}".`)
      expect(eventAliases([now])).toEqual([now])
    }
    expect(() => eventAliases(['workspace-merged'])).toThrow(
      '"workspace-merged" is now "workspace-published".',
    )
    expect(eventAliases(['workspace-published'])).toEqual(['Crombolo.WorkspacePublished'])
  })

  test('moves each webhook to the events of now, named beforehand by `upgrade check`', async () => {
    const db = await seeded()
    const hooks = new WebhookRepository(db)
    const base = {
      description: null,
      enabled: true,
      contentTypeKeys: [],
      workflows: [],
      payload: 'crombolo',
      headerReferences: {},
      sealedHeaders: null,
    }
    const store = async (key: string, name: string, events: string[]) => {
      await hooks.save({ ...base, key, name, url: 'https://a.example/hook', events } as never)
      await db.q
        .updateTable('webhook')
        .set({ events: JSON.stringify(events) })
        .where('key', '=', key)
        .execute()
    }
    const ONE = '11111111-0000-4000-8000-000000000165'
    const TWO = '22222222-0000-4000-8000-000000000165'
    await store(ONE, 'Search', ['Crombolo.ContentPublish', 'Crombolo.WorkspaceMerged'])
    await store(TWO, 'Legal', ['Crombolo.MergedWithoutApproval'])
    expect(await webhooksOfEventsBefore(db)).toEqual([
      { webhook: 'Search', was: 'Crombolo.WorkspaceMerged', now: 'Crombolo.WorkspacePublished' },
      {
        webhook: 'Legal',
        was: 'Crombolo.MergedWithoutApproval',
        now: 'Crombolo.PublishedWithoutApproval',
      },
    ])
    await publishedNamesMigration.up(db)
    await publishedNamesMigration.up(db)
    expect(await webhooksOfEventsBefore(db)).toEqual([])
    const events = Object.fromEntries((await hooks.all()).map((w) => [w.name, w.events]))
    expect(events).toEqual({
      Search: ['Crombolo.ContentPublish', 'Crombolo.WorkspacePublished'],
      Legal: ['Crombolo.PublishedWithoutApproval'],
    })
    const stored = await db.q.selectFrom('webhook').select(['name', 'events']).execute()
    // The release before still finds its own name, until it stops.
    expect(JSON.parse(String(stored.find((w) => w.name === 'Search')?.events)).sort()).toEqual([
      'Crombolo.ContentPublish',
      'Crombolo.WorkspaceMerged',
      'Crombolo.WorkspacePublished',
    ])
  })

  test('an event and a delivery the release before queued go out by the names of now', async () => {
    const workspace = { key: 'w1', name: 'Spring', owner: 'u1' }
    const raised = raisedAsNow({
      alias: 'Crombolo.WorkspaceMerged',
      key: 'w1',
      workspace: { ...workspace, state: 'merged' },
    } as never)
    expect(raised.alias).toBe('Crombolo.WorkspacePublished')
    expect(webhookPayload(raised, 'crombolo')).toMatchObject({
      Workspace: { Key: 'w1', State: 'published' },
    })
    const db = await seeded()
    const deliveries = new WebhookDeliveryRepository(db)
    await deliveries.enqueue([
      {
        subscriber: 'site',
        eventAlias: 'Crombolo.WorkspaceMerged',
        payload: { Workspace: { Key: 'w1', State: 'merged' } },
      },
    ] as never)
    expect(await deliveries.due()).toMatchObject([
      {
        eventAlias: 'Crombolo.WorkspacePublished',
        payload: { Workspace: { State: 'published' } },
      },
    ])
  })

  test('the audit log finds what was written before and since by either name', async () => {
    const db = await seeded()
    const log = new AuditLog(db)
    const entry = { category: 'content', source: 'request', userKey: null } as const
    await log.record([
      { ...entry, action: 'Merged on approval', entityName: 'Before' },
      { ...entry, action: 'Published on approval', entityName: 'Since' },
      { ...entry, action: 'Save', entityName: 'Other' },
    ] as never)
    for (const action of ['Published on approval', 'Merged on approval']) {
      const found = await log.query({ action })
      expect(found.items.map((e) => [e.entityName, e.action]).sort()).toEqual([
        ['Before', 'Merged on approval'],
        ['Since', 'Published on approval'],
      ])
    }
  })
})

describe('a setting by its name before', () => {
  const site = (config: string) => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const root = mkdtempSync(join(process.cwd(), 'output', 'published-names-'))
    dirs.push(root)
    writeFiles(root, { 'crombolo.config.ts': config })
    return root
  }

  test.each([['mergeWithoutApproval', 'publishWithoutApproval']])(
    '%s stops the site whatever its value, beside the new one or not',
    (was, now) => {
      for (const config of [{ [was]: true }, { [was]: false }, { [was]: true, [now]: true }])
        expect(() => loadConfig(config as never)).toThrow(`\`${was}\` is now \`${now}\`.`)
    },
  )

  test.each([['CROMBOLO_MERGE_WITHOUT_APPROVAL', 'CROMBOLO_PUBLISH_WITHOUT_APPROVAL']])(
    '%s too',
    (was, now) => {
      const kept = Bun.env[now]
      try {
        for (const value of ['true', 'false', '']) {
          Bun.env[was] = value
          expect(() => loadConfig({})).toThrow(`\`${was}\` is now \`${now}\`.`)
          Bun.env[now] = 'true'
          expect(() => loadConfig({})).toThrow(`\`${was}\` is now \`${now}\`.`)
        }
      } finally {
        delete Bun.env[was]
        if (kept === undefined) delete Bun.env[now]
        else Bun.env[now] = kept
      }
      expect(() => loadConfig({})).not.toThrow()
    },
  )

  test('is told to `upgrade check`, which reads the rest of the config', async () => {
    const root = site("export default { siteName: 'Riverside', mergeWithoutApproval: true }\n")
    expect(loadSiteConfig(root)).rejects.toThrow(
      '`mergeWithoutApproval` is now `publishWithoutApproval`.',
    )
    const told: unknown[] = []
    const config = await loadSiteConfig(root, { stops: ({ renamed }) => told.push(...renamed) })
    expect(told).toEqual([{ was: 'mergeWithoutApproval', now: 'publishWithoutApproval' }])
    expect(config).toMatchObject({ siteName: 'Riverside', publishWithoutApproval: true })
  })
})

describe('`crombolo upgrade check`, before the upgrade', () => {
  let here: LocalSite
  const check = () => {
    const said = cli(here, ['upgrade', 'check', '-o', 'json'], { CROMBOLO_WORKSPACES: 'true' })
    return { code: said.code, answer: JSON.parse(said.out) as Record<string, unknown> }
  }
  const configured = (config: string) =>
    writeFileSync(join(here.dir, 'crombolo.config.ts'), `export default ${config}\n`)

  beforeAll(() => {
    here = localSite('published-names-cli')
    const synced = cli(here, ['types', 'sync'], { CROMBOLO_WORKSPACES: 'true' })
    expect(synced.code, synced.err).toBe(0)
  }, 60_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('names a setting by its name before and blocks on it, whatever its value', () => {
    configured('{ mergeWithoutApproval: false }')
    const { code, answer } = check()
    expect(code).not.toBe(0)
    expect(answer).toMatchObject({
      blocking: true,
      renamedSettings: [{ was: 'mergeWithoutApproval', now: 'publishWithoutApproval' }],
    })
    configured('{ publishWithoutApproval: false }')
    expect(check()).toMatchObject({ code: 0, answer: { blocking: false, renamedSettings: [] } })
  }, 60_000)

  test('names each webhook the upgrade moves, which blocks nothing', async () => {
    await withSiteDb(here, async (db) => {
      await new WebhookRepository(db).save({
        key: '33333333-0000-4000-8000-000000000165',
        name: 'Search',
        description: null,
        url: 'https://a.example/hook',
        enabled: true,
        events: [],
        contentTypeKeys: [],
        workflows: [],
        payload: 'crombolo',
        headerReferences: {},
        sealedHeaders: null,
      } as never)
      await db.q
        .updateTable('webhook')
        .set({ events: JSON.stringify(['Crombolo.WorkspaceMerged']) })
        .execute()
    })
    expect(check()).toMatchObject({
      code: 0,
      answer: {
        blocking: false,
        webhookEvents: [
          {
            webhook: 'Search',
            was: 'Crombolo.WorkspaceMerged',
            now: 'Crombolo.WorkspacePublished',
          },
        ],
      },
    })
  }, 60_000)
})

describe(`a site asked by a name from before (${dialectUnderTest})`, () => {
  const api = `${BACKOFFICE}/crombolo/api`
  const SITE: Partial<CromboloConfig> = {
    workspaces: true,
    remote: {
      enabled: true,
      environment: 'production',
      protected: false,
      approvals: false,
      maxUploadBytes: 16 * 1024 ** 2,
      access: 'all',
    },
  }

  test('answers 410 with the name of now and changes nothing, on both of its APIs', async () => {
    const h = await signedInServer({ config: SITE })
    servers.push(h)
    const made = (await (await h.post(`${api}/workspaces`, { name: 'Spring' })).json()) as {
      key: string
    }
    const asked: Array<[method: string, path: string, now: string]> = [
      ['GET', `workspaces/${made.key}/merge`, `workspaces/${made.key}/publish`],
      ['POST', `workspaces/${made.key}/merge`, `workspaces/${made.key}/publish`],
      ['POST', 'workspaces/merge', 'workspaces/publish'],
      ['POST', 'publishing/merge', 'publishing/workspace'],
      ['GET', `comments/merged?page=${made.key}`, 'comments/published'],
    ]
    const environment = `${REMOTE_API_PATH}/environments/production`
    for (const [method, path, now] of asked) {
      const init = {
        method,
        headers: { 'content-type': 'application/json' },
        ...(method === 'POST' ? { body: '{}' } : {}),
      }
      const answers = [
        await h.call(`${api}/${path}`, init),
        await h.call(`${environment}/${path}`, init),
      ]
      for (const answer of answers) {
        expect([answer.status, path]).toEqual([410, path])
        expect(await answer.text()).toContain(now)
      }
    }
    const view = await h.json<Record<string, unknown>>(`${api}/workspaces/${made.key}`)
    expect(view).toMatchObject({ state: 'open', publishedAt: null, mayPublish: true })
    expect(Object.keys(view).filter((name) => /merg/i.test(name))).toEqual([])
  })

  test('refuses the old route as strictly as the new: without the site area, no name is said', async () => {
    const h = await signedInServer({ config: SITE })
    servers.push(h)
    const translator = await signInAsGroup(h, 'translator')
    const statuses = async (word: string) =>
      (await translator.post(`${api}/workspaces/${PAGE}/${word}`, {})).status
    expect([403, 404, 410]).toContain(await statuses('merge'))
    expect([403, 404]).toContain(await statuses('publish'))
  })

  test('says in its discovery that it publishes', async () => {
    const h = await signedInServer({ config: SITE })
    servers.push(h)
    const discovery = await h.json<{ capabilities: string[] }>(REMOTE_DISCOVERY_PATH)
    expect(discovery.capabilities).toContain('workspace-publish')
    expect(discovery.capabilities).not.toContain('workspace-merge')
  })
})
