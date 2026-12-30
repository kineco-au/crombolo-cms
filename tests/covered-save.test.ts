/**
 * Story 716: the bottom bar of a covered page in Main, as the server answers it. Which buttons
 * show (`GET workspaces/save-choices`), an administrator's plain Save keeping the draft in Main
 * on the record, and the workspaces a page is saved into from Main: one already changing it,
 * one waiting for approval and one not the person's refused.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DRAFT_IN_MAIN_DETAIL } from '@crombolo/content'
import { ContentTypeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const APPROVALS = `${BACKOFFICE}/crombolo/api/approvals`
const DRAFT = { 'crombolo-draft-in-main': 'true' }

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
    writesMain: '1119',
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
  /** A page made in Main by the administrator's plain Save: answers its key. */
  const page = async (typeAlias: string, name: string) => {
    const made = await ok(
      await call(admin, 'POST', `${V1}/document`, await newPage(typeAlias, name), DRAFT),
      201,
    )
    return made.headers.get('umb-generated-resource') as string
  }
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
  test('a page no workflow covers keeps its buttons; a covered one asks by who is asking', async () => {
    const s = await site()
    const plain = await s.page('plain', 'Opening hours')
    const notice = await s.page('notice', 'Recall notice')
    const policy = await s.page('policy', 'Returns policy')

    expect(await s.choices(s.people.editor, `page=${plain}`)).toEqual({
      covered: false,
      saveInMain: false,
      withoutApproval: false,
      publish: 'keep',
      offered: true,
      into: false,
    })
    // Legal lets no publisher skip it: only an administrator publishes, with a reason.
    expect(await s.choices(s.admin, `page=${notice}`)).toMatchObject({
      covered: true,
      saveInMain: true,
      publish: 'reason',
    })
    expect(await s.choices(s.people.editor, `page=${notice}`)).toMatchObject({
      covered: true,
      saveInMain: false,
      publish: 'none',
    })
    // Editorial lets a publisher skip it; a writer, who may not publish, still sees none.
    expect((await s.choices(s.people.editor, `page=${policy}`)).publish).toBe('skip')
    expect((await s.choices(s.people.writer, `page=${policy}`)).publish).toBe('none')
    expect((await s.choices(s.admin, `page=${policy}`)).publish).toBe('skip')
  })

  test('a new page beneath a covered one is covered from the start', async () => {
    const s = await site()
    const notice = await s.page('notice', 'Recall notice')
    const below = await s.choices(
      s.people.editor,
      `parent=${notice}&type=${await s.typeKey('notice')}&name=Child`,
    )
    expect(below).toMatchObject({ covered: true, saveInMain: false, publish: 'none' })
    const plain = await s.choices(s.people.editor, `parent=&type=${await s.typeKey('plain')}`)
    expect(plain.covered).toBe(false)
    expect((await s.call(s.people.editor, 'GET', `${WORKSPACES}/save-choices`)).status).toBe(400)
  })

  test('a page whose workflow is turned off keeps its buttons', async () => {
    const s = await site()
    const notice = await s.page('notice', 'Recall notice')
    await s.ok(await s.call(s.admin, 'POST', `${APPROVALS}/switch/legal`, { on: false }))
    expect((await s.choices(s.people.editor, `page=${notice}`)).covered).toBe(false)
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

describe(`a page nothing covers, where Main can be changed (${dialectUnderTest}, story 777)`, () => {
  test('is offered a workspace, a new page too; opening it reads whether there is one, choosing lists them', async () => {
    const s = await site()
    const plain = await s.page('plain', 'Opening hours')
    const fresh = `parent=&type=${await s.typeKey('plain')}`
    for (const asked of [`page=${plain}`, fresh])
      expect(await s.choices(s.people.editor, asked)).toMatchObject({ offered: true, into: false })
    expect((await s.choices(s.people.editor, `page=${plain}&workspaces=true`)).workspaces).toEqual(
      [],
    )

    const spring = await s.workspace(s.people.editor, 'Spring campaign')
    await s.ok(await s.save(s.people.editor, plain, 'In spring', { 'crombolo-workspace': spring }))
    await s.workspace(s.people.editor, 'Harbour news')
    for (const asked of [`page=${plain}`, fresh]) {
      const opened = await s.choices(s.people.editor, asked)
      expect(opened).toMatchObject({ covered: false, offered: true, into: true })
      expect(opened).not.toHaveProperty('workspaces')
    }
    const listed = await s.choices(s.people.editor, `page=${plain}&workspaces=true`)
    expect(listed.workspaces?.map((w) => [w.name, w.changes, w.changesThis]).sort()).toEqual([
      ['Harbour news', 0, false],
      ['Spring campaign', 1, true],
    ])
    // Another person's workspaces are not theirs to save into.
    expect(await s.choices(s.people.writer, `page=${plain}`)).toMatchObject({
      offered: true,
      into: false,
    })
  })

  test('saved into a workspace it leaves Main alone; one already changing it refuses; a plain save is Main’s', async () => {
    const s = await site()
    const plain = await s.page('plain', 'Opening hours')
    const spring = await s.workspace(s.people.editor, 'Spring campaign')
    const into = { 'crombolo-workspace': spring, 'crombolo-saved-from-main': 'true' }
    await s.ok(await s.save(s.people.editor, plain, 'In spring', into))
    expect((await s.read(s.people.editor, plain)).body).toBe('Opening hours text')
    const again = await s.save(s.people.editor, plain, 'Again', into)
    expect(again.status).toBe(409)
    expect(((await again.json()) as { title: string }).title).toBe(
      'Spring campaign already changes this page.',
    )
    await s.ok(await s.save(s.people.editor, plain, 'In Main'))
    expect((await s.read(s.people.editor, plain)).body).toBe('In Main')
    expect((await s.read(s.people.editor, plain, { 'crombolo-workspace': spring })).body).toBe(
      'In spring',
    )
  })

  test('nothing is offered on a site whose content is locked', async () => {
    const s = await site({ contentEditing: 'locked' })
    expect(await s.choices(s.admin, `parent=&type=${await s.typeKey('plain')}`)).toMatchObject({
      covered: false,
      offered: false,
      into: false,
    })
  })
})

describe(`an administrator's plain Save keeps the draft in Main (${dialectUnderTest}, story 716)`, () => {
  test('saved in Main, publishing nothing, on the record; refused to anyone else and without the header', async () => {
    const s = await site()
    const notice = await s.page('notice', 'Recall notice')
    expect((await s.audit(notice)).at(-1)?.detail).toBe(DRAFT_IN_MAIN_DETAIL(['Legal']))

    await s.ok(await s.save(s.admin, notice, 'Draft in Main', DRAFT))
    const now = await s.read(s.admin, notice)
    expect(now.body).toBe('Draft in Main')
    expect(now.state).not.toBe('Published')
    const audited = await s.audit(notice)
    expect(audited.at(-1)?.detail).toBe('Saved as a draft in Main, which "Legal" covers')

    // The same save without it meets the covered refusal, as does anyone else's with it.
    expect((await s.save(s.admin, notice, 'No header')).status).toBe(409)
    const editor = await s.save(s.people.editor, notice, 'Editor', DRAFT)
    expect(editor.status).toBe(409)
    expect(((await editor.json()) as { operationStatus: string }).operationStatus).toBe('Covered')
    expect((await s.read(s.admin, notice)).body).toBe('Draft in Main')

    // A publish is never let past by it.
    const published = await s.call(
      s.admin,
      'PUT',
      `${V1}/document/${notice}/publish`,
      { publishSchedules: [{ culture: null }] },
      DRAFT,
    )
    expect(published.status).toBe(409)
  })

  test('where Main takes changes only from a workspace there is no plain Save', async () => {
    const s = await site({ mainWorkspaceOnly: true })
    const made = await s.call(
      s.admin,
      'POST',
      `${V1}/document`,
      await s.newPage('plain', 'Opening hours'),
      DRAFT,
    )
    expect(made.status).toBe(409)
    expect(
      await s.choices(s.admin, `parent=&type=${await s.typeKey('plain')}&name=Opening%20hours`),
    ).toMatchObject({ covered: true, saveInMain: false, publish: 'keep' })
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
