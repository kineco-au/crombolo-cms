/**
 * Story 405: user groups defined outside the site. Only the API clients `groups.managedBy`
 * names create, change or delete a group; a start node naming an item not here waits,
 * giving no start in that tree until the item arrives; the back office shows groups
 * read-only; and a bundle carrying a group's definition is refused.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, UserGroupRepository, UserRepository } from '@crombolo/data'
import {
  type CromboloConfig,
  exportUsers,
  loadConfig,
  REMOTE_API_PATH,
  syncSchemaDirectory,
} from '@crombolo/server'
import {
  applyGroupsManaged,
  GROUPS_HIDDEN,
  OPEN_GROUP_IN_DIRECTORY,
} from '../packages/backoffice-host/plugin/users-managed.js'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const DIRECTORY = { id: 'crombolo-back-office-directory', secret: 'a-directory-secret-1' }
const AT = 'https://people.example.test/groups/{alias}'
const PLUGIN = `${BACKOFFICE}/crombolo/api/users-managed`
const DEFINED_OUTSIDE = {
  title: 'Managed outside this site',
  detail: "This site's user groups are defined outside it: create, change or remove them there.",
  operationStatus: 'DefinedOutside',
}

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

async function site(config: Partial<CromboloConfig> = {}) {
  const h = await signedInServer({
    eachPublished: true,
    config: {
      apiClient: DIRECTORY,
      groups: { managedBy: [DIRECTORY.id], managedAt: AT },
      ...config,
    },
  })
  open.push(h)
  return { h, directory: await asClient(h, DIRECTORY.id, DIRECTORY.secret) }
}

/** Requests as an API client, signed in with its credentials. */
async function asClient(h: Harness, id: string, secret: string) {
  const granted = await h.server.fetch(
    new Request(`${ORIGIN}${V1}/security/back-office/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: id,
        client_secret: secret,
      }).toString(),
    }),
  )
  const { access_token } = (await granted.json()) as { access_token: string }
  return (method: string, path: string, body?: unknown) =>
    h.server.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${access_token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    )
}

const group = (alias: string, start: string | null, permissions: unknown[] = []) => ({
  name: alias,
  alias,
  sections: ['Umb.Section.Content'],
  languages: [],
  hasAccessToAllLanguages: true,
  documentRootAccess: start === null,
  documentStartNode: start ? { id: start } : null,
  mediaRootAccess: false,
  mediaStartNode: null,
  elementRootAccess: false,
  elementStartNode: null,
  fallbackPermissions: ['Umb.Document.Read'],
  permissions,
})

describe('the setting', () => {
  test('is read from the environment, and a bad one in the config file is refused', () => {
    const before = {
      by: process.env.CROMBOLO_GROUPS_MANAGED_BY,
      at: process.env.CROMBOLO_GROUPS_MANAGED_AT,
    }
    try {
      process.env.CROMBOLO_GROUPS_MANAGED_BY = ' a-client , b-client ,'
      process.env.CROMBOLO_GROUPS_MANAGED_AT = 'https://dir.example/{alias}'
      expect(loadConfig({}).groups).toEqual({
        managedBy: ['a-client', 'b-client'],
        managedAt: 'https://dir.example/{alias}',
      })
    } finally {
      process.env.CROMBOLO_GROUPS_MANAGED_BY = before.by ?? ''
      process.env.CROMBOLO_GROUPS_MANAGED_AT = before.at ?? ''
    }
    expect(() => loadConfig({ groups: { managedBy: [''] } })).toThrow('groups.managedBy')
    expect(() => loadConfig({ groups: { managedBy: [], managedAt: 'ftp://x' } })).toThrow(
      'groups.managedAt',
    )
  })
})

describe(`user groups defined outside the site (${dialectUnderTest})`, () => {
  test('only the directory creates, changes and deletes a group', async () => {
    const { h, directory } = await site()
    const refused = await h.post(`${V1}/user-group`, group('locals', null))
    expect(refused.status).toBe(403)
    // Story 552: the same words as a locked site's.
    expect(await refused.json()).toMatchObject(DEFINED_OUTSIDE)
    const made = await directory('POST', `${V1}/user-group`, group('shared-one', null))
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    expect((await h.put(`${V1}/user-group/${key}`, group('shared-one', null))).status).toBe(403)
    expect(
      (
        await directory('PUT', `${V1}/user-group/${key}`, {
          ...group('shared-one', null),
          name: 'One',
        })
      ).status,
    ).toBe(200)
    expect((await h.call(`${V1}/user-group/${key}`, { method: 'DELETE' })).status).toBe(403)
    expect((await directory('DELETE', `${V1}/user-group/${key}`)).status).toBe(200)
  }, 30_000)

  test('a start node not here yet waits, giving no start, and applies when its item arrives', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'groups-managed-site-'))
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/contentPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'\n\nexport const contentPage = pageType({ name: 'Page', allowAtRoot: true })\n`,
    })
    const { h, directory } = await site({
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
    })
    const page = crypto.randomUUID()
    const made = await directory(
      'POST',
      `${V1}/user-group`,
      group('arriving', page, [
        {
          $type: 'DocumentPermissionPresentationModel',
          document: { id: page },
          verbs: ['Umb.Document.Read'],
        },
      ]),
    )
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    expect(
      await h.json<{ href: string | null; waiting: string[] }>(`${PLUGIN}?group=${key}`),
    ).toEqual({
      href: 'https://people.example.test/groups/arriving',
      waiting: ['document'],
    })
    const users = new UserRepository(h.server.db)
    const access = async () => (await users.access(0, [key])).groupStartNodes.document.flat()
    expect(await access()).toEqual([])

    const types = new ContentTypeRepository(h.server.db)
    const typeKey = (await types.all()).find((t) => t.allowedAsRoot && !t.isElement)?.key as string
    expect(typeKey).toBeDefined()
    const created = await h.post(`${V1}/document`, {
      id: page,
      documentType: { id: typeKey },
      template: null,
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Arrived' }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    expect(await h.json<{ waiting: string[] }>(`${PLUGIN}?group=${key}`)).toMatchObject({
      waiting: [],
    })
    expect(await access()).toContain(page)
    const stored = await new UserGroupRepository(h.server.db).byKey(key)
    expect(stored?.granular.some((g) => g.key === page)).toBe(true)
    rmSync(root, { recursive: true, force: true })
  }, 30_000)

  test('the back office is told, and a users file is refused (story 479)', async () => {
    const { h } = await site()
    expect(await h.json<unknown>(PLUGIN)).toMatchObject({
      groupsManaged: true,
      groupsLinked: true,
    })
    const root = mkdtempSync(join(process.cwd(), 'output', 'groups-managed-bundle-'))
    try {
      await expect(
        exportUsers(h.server.db, h.server.config, {
          out: join(root, 'users.tgz'),
          passphrase: 'a long enough passphrase',
        }),
      ).rejects.toThrow('defined outside')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }, 60_000)

  test('without the setting, groups are the site’s as before', async () => {
    const { h } = await site({ groups: { managedBy: [] } })
    expect((await h.post(`${V1}/user-group`, group('locals', null))).status).toBe(201)
    expect(await h.json<unknown>(PLUGIN)).toMatchObject({ groupsManaged: false })
    const missing = await h.post(`${V1}/user-group`, group('nowhere', crypto.randomUUID()))
    expect(missing.status).toBe(404)
  }, 30_000)
})

