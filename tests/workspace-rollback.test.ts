/**
 * Story 691: a covered page or Library item is rolled back through a workspace. Main refuses
 * it as any covered change; the same rollback in a workspace is its newest version, Main's
 * versions and the workspace's own listed together, what it rolls back shown with the fields
 * Main changed since; Main is untouched until a merge, where Main's later change is a conflict.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SYSTEM_CONTENT_TYPE_KEYS } from '@crombolo/core'
import { ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  ASKS_MAIN,
  BACKOFFICE,
  type Harness,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const PLUGIN = `${BACKOFFICE}/crombolo/api`
const WORKSPACES = `${PLUGIN}/workspaces`
const HISTORY = `${PLUGIN}/history/content`
const OVERRIDE = {
  'crombolo-without-approval': 'true',
  'crombolo-without-approval-reason': 'setting up',
}

const POLICY = `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const policy = pageType({
  name: 'Policy',
  allowAtRoot: true,
  properties: { body: { type: textarea, name: 'Body' } },
})
`

const NOTE = `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const note = pageType({
  name: 'Note',
  allowAtRoot: true,
  properties: { body: { type: textarea, name: 'Body' } },
})
`

const SIGN_OFF = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const signOff = workflow({
  name: 'Sign-off',
  appliesTo: { contentTypes: [policy] },
  stages: [{ alias: 'review', approvers: ['admin'] }],
})
`

const BRAND = `import { workflow } from '@crombolo/crombolo/schema'

export const brand = workflow({
  name: 'Brand',
  appliesTo: { kinds: ['library'] },
  stages: [{ alias: 'review', approvers: ['admin'] }],
})
`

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

interface Problem {
  title?: string
  message?: string
  operationStatus?: string
}

interface Version {
  id: string
  kind: string
  where?: 'main' | 'workspace'
  draft: boolean
  rolledBackTo?: string
  date: string
}

interface Row {
  property: string
  name: string
  now: unknown
  atVersion: unknown
  changedInMain: boolean
}

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-rollback-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/workflows/signOff.ts': SIGN_OFF,
    'components/workflows/brand.ts': BRAND,
    'components/content-types/policy.type.ts': POLICY,
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/content-types/note.type.ts': NOTE,
    'components/content-types/note.tsx': 'export default () => <main />\n',
  })
  const admin = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      workspaces: true,
    },
  })
  open.push(admin)
  const editor = await signInAsGroup(admin, 'editor')
  open.push(editor)
  expect(await new UserGroupRepository(admin.server.db).byAlias('editor')).toBeDefined()
  const types = new ContentTypeRepository(admin.server.db)
  const typeOf = async (alias: string) => (await types.byAlias(alias))?.key as string
  const call = (
    who: Harness,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    who.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const inside = (workspace?: string): Record<string, string> =>
    workspace ? { 'crombolo-workspace': workspace } : {}
  const ok = async (answer: Response, status = 200) => {
    expect(answer.status, await answer.clone().text()).toBe(status)
    return answer
  }
  const values = (text: string) => [{ alias: 'body', culture: null, segment: null, value: text }]
  /** A page made in Main, an administrator going past the workflow where one covers it. */
  const page = async (type: 'policy' | 'note', name: string, text: string) => {
    const made = await ok(
      await call(
        admin,
        'POST',
        `${V1}/document`,
        {
          documentType: { id: await typeOf(type) },
          template: null,
          parent: null,
          values: values(text),
          variants: [{ culture: null, segment: null, name }],
        },
        OVERRIDE,
      ),
      201,
    )
    return made.headers.get('umb-generated-resource') as string
  }
  const save = async (key: string, name: string, text: string, workspace?: string) =>
    ok(
      await call(
        workspace ? editor : admin,
        'PUT',
        `${V1}/document/${key}`,
        {
          template: null,
          values: values(text),
          variants: [{ culture: null, segment: null, name }],
        },
        workspace ? inside(workspace) : OVERRIDE,
      ),
    )
  const opened = async (name: string) => {
    const made = await ok(await call(editor, 'POST', WORKSPACES, { name }), 201)
    return ((await made.json()) as { key: string }).key
  }
  const mainVersions = async (key: string) =>
    (
      await admin.json<{ items: Array<{ id: string; versionDate: string }> }>(
        `${V1}/document-version?documentId=${key}&skip=0&take=50`,
      )
    ).items
  const body = async (key: string, workspace?: string) =>
    (
      (await (
        await ok(
          await call(
            workspace ? editor : admin,
            'GET',
            `${V1}/document/${key}`,
            undefined,
            inside(workspace),
          ),
        )
      ).json()) as { values: Array<{ alias: string; value: unknown }> }
    ).values.find((v) => v.alias === 'body')?.value
  const history = async (key: string, workspace?: string) =>
    (
      (await (
        await ok(
          await call(editor, 'GET', `${HISTORY}/${key}/history`, undefined, inside(workspace)),
        )
      ).json()) as { versions: Version[] }
    ).versions
  const rollsBack = async (version: string, workspace?: string) =>
    (
      (await (
        await ok(
          await call(
            editor,
            'GET',
            `${HISTORY}/versions/${version}/rolls-back`,
            undefined,
            inside(workspace),
          ),
        )
      ).json()) as { rows: Row[] }
    ).rows
  const rollBack = (version: string, workspace?: string, who = editor) =>
    call(who, 'POST', `${HISTORY}/versions/${version}/rollback`, {}, inside(workspace))
  return {
    admin,
    editor,
    call,
    inside,
    ok,
    page,
    save,
    opened,
    mainVersions,
    body,
    history,
    rollsBack,
    rollBack,
  }
}

