/**
 * Story 716: the bottom bar of a page open in Main, as the server answers it. Nothing is saved
 * there (story 1119): the workspaces a page is saved into from Main are named, and one already
 * changing it, one waiting for approval and one not the person's are refused.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import {
  ASKS_MAIN,
  BACKOFFICE,
  type Harness,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { pagesInMain } from './support/in-main.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const type = (
  alias: string,
  name: string,
) => `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  get allowChildren() {
    return [${alias}]
  },
  properties: { body: { type: textarea, name: 'Body' } },
})
`

const workflow = (alias: string, name: string, typeAlias: string, skip: boolean) => `import {
  workflow,
} from '@crombolo/crombolo/schema'
import { ${typeAlias} } from '../../components/content-types/${typeAlias}.type.ts'

export const ${alias} = workflow({
  name: '${name}',
  appliesTo: { contentTypes: [${typeAlias}] },
  publishersMaySkip: ${skip},
  stages: [{ alias: 'review', name: '${name} stage', approvers: ['admin'], sendBack: 'editor' }],
})
`

interface Choices {
  covered: boolean
  saveInMain: boolean
  withoutApproval?: boolean
  publish: 'keep' | 'none' | 'skip' | 'reason'
  offered?: boolean
  into: boolean
  workspaces?: Array<{
    key: string
    name: string
    mine: boolean
    owner: string
    changes: number
    changesThis: boolean
  }>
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

/** Notices under Legal, which publishers may not skip; policies under Editorial, which they may; plain pages under none. */
async function site(config: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'covered-save-'))
  dirs.push(root)
  const files: Record<string, string> = { 'schema/schema.ts': SCHEMA_TS }
  for (const [alias, name] of [
    ['notice', 'Notice'],
    ['policy', 'Policy'],
    ['plain', 'Plain'],
  ] as const) {
    files[`components/content-types/${alias}.type.ts`] = type(alias, name)
    files[`components/content-types/${alias}.tsx`] = 'export default () => <main />\n'
  }
  files['components/workflows/legal.ts'] = workflow('legal', 'Legal', 'notice', false)
  files['components/workflows/editorial.ts'] = workflow('editorial', 'Editorial', 'policy', true)
  writeFiles(root, files)
  const admin = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      workspaces: true,
      ...config,
    },
  })
  open.push(admin)
  const db = admin.server.db
  const people = {
    editor: await signInAsGroup(admin, 'editor'),
    writer: await signInAsGroup(admin, 'writer'),
  }
  open.push(people.editor, people.writer)
  const types = new ContentTypeRepository(db)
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
  const ok = async (response: Response, status = 200) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  const values = (text: string) => [{ alias: 'body', culture: null, segment: null, value: text }]
  const typeKey = async (alias: string) => (await types.byAlias(alias))?.key as string
  const newPage = async (typeAlias: string, name: string, parent: string | null = null) => ({
    documentType: { id: await typeKey(typeAlias) },
    template: null,
    parent: parent ? { id: parent } : null,
    values: values(`${name} text`),
    variants: [{ culture: null, segment: null, name }],
  })
  /** A page live in Main: answers its key. */
  const page = async (typeAlias: string, name: string) =>
    (
      await pagesInMain(admin, [{ type: typeAlias, name, values: { body: `${name} text` } }], {
        reason: 'Set up',
      })
    )[0] as string
  const read = async (who: Harness, key: string, headers: Record<string, string> = {}) => {
    const response = await call(who, 'GET', `${V1}/document/${key}`, undefined, headers)
    const body = (await response.json()) as {
      values?: Array<{ alias: string; value: unknown }>
      variants?: Array<{ state: string; name: string }>
    }
    return {
      etag: response.headers.get('etag') ?? '',
      body: body.values?.find((v) => v.alias === 'body')?.value,
      state: body.variants?.[0]?.state,
      name: body.variants?.[0]?.name ?? '',
    }
  }
  /** A save as the editor's screen sends it: its name and body, from the revision it read. */
  const save = async (
    who: Harness,
    key: string,
    text: string,
    headers: Record<string, string> = {},
  ) => {
    const before = await read(who, key, headers)
    return call(
      who,
      'PUT',
      `${V1}/document/${key}`,
      {
        template: null,
        values: values(text),
        variants: [{ culture: null, segment: null, name: before.name }],
      },
      { 'if-match': before.etag, ...headers },
    )
  }
  const choices = (who: Harness, query: string) =>
    who.json<Choices>(`${WORKSPACES}/save-choices?${query}`)
  const workspace = async (who: Harness, name: string) =>
    (
      (await (await ok(await call(who, 'POST', WORKSPACES, { name }), 201)).json()) as {
        key: string
      }
    ).key
  const audit = async (key: string) =>
    (
      await db.q
        .selectFrom('audit_entry')
        .select(['action', 'detail'])
        .where('entity_key', '=', key)
        .orderBy('id')
        .execute()
    ).map((a) => ({ action: String(a.action), detail: String(a.detail ?? '') }))
  return {
    admin,
    people,
    call,
    ok,
    newPage,
    page,
    read,
    save,
    choices,
    workspace,
    audit,
    typeKey,
  }
}