describe(`on a locked site (story 552, ${dialectUnderTest})`, () => {
  const LOCKED = {
    contentEditing: 'locked' as const,
    contentEditedAt: 'https://edit.example.test/crombolo',
    remote: {
      enabled: true,
      environment: 'production',
      protected: false,
      approvals: false,
      maxUploadBytes: 1024 ** 2,
      access: 'all' as const,
    },
  }
  const DESK = `import { userGroup } from '@crombolo/crombolo/schema'

export const desk = userGroup({ name: 'Desk', sections: ['site'] })
`
  const refusedAsManaged = async (response: Response, what: string) => {
    expect(response.status, what).toBe(403)
    expect(await response.json(), what).toMatchObject(DEFINED_OUTSIDE)
  }

  test('the directory creates, changes and deletes a group, start nodes and page permissions too, writing no file', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'groups-managed-locked-'))
    try {
      writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, 'schema/user-groups/desk.ts': DESK })
      const { h, directory } = await site({
        ...LOCKED,
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        schemaWritable: true,
      } as Partial<CromboloConfig>)
      const page = crypto.randomUUID()
      const made = await directory(
        'POST',
        `${V1}/user-group`,
        group('shared-one', page, [
          {
            $type: 'DocumentPermissionPresentationModel',
            document: { id: page },
            verbs: ['Umb.Document.Read'],
          },
        ]),
      )
      expect(made.status, await made.clone().text()).toBe(201)
      const key = made.headers.get('umb-generated-resource') as string
      const groups = new UserGroupRepository(h.server.db)
      const stored = await groups.byKey(key)
      expect(stored?.startNodes.document.key).toBe(page)
      expect(stored?.granular.some((g) => g.key === page)).toBe(true)
      const changed = await directory('PUT', `${V1}/user-group/${key}`, {
        ...group('shared-one', null),
        name: 'One',
      })
      expect(changed.status, await changed.clone().text()).toBe(200)
      expect((await groups.byKey(key))?.startNodes.document.root).toBe(true)

      // A group with a file is the directory's all the same: made, saved and deleted, its file untouched.
      const deskMade = await directory('POST', `${V1}/user-group`, group('desk', null))
      expect(deskMade.status, await deskMade.clone().text()).toBe(201)
      const desk = deskMade.headers.get('umb-generated-resource') as string
      const saved = await directory('PUT', `${V1}/user-group/${desk}`, {
        ...group('desk', null),
        name: 'Desk team',
      })
      expect(saved.status, await saved.clone().text()).toBe(200)
      expect((await groups.byKey(desk))?.name).toBe('Desk team')
      expect((await directory('DELETE', `${V1}/user-group/${desk}`)).status).toBe(200)
      expect((await directory('DELETE', `${V1}/user-group/${key}`)).status).toBe(200)
      expect(readdirSync(join(root, 'schema', 'user-groups'))).toEqual(['desk.ts'])
      expect(readFileSync(join(root, 'schema', 'user-groups', 'desk.ts'), 'utf8')).toBe(DESK)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }, 30_000)

  test('an administrator and another API client are refused, in its words, here and at the remote', async () => {
    const { h, directory } = await site(LOCKED as Partial<CromboloConfig>)
    const made = await directory('POST', `${V1}/user-group`, group('shared-one', null))
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string

    const accounts = `${BACKOFFICE}/crombolo/api/service-accounts`
    const admin = await new UserGroupRepository(h.server.db).byAlias('admin')
    const account = await h.post(accounts, { name: 'Importer', groupKeys: [admin?.key] })
    expect(account.status, await account.clone().text()).toBe(201)
    const { key: accountKey } = (await account.json()) as { key: string }
    const client = (await (await h.post(`${accounts}/${accountKey}/clients`, {})).json()) as {
      clientId: string
      secret: string
    }
    const other = await asClient(h, client.clientId, client.secret)
    const administrator = (method: string, path: string, body?: unknown) =>
      h.call(path, {
        method,
        headers: { 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    for (const [who, as] of [
      ['administrator', administrator],
      ['other client', other],
    ] as const) {
      await refusedAsManaged(await as('POST', `${V1}/user-group`, group('locals', null)), who)
      await refusedAsManaged(
        await as('PUT', `${V1}/user-group/${key}`, { ...group('shared-one', null), name: 'X' }),
        who,
      )
      await refusedAsManaged(await as('DELETE', `${V1}/user-group/${key}`), who)
    }
    const remote = await h.call(
      `${REMOTE_API_PATH}/environments/production/user-groups/shared-one`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: 'none' }),
      },
    )
    expect(remote.status, await remote.clone().text()).toBe(403)
    expect(await new UserGroupRepository(h.server.db).byKey(key)).toMatchObject({
      name: 'shared-one',
    })
  }, 30_000)
})

