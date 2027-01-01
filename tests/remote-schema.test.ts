/**
 * Story 374: a site's schema files through the remote protocol, read by path
 * and changed by the definition, applied at once, and refused, changing
 * nothing, where the site has moved on. Types are code (stories 520 and 527),
 * so only what `schema/` keeps travels this way.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import {
  REMOTE_API_PATH,
  REMOTE_DISCOVERY_PATH,
  type RemoteSettings,
  schemaFileHash,
} from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, ORIGIN, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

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

/** A member type, `schema/member-types/<alias>.type.ts`, named as given (story 708: no longer a webhook). */
const hook = (alias: string, name: string) =>
  `import { memberType } from '@crombolo/crombolo/schema'\n\nexport const ${alias} = memberType({\n  name: '${name}',\n})\n`
const POSTER = 'member-types/poster.type.ts'
const DIAGRAM = 'member-types/diagram.type.ts'
const POSTER_URL = 'Poster partner'
const DIAGRAM_URL = 'Diagram partner'

async function site(
  options: { writable?: boolean; remote?: Partial<RemoteSettings> } = {},
): Promise<{ h: Harness; schemaDir: string }> {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const schemaDir = mkdtempSync(join(process.cwd(), 'output', 'remote-schema-'))
  dirs.push(schemaDir)
  mkdirSync(join(schemaDir, 'member-types'), { recursive: true })
  writeFileSync(join(schemaDir, 'schema.ts'), SCHEMA_TS)
  writeFileSync(join(schemaDir, POSTER), hook('poster', POSTER_URL))
  const h = await signedInServer({
    config: {
      schemaDir,
      schemaWritable: options.writable ?? true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        ...options.remote,
      },
    },
  })
  open.push(h)
  return { h, schemaDir }
}

const api = (client: Harness, path: string, init: RequestInit = {}) =>
  client.server.fetch(
    new Request(`${ORIGIN}${REMOTE_API_PATH}/${path}`, {
      ...init,
      headers: { cookie: client.cookie(), ...(init.headers as Record<string, string>) },
    }),
  )