describe(`which buttons a page in Main shows (${dialectUnderTest}, story 716)`, () => {
  test('nothing is saved or published there, whoever asks, with a workflow or without', async () => {
    const s = await site()
    const plain = await s.page('plain', 'Opening hours')
    const notice = await s.page('notice', 'Recall notice')
    for (const who of [s.admin, s.people.editor, s.people.writer])
      for (const asked of [
        `page=${plain}`,
        `page=${notice}`,
        `parent=${notice}&type=${await s.typeKey('notice')}&name=Child`,
      ])
        expect(await s.choices(who, asked)).toEqual({
          covered: true,
          saveInMain: false,
          withoutApproval: false,
          publish: 'keep',
          into: false,
        })
    expect((await s.call(s.people.editor, 'GET', `${WORKSPACES}/save-choices`)).status).toBe(400)
  })

  test('the workspaces offered: open, the person’s to change, not waiting; whose, how many changes, and whether one is to this page', async () => {
    const s = await site()
    const notice = await s.page('notice', 'Recall notice')
    const other = await s.page('plain', 'Opening hours')
    const spring = await s.workspace(s.people.editor, 'Spring campaign')
    await s.ok(await s.save(s.people.editor, notice, 'In spring', { 'crombolo-workspace': spring }))
    await s.ok(await s.save(s.people.editor, other, 'In spring', { 'crombolo-workspace': spring }))
    const harbour = await s.workspace(s.people.editor, 'Harbour news')
    await s.ok(await s.save(s.people.editor, other, 'Harbour', { 'crombolo-workspace': harbour }))
    // Waiting for approval: not offered.
    const waiting = await s.workspace(s.people.editor, 'Waiting')
    await s.ok(await s.save(s.people.editor, notice, 'Waiting', { 'crombolo-workspace': waiting }))
    const plan = await s.people.editor.json<{ findings: Array<{ id: string }> }>(
      `${WORKSPACES}/${waiting}/publish`,
    )
    await s.ok(
      await s.call(s.people.editor, 'POST', `${WORKSPACES}/${waiting}/send`, {
        accept: plan.findings.map((f) => f.id),
      }),
      201,
    )
    // Someone else's: not offered.
    await s.workspace(s.admin, 'Not yours')

    const offered =
      (await s.choices(s.people.editor, `page=${notice}&workspaces=true`)).workspaces ?? []
    const rows = offered.map((w) => [w.name, w.mine, w.changes, w.changesThis])
    expect(rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])))).toEqual([
      ['Harbour news', true, 1, false],
      ['Spring campaign', true, 2, true],
    ])
    expect(offered[0]?.owner).toBeTruthy()
  })
})

describe(`a page is told of the workspaces to save into (${dialectUnderTest}, story 777)`, () => {
  test('a new page too; opening it reads whether there is one, choosing lists them', async () => {
    const s = await site()
    const plain = await s.page('plain', 'Opening hours')
    const fresh = `parent=&type=${await s.typeKey('plain')}`
    for (const asked of [`page=${plain}`, fresh])
      expect(await s.choices(s.people.editor, asked)).toMatchObject({ into: false })
    expect((await s.choices(s.people.editor, `page=${plain}&workspaces=true`)).workspaces).toEqual(
      [],
    )

    const spring = await s.workspace(s.people.editor, 'Spring campaign')
    await s.ok(await s.save(s.people.editor, plain, 'In spring', { 'crombolo-workspace': spring }))
    await s.workspace(s.people.editor, 'Harbour news')
    for (const asked of [`page=${plain}`, fresh]) {
      const opened = await s.choices(s.people.editor, asked)
      expect(opened).toMatchObject({ into: true })
      expect(opened).not.toHaveProperty('workspaces')
    }
    const listed = await s.choices(s.people.editor, `page=${plain}&workspaces=true`)
    expect(listed.workspaces?.map((w) => [w.name, w.changes, w.changesThis]).sort()).toEqual([
      ['Harbour news', 0, false],
      ['Spring campaign', 1, true],
    ])
    // Another person's workspaces are not theirs to save into.
    expect(await s.choices(s.people.writer, `page=${plain}`)).toMatchObject({
      into: false,
    })
  })
})