describe(`group files where groups are defined outside (story 552, ${dialectUnderTest})`, () => {
  const DESK = `import { userGroup } from '@crombolo/crombolo/schema'

export const desk = userGroup({ name: 'Desk', sections: ['site'] })
`
  const withFile = async (config: Partial<CromboloConfig> = {}) => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'groups-managed-files-'))
    dirs.push(root)
    writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, 'schema/user-groups/desk.ts': DESK })
    const made = await site({
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      ...config,
    })
    // The file changed, so the sync applies rather than finding nothing new.
    const resync = () => {
      writeFiles(root, { 'schema/user-groups/desk.ts': DESK.replace("'Desk'", "'Desk desk'") })
      return syncSchemaDirectory(made.h.server.db, made.h.server.config, {
        nodeId: made.h.server.config.nodeId,
        revision: made.h.server.config.schemaRevision,
      })
    }
    const status = async () => {
      const ran = await made.h.post(`${V1}/health-check-group/Database/check`, {})
      expect(ran.status).toBe(200)
      return JSON.stringify(await ran.json())
    }
    return { ...made, resync, status, groups: new UserGroupRepository(made.h.server.db) }
  }
  const UNREAD = 'Group files in schema/user-groups/ are not read on this site'

  test('are not read at start or at a sync, and the status check says so', async () => {
    const { directory, resync, status, groups } = await withFile()
    expect(await groups.byAlias('desk')).toBeUndefined()
    const made = await directory('POST', `${V1}/user-group`, {
      ...group('desk', null),
      name: 'Desk team',
    })
    expect(made.status, await made.clone().text()).toBe(201)
    expect((await resync()).action).toBe('applied')
    expect((await groups.byAlias('desk'))?.name).toBe('Desk team')
    expect(await status()).toContain(UNREAD)
  }, 30_000)

  test('are read as before where groups are the site’s', async () => {
    const { resync, status, groups } = await withFile({ groups: { managedBy: [] } })
    const desk = await groups.byAlias('desk')
    expect(desk?.name).toBe('Desk')
    expect((await resync()).action).toBe('applied')
    expect((await groups.byAlias('desk'))?.name).toBe('Desk desk')
    expect(await status()).not.toContain(UNREAD)
  }, 30_000)
})

describe('User Groups where groups are defined outside', () => {
  test('hides what changes a group, and links each to where it is defined', () => {
    const excluded: string[] = []
    const registered: string[] = []
    const r = {
      exclude: (alias: string) => excluded.push(alias),
      register: (manifest: { alias: string }) => registered.push(manifest.alias),
    }
    expect(applyGroupsManaged(r, { groupsManaged: true, groupsLinked: true })).toBe(true)
    expect(excluded).toEqual(GROUPS_HIDDEN)
    expect(registered).toEqual([OPEN_GROUP_IN_DIRECTORY.alias])
    expect(applyGroupsManaged(r, { groupsManaged: false, groupsLinked: false })).toBe(false)
  })
})