const read = (client: Harness) => api(client, 'environments/production/schema')
const edit = (client: Harness, body: unknown) =>
  api(client, 'environments/production/schema/edits', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
const hasHook = async (h: Harness, name: string) =>
  JSON.stringify(await h.json(`${V1}/tree/member-type/root?skip=0&take=100`)).includes(name)

describe(`a site's schema through the remote protocol (${dialectUnderTest})`, () => {
  test('reads as its files by path, with its version, and discovery offers both', async () => {
    const { h } = await site()
    const discovery = (await (
      await h.server.fetch(new Request(`${ORIGIN}${REMOTE_DISCOVERY_PATH}`))
    ).json()) as { capabilities: string[] }
    expect(discovery.capabilities).toContain('schema-files')
    expect(discovery.capabilities).toContain('schema-edit')
    const response = await read(h)
    expect(response.status).toBe(200)
    const body = (await response.json()) as { version: string; files: Record<string, string> }
    expect(body.version).toBe('1.0.0')
    expect(body.files[POSTER]).toBe(hook('poster', POSTER_URL))
    expect(Object.keys(body.files)).toContain('schema.ts')
  }, 30_000)

  test('an edit adds and removes a definition at once, raising the version and audited', async () => {
    const { h, schemaDir } = await site()
    const dry = await edit(h, {
      edits: { [DIAGRAM]: hook('diagram', DIAGRAM_URL) },
      base: { [DIAGRAM]: null },
      dryRun: true,
    })
    expect(dry.status).toBe(200)
    expect(await dry.json()).toMatchObject({ changed: false, version: '1.1.0' })
    expect(existsSync(join(schemaDir, DIAGRAM))).toBe(false)

    const added = await edit(h, {
      edits: { [DIAGRAM]: hook('diagram', DIAGRAM_URL) },
      base: { [DIAGRAM]: null },
    })
    expect(added.status).toBe(200)
    // The site watches its files, and may have applied this one before the edit gets to.
    expect(await added.json()).toMatchObject({
      changed: true,
      action: expect.stringMatching(/^(applied|skipped-same)$/),
      version: '1.1.0',
    })
    expect(readFileSync(join(schemaDir, DIAGRAM), 'utf8')).toBe(hook('diagram', DIAGRAM_URL))
    expect(readFileSync(join(schemaDir, 'schema.ts'), 'utf8')).toContain('1.1.0')
    expect(await hasHook(h, DIAGRAM_URL)).toBe(true)

    const removed = await edit(h, {
      edits: { [DIAGRAM]: null },
      base: { [DIAGRAM]: schemaFileHash(hook('diagram', DIAGRAM_URL)) },
    })
    expect(removed.status).toBe(200)
    expect(existsSync(join(schemaDir, DIAGRAM))).toBe(false)

    const again = await edit(h, { edits: { [DIAGRAM]: null } })
    expect(await again.json()).toMatchObject({ changed: false })

    const audit = await h.server.db.q
      .selectFrom('audit_entry')
      .select(['action', 'detail'])
      .where('entity_type', '=', 'Schema')
      .execute()
    expect(audit.map((row) => row.detail)).toEqual([
      `from the command line: wrote ${DIAGRAM}`,
      `from the command line: removed ${DIAGRAM}`,
    ])
  }, 30_000)

  test('refused, changing nothing, where a file has moved on from its base', async () => {
    const { h, schemaDir } = await site()
    const response = await edit(h, {
      edits: { [POSTER]: hook('poster', 'Big partner') },
      base: { [POSTER]: schemaFileHash(hook('poster', 'Other partner')) },
    })
    expect(response.status).toBe(409)
    const problem = (await response.json()) as { code: string; items: string[] }
    expect(problem.code).toBe('changed-here')
    expect(problem.items).toEqual([`${POSTER}: changed here`])
    expect(readFileSync(join(schemaDir, POSTER), 'utf8')).toBe(hook('poster', POSTER_URL))
  }, 30_000)

  test('refused where the files have problems or are not schema files', async () => {
    const { h } = await site()
    const broken = await edit(h, {
      edits: {
        'user-groups/broken.ts':
          "import { userGroup } from '@crombolo/crombolo/schema'\n\nexport const broken = userGroup({\n",
      },
    })
    expect(broken.status).toBe(400)
    expect(((await broken.json()) as { code: string }).code).toBe('problems')
    const outside = await edit(h, { edits: { 'migrations/001.ts': 'export {}' } })
    expect(outside.status).toBe(409)
    const malformed = await edit(h, { edits: { [DIAGRAM]: 42 } })
    expect(malformed.status).toBe(400)
    const keep = await edit(h, { edits: { 'schema.ts': null } })
    expect(keep.status).toBe(400)
  }, 30_000)

  test('a type is code, not a schema file, and is refused', async () => {
    const { h, schemaDir } = await site()
    const mediaType =
      "import { mediaType } from '@crombolo/crombolo/schema'\n\nexport const poster = mediaType({ name: 'Poster' })\n"
    for (const path of ['media-types/poster.type.ts', 'components/media-types/poster.type.ts']) {
      const refused = await edit(h, { edits: { [path]: mediaType } })
      expect(refused.status, path).toBe(409)
      expect(existsSync(join(schemaDir, path)), path).toBe(false)
    }
    expect(await new ContentTypeRepository(h.server.db, { kind: 'media' }).byAlias('poster')).toBe(
      undefined,
    )
  }, 30_000)

  test('refused where the schema changes only with a deploy', async () => {
    const { h } = await site({ writable: false })
    expect((await read(h)).status).toBe(200)
    const response = await edit(h, { edits: { [DIAGRAM]: hook('diagram', DIAGRAM_URL) } })
    expect(response.status).toBe(409)
    expect(((await response.json()) as { code: string }).code).toBe('not-writable')
  }, 30_000)

  test('reading needs the read level, and changing the content level and ApplyStructure', async () => {
    const atRead = await site({ remote: { access: 'read' } })
    expect((await read(atRead.h)).status).toBe(200)
    const refused = await edit(atRead.h, { edits: {} })
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { code: string }).code).toBe('access-level')

    const { h } = await site({ remote: { access: 'content' } })
    const created = await h.post(`${V1}/user-group`, {
      name: 'Pushers',
      alias: 'pushers',
      sections: ['Umb.Section.Content'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: true,
      documentStartNode: null,
      mediaRootAccess: true,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: ['Crombolo.Remote.Pull', 'Crombolo.Remote.Push'],
      permissions: [],
    })
    expect(created.status).toBe(201)
    const pusher = await signInAsGroup(h, 'pushers')
    expect((await read(pusher)).status).toBe(200)
    const forbidden = await edit(pusher, { edits: {} })
    expect(forbidden.status).toBe(403)
    expect(((await forbidden.json()) as { code: string }).code).toBe('forbidden-structure')
    const writer = await signInAsGroup(h, 'writer')
    expect((await read(writer)).status).toBe(403)
    expect((await edit(h, { edits: {} })).status).toBe(200)
  }, 30_000)

  test('story 1255: an edit the groups stop is refused in words, by a dry run too, and leaves every file as it was', async () => {
    const { h, schemaDir } = await site()
    const add = await edit(h, { edits: { [DIAGRAM]: hook('diagram', DIAGRAM_URL) } })
    expect(add.status).toBe(200)
    const groups = await h.json<{ items: { id: string; alias: string }[] }>(
      `${V1}/user-group?take=100`,
    )
    const writer = groups.items.find((group) => group.alias === 'writer')?.id
    const gone = await h.call(`${V1}/user-group`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userGroupIds: [{ id: writer }] }),
    })
    expect(gone.status, await gone.clone().text()).toBe(200)
    const files = async () => ((await (await read(h)).json()) as { files: unknown }).files
    const before = await files()
    const OWNED = 'user-groups/owned.ts'
    const edits = {
      [OWNED]: `import { userGroup, writer } from '@crombolo/crombolo/schema'\n\nexport const owned = userGroup({\n  name: 'Owned',\n  sections: ['site'],\n  permissions: ['Umb.Document.Read'],\n  languages: 'all',\n  get owners() {\n    return [writer]\n  },\n})\n`,
      [POSTER]: hook('poster', 'Changed partner'),
      [DIAGRAM]: null,
    }
    const tried = await edit(h, { edits, dryRun: true })
    expect(tried.status).toBe(409)
    expect(await tried.text()).toContain('names an owner the site does not have: writer')
    const answer = await edit(h, { edits })
    const said = await answer.text()
    expect(await files()).toEqual(before)
    expect(existsSync(join(schemaDir, OWNED))).toBe(false)
    expect(answer.status, said).toBe(409)
    expect(said).toContain('names an owner the site does not have: writer')
    expect(await hasHook(h, 'Changed partner')).toBe(false)
    expect(await hasHook(h, DIAGRAM_URL)).toBe(true)
  }, 30_000)

  test("story 482: a new or altered user group is an administrator's to bring, signed in", async () => {
    const { h, schemaDir } = await site({ remote: { access: 'content' } })
    const created = await h.post(`${V1}/user-group`, {
      name: 'Structurers',
      alias: 'structurers',
      sections: ['Umb.Section.Content'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: true,
      documentStartNode: null,
      mediaRootAccess: true,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: [
        'Crombolo.Remote.Pull',
        'Crombolo.Remote.Push',
        'Crombolo.Remote.ApplyTypes',
      ],
      permissions: [],
    })
    expect(created.status).toBe(201)
    const person = await signInAsGroup(h, 'structurers')
    const GROUP = 'user-groups/structurers.ts'
    const widened = `import { userGroup } from '@crombolo/crombolo/schema'\n\nexport const structurers = userGroup({\n  name: 'Structurers',\n  sections: ['site', 'users', 'settings'],\n  permissions: ['Crombolo.Remote.InstallCode'],\n})\n`

    for (const path of [GROUP, `schema/${GROUP}`, 'User-Groups/structurers.ts']) {
      const refused = await edit(person, { edits: { [path]: widened } })
      expect(refused.status, path).toBe(403)
      const body = (await refused.json()) as { code: string; items: string[] }
      expect(body.code, path).toBe('groups-need-administrator')
      expect(body.items, path).toEqual([path])
    }
    const groups = new UserGroupRepository(h.server.db)
    expect((await groups.byAlias('structurers'))?.permissions).not.toContain(
      'Crombolo.Remote.InstallCode',
    )
    // The rest of the schema is still theirs to change.
    expect(
      (await edit(person, { edits: { [DIAGRAM]: hook('diagram', DIAGRAM_URL) } })).status,
    ).toBe(200)

    // An administrator brings it; then the same file again is no change to a group.
    const brought = await edit(h, { edits: { [GROUP]: widened } })
    expect(brought.status, await brought.clone().text()).toBe(200)
    expect(readFileSync(join(schemaDir, GROUP), 'utf8')).toBe(widened)
    const same = await edit(person, { edits: { [GROUP]: widened }, dryRun: true })
    expect(((await same.json()) as { code?: string }).code).not.toBe('groups-need-administrator')
    // Removing a file leaves the group, so it is not held to this.
    const removed = await edit(person, { edits: { [GROUP]: null }, dryRun: true })
    expect(((await removed.json()) as { code?: string }).code).not.toBe('groups-need-administrator')
  }, 30_000)
})