describe(`a covered item is rolled back through a workspace (${dialectUnderTest}, story 691)`, () => {
  test('Main refuses a covered page’s rollback; the same rollback in a workspace holds it, Main untouched', async () => {
    const s = await site()
    const key = await s.page('policy', 'Terms', 'first words')
    await s.save(key, 'Terms', 'second words')
    const first = (await s.mainVersions(key)).at(-1)
    const rollback = `${V1}/document-version/${first?.id}/rollback`
    for (const who of [s.admin, s.editor]) {
      const refused = await s.call(who, 'POST', rollback, undefined, { [ASKS_MAIN]: '1' })
      expect(refused.status).toBe(409)
      const problem = (await refused.json()) as Problem & { covered?: { workspaceOnly?: boolean } }
      expect(problem.operationStatus).toBe('Covered')
      // What the back office's covered prompt reads to open a workspace holding it.
      expect(problem.covered?.workspaceOnly).toBe(true)
    }
    const straight = `${HISTORY}/versions/${first?.id}/rollback`
    const asked = await s.call(s.editor, 'POST', straight, {}, { [ASKS_MAIN]: '1' })
    expect(asked.status).toBe(409)
    const space = await s.opened('Undo terms')
    await s.ok(await s.call(s.editor, 'POST', rollback, undefined, s.inside(space)))
    expect(await s.body(key, space)).toBe('first words')
    expect(await s.body(key)).toBe('second words')
    const changes = await s.editor.json<Array<{ key: string }> | { items: Array<{ key: string }> }>(
      `${WORKSPACES}/${space}/changes`,
    )
    const listed = Array.isArray(changes) ? changes : changes.items
    expect(listed.map((c) => c.key)).toContain(key)
  })

  test('in a workspace both histories are listed, what rolls back is shown, and a rollback is its newest version', async () => {
    aboutMain('1123')
    const s = await site()
    const key = await s.page('policy', 'Terms', 'one')
    const space = await s.opened('Terms')
    await s.save(key, 'Terms', 'mine', space)
    await s.save(key, 'Terms', 'mine again', space)
    await s.save(key, 'Terms', 'two')

    const before = await s.history(key, space)
    expect(before.map((v) => v.where)).toEqual(['main', 'workspace', 'workspace', 'main'])
    expect(before[1]?.draft).toBe(true)
    const [mainNow, , mineFirst, mainFirst] = before as [Version, Version, Version, Version]
    expect((await s.history(key)).every((v) => v.where === undefined)).toBe(true)

    // Main changed the body since its first version, and since the workspace's first save.
    expect(await s.rollsBack(mainFirst.id, space)).toEqual([
      expect.objectContaining({
        property: 'body',
        name: 'Body',
        now: 'mine again',
        atVersion: 'one',
        changedInMain: true,
      }),
    ])
    expect((await s.rollsBack(mineFirst.id, space))[0]).toMatchObject({
      now: 'mine again',
      atVersion: 'mine',
      changedInMain: true,
    })
    expect((await s.rollsBack(mainNow.id, space))[0]).toMatchObject({
      atVersion: 'two',
      changedInMain: false,
    })

    await s.ok(await s.rollBack(mainFirst.id, space))
    expect(await s.body(key, space)).toBe('one')
    expect(await s.body(key)).toBe('two')
    const after = await s.history(key, space)
    expect(after).toHaveLength(before.length + 1)
    expect(after[0]).toMatchObject({
      where: 'workspace',
      kind: 'rollback',
      draft: true,
      rolledBackTo: mainFirst.date,
    })
    // Nothing after it is removed, so the rollback is itself rolled back.
    await s.ok(await s.rollBack(mineFirst.id, space))
    expect(await s.body(key, space)).toBe('mine')
  })

  test('Main changing the page after the workspace’s rollback is a conflict at its merge', async () => {
    aboutMain('1123')
    const s = await site()
    const key = await s.page('policy', 'Terms', 'one')
    await s.save(key, 'Terms', 'two')
    const [, first] = await s.mainVersions(key)
    const space = await s.opened('Terms')
    await s.ok(await s.rollBack(first?.id as string, space))
    await s.save(key, 'Terms', 'three')
    const plan = await s.editor.json<{ conflicts: Array<{ key: string; field: string }> }>(
      `${WORKSPACES}/${space}/publish`,
    )
    expect(plan.conflicts).toContainEqual(
      expect.objectContaining({ key, words: 'body', mine: 'one', theirs: 'three' }),
    )
  })

  test('another workspace’s versions are not offered, nor rolled back to', async () => {
    const s = await site()
    const key = await s.page('policy', 'Terms', 'one')
    const mine = await s.opened('Mine')
    const theirs = await s.opened('Theirs')
    await s.save(key, 'Terms', 'theirs', theirs)
    const [own] = await s.history(key, theirs)
    expect((await s.history(key, mine)).some((v) => v.id === own?.id)).toBe(false)
    expect((await s.rollBack(own?.id as string, mine)).status).toBe(404)
  })

  test('a covered Library item rolls back the same way', async () => {
    const s = await site()
    const menu = { documentType: { id: SYSTEM_CONTENT_TYPE_KEYS.Menu } }
    const made = await s.ok(
      await s.call(
        s.admin,
        'POST',
        `${V1}/element`,
        {
          ...menu,
          parent: null,
          values: [],
          variants: [{ culture: null, segment: null, name: 'Footer' }],
        },
        OVERRIDE,
      ),
      201,
    )
    const key = made.headers.get('umb-generated-resource') as string
    await s.ok(
      await s.call(
        s.admin,
        'PUT',
        `${V1}/element/${key}`,
        { values: [], variants: [{ culture: null, segment: null, name: 'Footer links' }] },
        OVERRIDE,
      ),
    )
    const versions = await s.admin.json<{ items: Array<{ id: string }> }>(
      `${V1}/element-version?elementId=${key}&skip=0&take=10`,
    )
    const first = versions.items.at(-1)?.id as string
    const rollback = `${V1}/element-version/${first}/rollback`
    const refused = await s.call(s.admin, 'POST', rollback, undefined, { [ASKS_MAIN]: '1' })
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as Problem).operationStatus).toBe('Covered')
    const space = await s.opened('Footer')
    expect(
      (await s.rollsBack(first, space)).map((r) => [r.name, r.now, r.atVersion]),
    ).toContainEqual(['Name', 'Footer links', 'Footer'])
    await s.ok(await s.call(s.editor, 'POST', rollback, undefined, s.inside(space)))
    const named = async (workspace?: string) =>
      (
        (await (
          await s.ok(
            await s.call(
              workspace ? s.editor : s.admin,
              'GET',
              `${V1}/element/${key}`,
              undefined,
              s.inside(workspace),
            ),
          )
        ).json()) as { variants: Array<{ name: string }> }
      ).variants[0]?.name
    expect(await named(space)).toBe('Footer')
    expect(await named()).toBe('Footer links')
    expect((await s.history(key, space))[0]).toMatchObject({ where: 'workspace', kind: 'rollback' })
  })

  test('a page no workflow covers rolls back in Main as before', async () => {
    aboutMain('1123')
    const s = await site()
    const key = await s.page('note', 'Note', 'one')
    await s.save(key, 'Note', 'two')
    const [, first] = await s.mainVersions(key)
    await s.ok(await s.call(s.editor, 'POST', `${V1}/document-version/${first?.id}/rollback`))
    expect(await s.body(key)).toBe('one')
    const [newest] = await s.history(key)
    expect(newest).toMatchObject({ kind: 'rollback', rolledBackTo: first?.versionDate })
  })
})
