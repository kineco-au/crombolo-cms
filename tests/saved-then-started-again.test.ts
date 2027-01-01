/** Story 1229: a definition saved in Main, and that server started again, stops no other server. */

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { allSchemaStates, currentSchemaState, updateSchemaStateHash } from '@crombolo/data'
import {
  hashSchemaSet,
  type LoadedSchema,
  loadSchemaDirectory,
  newerByVersionAlone,
} from '@crombolo/schema'
import { type CromboloConfig, type ServerHandle, syncSchemaDirectory } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, resumed, V1 } from './support/harness.ts'
import { inWorkspace } from './support/in-main.ts'
import { writeFiles } from './support/schema-files.ts'
import { secondServer } from './support/second-server.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(180_000)

const API = `${BACKOFFICE}/crombolo/api`
const TYPE_FILE = 'components/content-types/contentPage.type.ts'

const plain = (alias: string) => ({
  alias,
  name: alias,
  icon: 'icon-user',
  allowedAsRoot: false,
  isElement: false,
  variesByCulture: false,
  variesBySegment: false,
  collection: null,
  properties: [],
  containers: [],
  compositions: [],
})

describe('files newer than the database by their version alone', () => {
  const language = { iso: 'en-US', name: 'English', default: true, mandatory: false }
  const setOf = (version: string, name = 'English') => ({
    version,
    contentTypes: [],
    dataTypes: [],
    languages: [{ ...language, name }],
  })
  const loaded: Partial<LoadedSchema> = {
    set: setOf('1.1.0'),
    hashAsWritten: 'by-an-earlier-release',
  }
  test.each([
    ['saved in Main, with its files’ version', '1.0.0', hashSchemaSet(setOf('1.1.0')), true],
    ['the same by the hash of an earlier release', '1.0.0', 'by-an-earlier-release', true],
    ['raised by hand and nothing else', '1.0.0', hashSchemaSet(setOf('1.0.0')), true],
    ['other definitions', '1.0.0', hashSchemaSet(setOf('1.0.0', 'British English')), false],
    ['never synced', '1.0.0', null, false],
    ['no newer', '1.1.0', hashSchemaSet(setOf('1.1.0')), false],
  ] as const)('%s', (_, version, hash, alone) => {
    expect(newerByVersionAlone(loaded as LoadedSchema, '0', { version, revision: '0', hash })).toBe(
      alone,
    )
    expect(newerByVersionAlone(loaded as LoadedSchema, '1', { version, revision: '0', hash })).toBe(
      false,
    )
  })
})