describe(`member types and workflows set by an administrator (${dialectUnderTest})`, () => {
  const set = (client: Harness, body: unknown) =>
    api(client, 'environments/production/definitions/edits', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const body = { edits: { [`schema/${DIAGRAM}`]: hook('diagram', DIAGRAM_URL) } }
  const offered = async (h: Harness) =>
    (
      (await (await h.server.fetch(new Request(`${ORIGIN}${REMOTE_DISCOVERY_PATH}`))).json()) as {
        capabilities: string[]
      }
    ).capabilities

  test('a site that takes them from its own code says so, and keeps what it has', async () => {
    const { h, schemaDir } = await site({ writable: false })
    const refused = await set(h, body)
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({
      code: 'not-writable',
      title:
        "Member types can't be changed here, as this site's code sets them. Change them in schema/member-types/ then restart the server.",
    })
    expect(existsSync(join(schemaDir, DIAGRAM))).toBe(false)
  }, 30_000)

  test('a site only read from offers neither, and refuses both', async () => {
    const { h, schemaDir } = await site({ remote: { access: 'read' } })
    const capabilities = await offered(h)
    expect(capabilities).not.toContain('member-type-edits')
    expect(capabilities).not.toContain('workflow-edits')
    expect((await set(h, body)).status).toBe(403)
    expect(existsSync(join(schemaDir, DIAGRAM))).toBe(false)
  }, 30_000)

  test('nobody else reads or changes them', async () => {
    const { h, schemaDir } = await site()
    const editor = await signInAsGroup(h, 'editor')
    open.push(editor)
    expect((await set(editor, body)).status).toBe(403)
    expect((await api(editor, 'environments/production/definitions')).status).toBe(403)
    expect(existsSync(join(schemaDir, DIAGRAM))).toBe(false)
    expect((await set(h, body)).status).toBe(200)
    expect(existsSync(join(schemaDir, DIAGRAM))).toBe(true)
  }, 30_000)
})