describe(`a save in Main (${dialectUnderTest}, story 1119)`, () => {
  test('is refused, an administrator’s too, and with what an earlier back office sent to keep a draft', async () => {
    const s = await site()
    for (const type of ['plain', 'notice']) {
      const page = await s.page(type, 'Opening hours')
      for (const header of ['x-nothing', 'crombolo-draft-in-main']) {
        const refused = await s.call(
          s.admin,
          'PUT',
          `${V1}/document/${page}`,
          {
            template: null,
            values: [{ alias: 'body', culture: null, segment: null, value: 'Typed' }],
            variants: [{ culture: null, segment: null, name: 'Opening hours' }],
          },
          { 'if-match': '*', [ASKS_MAIN]: 'true', [header]: 'true' },
        )
        expect(refused.status).toBe(409)
        expect(await refused.json()).toMatchObject({ operationStatus: 'Covered' })
        expect((await s.read(s.admin, page)).body).toBe('Opening hours text')
      }
    }
  })
})

describe(`a page saved into a workspace from Main (${dialectUnderTest}, story 716)`, () => {
  test('refused where the workspace already changes the page, saving nothing; taken where it does not', async () => {
    const s = await site()
    const notice = await s.page('notice', 'Recall notice')
    const spring = await s.workspace(s.people.editor, 'Spring campaign')
    await s.ok(await s.save(s.people.editor, notice, 'In spring', { 'crombolo-workspace': spring }))
    const harbour = await s.workspace(s.people.editor, 'Harbour news')

    // From Main, the revision Main has, into each.
    const fromMain = async (key: string) => {
      const main = await s.read(s.people.editor, notice)
      return s.call(
        s.people.editor,
        'PUT',
        `${V1}/document/${notice}`,
        {
          template: null,
          values: [{ alias: 'body', culture: null, segment: null, value: 'Typed in Main' }],
          variants: [{ culture: null, segment: null, name: main.name }],
        },
        {
          'if-match': main.etag,
          'crombolo-workspace': key,
          'crombolo-saved-from-main': 'true',
        },
      )
    }
    const refused = await fromMain(spring)
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { title: string }).title).toBe(
      'Spring campaign already changes this page.',
    )
    expect((await s.read(s.people.editor, notice, { 'crombolo-workspace': spring })).body).toBe(
      'In spring',
    )

    await s.ok(await fromMain(harbour))
    expect((await s.read(s.people.editor, notice, { 'crombolo-workspace': harbour })).body).toBe(
      'Typed in Main',
    )
    expect((await s.read(s.people.editor, notice)).body).toBe('Recall notice text')
  })

  test('one waiting for approval, or not the person’s, takes nothing', async () => {
    const s = await site()
    const notice = await s.page('notice', 'Recall notice')
    const waiting = await s.workspace(s.people.editor, 'Waiting')
    await s.ok(await s.save(s.people.editor, notice, 'Waiting', { 'crombolo-workspace': waiting }))
    const plan = await s.people.editor.json<{ findings: Array<{ id: string }> }>(
      `${WORKSPACES}/${waiting}/publish`,
    )
    await s.ok(
      await s.call(s.people.editor, 'POST', `${WORKSPACES}/${waiting}/send`, {
        accept: plan.findings.map((f) => f.id),
      }),
      201,
    )
    const into = { 'crombolo-saved-from-main': 'true' }
    expect(
      (await s.save(s.people.editor, notice, 'Again', { 'crombolo-workspace': waiting, ...into }))
        .status,
    ).toBe(409)
    const yours = await s.workspace(s.admin, 'Not yours')
    expect(
      (await s.save(s.people.editor, notice, 'Theirs', { 'crombolo-workspace': yours, ...into }))
        .status,
    ).toBe(404)
  })
})