describe(`a definition saved, and its server started again (${dialectUnderTest}, story 1229)`, () => {
  let s: OperationsSite
  const others: ServerHandle[] = []
  const disks: string[] = []

  beforeEach(async () => {
    s = await operationsSite()
  })
  afterEach(async () => {
    for (const other of others.splice(0)) await other.close()
    for (const disk of disks.splice(0)) rmSync(disk, { recursive: true, force: true })
    await s.close()
  })

  const placed = (root: string): Partial<CromboloConfig> => ({
    siteDir: root,
    schemaDir: join(root, 'schema'),
    componentsDir: join(root, 'components'),
    componentsCacheDir: join(root, '.cache', 'components'),
    mediaDir: join(root, 'media'),
  })
  const copied = () => {
    const disk = `${s.root}-${disks.length + 2}`
    cpSync(s.root, disk, { recursive: true })
    disks.push(disk)
    return disk
  }
  const joined = async (nodeId: string, config: Partial<CromboloConfig> = {}) => {
    const server = await secondServer(s.h.server, {
      development: false,
      schemaWritable: true,
      nodeId,
      ...config,
    })
    others.push(server)
    return { server, h: resumed(server, s.h.cookie()) }
  }
  const send = async (h: Harness, method: string, path: string, body?: unknown) => {
    const answer = await h.call(path, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    expect(answer.status, answer.ok ? '' : await answer.clone().text()).toBeLessThan(300)
    return answer
  }
  const withField = async (h: Harness) => {
    const path = `${V1}/document-type/${s.pageType}`
    const now = (await (await send(h, 'GET', path)).json()) as {
      properties: Array<Record<string, unknown>>
    }
    const added = { id: crypto.randomUUID(), alias: 'summary', name: 'Summary', sortOrder: 9 }
    await send(h, 'PUT', path, {
      ...now,
      properties: [...now.properties, { ...now.properties[0], ...added }],
    })
  }
  const healthOf = async (server: ServerHandle) =>
    (await (await server.fetch(new Request(`${ORIGIN}/health`))).json()) as Record<string, unknown>
  /** It is up with the database, and takes a change of a page and of a type. */
  const goesOn = async ({ server, h }: { server: ServerHandle; h: Harness }) => {
    await server.poll()
    expect(await healthOf(server)).toMatchObject({ readOnly: false, content: { behind: false } })
    await send(h, 'POST', `${V1}/document`, s.body('document', 'Later'))
    await send(h, 'POST', `${V1}/member-type`, plain('later'))
  }
  const filesVersion = () =>
    /version: '([^']*)'/.exec(readFileSync(join(s.root, 'schema/schema.ts'), 'utf8'))?.[1]

  const KINDS: Record<string, { save: (h: Harness) => Promise<unknown>; raises?: boolean }> = {
    'a page type': { save: withField, raises: true },
    'a media type': {
      save: (h) => send(h, 'POST', `${V1}/media-type`, plain('leaflet')),
      raises: true,
    },
    'a member type': {
      save: (h) => send(h, 'POST', `${V1}/member-type`, plain('visitor')),
      raises: true,
    },
    'a data type': {
      save: (h) =>
        send(h, 'POST', `${V1}/data-type`, {
          name: 'Big Text',
          editorAlias: 'Umbraco.TextArea',
          editorUiAlias: 'Umb.PropertyEditorUi.TextArea',
          values: [],
          parent: null,
        }),
    },
    'a language': {
      save: (h) =>
        send(h, 'POST', `${V1}/language`, {
          name: 'Danish',
          isoCode: 'da-DK',
          isDefault: false,
          isMandatory: false,
          fallbackIsoCode: null,
        }),
    },
    'a workflow': {
      async save(h) {
        const page = await send(h, 'POST', `${V1}/document`, s.body('document', 'Covered'))
        const stage = { alias: 'edit', name: 'Edit', approvers: ['editor'], next: [] }
        await send(h, 'PUT', `${API}/approvals/workflows/signOff`, {
          workflow: {
            alias: 'signOff',
            name: 'Sign off',
            // One page alone, as those made after it are not to be covered.
            appliesTo: {
              branches: [page.headers.get('umb-generated-resource')],
              contentTypes: [],
            },
            onChange: 'restart',
            stages: [{ ...stage, position: { x: 0, y: 0 } }],
          },
        })
      },
    },
    'a page type put in a folder, after another save': {
      async save(h) {
        await send(h, 'POST', `${V1}/member-type`, plain('visitor'))
        await send(h, 'POST', `${API}/types/tree-move`, { alias: 'contentPage', folder: 'Shop' })
      },
      raises: true,
    },
  }
  for (const [kind, { save, raises }] of Object.entries(KINDS))
    test(`${kind}: the one beside it takes changes still`, async () => {
      const beside = await joined('beside')
      const saver = await joined('saver')
      const was = filesVersion()
      await save(saver.h)
      if (raises) expect(filesVersion()).not.toBe(was)
      await saver.server.close()
      others.splice(others.indexOf(saver.server), 1)
      const again = await joined('saver')
      await goesOn(beside)
      await again.server.poll()
      expect(await healthOf(again.server)).toMatchObject({ readOnly: false })
    })

  test('one with a disk of its own takes changes still', async () => {
    const disk = copied()
    const beside = await joined('beside', placed(disk))
    const saver = await joined('saver')
    await withField(saver.h)
    await joined('saver-again')
    await beside.server.poll()
    await goesOn(beside)
    expect(readFileSync(join(disk, TYPE_FILE), 'utf8')).toContain('summary')
  })

  test('newer files deployed after a save still need a restart', async () => {
    const beside = await joined('beside')
    const late = await s.opened('Late')
    await withField(s.h)
    const disk = copied()
    const type = readFileSync(join(disk, TYPE_FILE), 'utf8')
    writeFiles(disk, {
      'schema/schema.ts': readFileSync(join(disk, 'schema/schema.ts'), 'utf8').replace(
        /version: '[^']*'/,
        "version: '9.0.0'",
      ),
      [TYPE_FILE]: type.replace("name: 'Title'", "name: 'Heading'"),
    })
    const { config } = s.h.server
    const report = await syncSchemaDirectory(
      s.db,
      { ...config, ...placed(disk) },
      { nodeId: 'deployed', revision: config.schemaRevision },
    )
    expect(report.action).toBe('applied')
    await beside.server.poll()
    expect(await healthOf(beside.server)).toMatchObject({ restart: true })
    const there = inWorkspace(beside.h, late)
    const save = await there.post(`${V1}/document`, s.body('document', 'Late'))
    expect(save.status).toBe(409)
    expect(existsSync(join(s.root, TYPE_FILE))).toBe(true)
  })

  test('the state a release before left beside such a save is told the same way', async () => {
    const beside = await joined('beside')
    const { version: was } = await currentSchemaState(s.db)
    await withField(s.h)
    // As 0.117.0 and before kept it: the version from before, the definitions with their files'.
    await s.db.q
      .updateTable('schema_state')
      .set({ version: was })
      .where('id', '=', (await currentSchemaState(s.db)).id)
      .execute()
    const { set } = loadSchemaDirectory(join(s.root, 'schema'), {
      componentsDir: join(s.root, 'components'),
    })
    const { id, version } = await currentSchemaState(s.db)
    expect(version).not.toBe(set.version)
    await updateSchemaStateHash(s.db, id, hashSchemaSet(set))
    await joined('upgraded')
    expect((await allSchemaStates(s.db)).at(-1)).toMatchObject({ version: set.version })
    await goesOn(beside)
  })
})
