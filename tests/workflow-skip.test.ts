/**
 * Story 671: skipping a workflow is chosen each time. `publishersMaySkip` is off unless a
 * workflow's file says so; where it is on, a sender who may publish every page the workflow
 * covers may skip that workflow alone, on the send or in Main's prompt, and each skip is
 * recorded on the change and in the audit log.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { hashPassword, passwordConfigJson } from '@crombolo/auth'
import {
  ChangeRepository,
  ContentTypeRepository,
  currentSchemaState,
  readWorkflows,
  seedContent,
  seedIdentity,
  syncWorkflows,
  UserGroupRepository,
  updateSchemaStateHash,
} from '@crombolo/data'
import {
  canonicalWorkflow,
  hashSchemaSet,
  loadSchemaDirectory,
  newWorkflow,
  setupText,
  storedByEarlier,
  syncSchema,
} from '@crombolo/schema'
import { SKIP_WORDS, skipRefusal } from '@crombolo/server'
import {
  statesSkip,
  unstatedSkipLine,
  unstatedSkips,
} from '../packages/cli/src/support/upgrade-skips.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const APPROVALS = `${BACKOFFICE}/crombolo/api/approvals`

const type = (
  alias: string,
  name: string,
) => `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  properties: { body: { type: textarea, name: 'Body' } },
})
`

const workflow = (
  alias: string,
  name: string,
  typeAlias: string,
  more: string,
) => `import { workflow } from '@crombolo/crombolo/schema'
import { ${typeAlias} } from '../../components/content-types/${typeAlias}.type.ts'

export const ${alias} = workflow({
  name: '${name}',
  appliesTo: { contentTypes: [${typeAlias}]${more.includes('kinds') ? ", kinds: ['media']" : ''} },
  ${more.replace('kinds', '')}
  stages: [{ alias: 'legal', name: '${name} stage', approvers: ['legal'], sendBack: 'editor' }],
})
`

interface Shown {
  key: string
  state: string
  changeKey: string | null
  workflows: Array<{
    workflow: { alias: string; name: string }
    state: string
    history: Array<{ kind: string; by: { name: string } | null }>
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

/**
 * Policies under Editorial, which lets publishers skip it; notices under Legal, which does
 * not; leaflets under Media review, which lets them but covers media too; memos under
 * Unsaid, whose file says nothing.
 */
async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workflow-skip-'))
  dirs.push(root)
  const files: Record<string, string> = { 'schema/schema.ts': SCHEMA_TS }
  for (const [alias, name] of [
    ['policy', 'Policy'],
    ['notice', 'Notice'],
    ['leaflet', 'Leaflet'],
    ['memo', 'Memo'],
  ] as const) {
    files[`components/content-types/${alias}.type.ts`] = type(alias, name)
    files[`components/content-types/${alias}.tsx`] = 'export default () => <main />\n'
  }
  files['components/workflows/editorial.ts'] = workflow(
    'editorial',
    'Editorial',
    'policy',
    'publishersMaySkip: true,',
  )
  files['components/workflows/legal.ts'] = workflow(
    'legal',
    'Legal',
    'notice',
    'publishersMaySkip: false,',
  )
  files['components/workflows/mediaReview.ts'] = workflow(
    'mediaReview',
    'Media review',
    'leaflet',
    'publishersMaySkip: true, kinds',
  )
  files['components/workflows/unsaid.ts'] = workflow('unsaid', 'Unsaid', 'memo', '')
  writeFiles(root, files)
  const admin = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      workspaces: true,
    },
  })
  open.push(admin)
  const db = admin.server.db
  const groups = new UserGroupRepository(db)
  const writer = (await groups.byAlias('writer')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  expect(
    await groups.save({
      ...writer,
      key: crypto.randomUUID(),
      alias: 'legal',
      name: 'legal',
      sections: [...writer.sections, 'approvals'],
    }),
  ).toBe('saved')
  const people = {
    editor: await signInAsGroup(admin, 'editor'),
    writer: await signInAsGroup(admin, 'writer'),
    legal: await signInAsGroup(admin, 'legal'),
  }
  open.push(people.editor, people.writer, people.legal)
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
  const newPage = async (typeAlias: string, name: string) => ({
    documentType: { id: (await types.byAlias(typeAlias))?.key },
    template: null,
    parent: null,
    values: values(`${name} text`),
    variants: [{ culture: null, segment: null, name }],
  })
  /** A workspace of this person's with a new page of each type in it, published there. */
  const workspace = async (who: Harness, name: string, pages: Array<[string, string]>) => {
    const made = await ok(await call(who, 'POST', WORKSPACES, { name }), 201)
    const key = ((await made.json()) as { key: string }).key
    const keys: string[] = []
    for (const [typeAlias, page] of pages) {
      const done = await ok(
        await call(who, 'POST', `${V1}/document`, await newPage(typeAlias, page), {
          'crombolo-workspace': key,
        }),
        201,
      )
      const pageKey = done.headers.get('umb-generated-resource') as string
      keys.push(pageKey)
      await ok(
        await call(
          who,
          'PUT',
          `${V1}/document/${pageKey}/publish`,
          { publishSchedules: [{ culture: null }] },
          { 'crombolo-workspace': key },
        ),
      )
    }
    return { key, pages: keys }
  }
  const findings = async (who: Harness, key: string) =>
    (
      await who.json<{ findings: Array<{ id: string }> }>(`${WORKSPACES}/${key}/merge`)
    ).findings.map((f) => f.id)
  const send = async (who: Harness, key: string, body: Record<string, unknown> = {}) =>
    call(who, 'POST', `${WORKSPACES}/${key}/send`, { accept: await findings(who, key), ...body })
  const audit = async (key: string) =>
    (
      await db.q
        .selectFrom('audit_entry')
        .select(['action', 'detail', 'user_name'])
        .where('entity_key', '=', key)
        .orderBy('id')
        .execute()
    ).map((a) => ({ action: String(a.action), detail: String(a.detail ?? ''), by: a.user_name }))
  const published = async (key: string) =>
    (await admin.json<{ variants: Array<{ state: string }> }>(`${V1}/document/${key}`)).variants[0]
      ?.state
  return { root, admin, db, people, call, ok, newPage, workspace, send, audit, published }
}

describe('publishersMaySkip is off unless written (story 671)', () => {
  test('the schema, the built-in pattern and `workflows new` leave it off', () => {
    const made = newWorkflow({ alias: 'signOff' })
    expect(made.publishersMaySkip).toBe(false)
    expect(canonicalWorkflow(made)).toContain('publishers-may-skip = false')
    // A file written for it always says, so `upgrade check` never names a new one.
    const places = { schemaDir: '/nowhere', typeFile: () => undefined }
    expect(
      setupText('/nowhere/signOff.ts', undefined, { kind: 'workflow', workflow: made }, places),
    ).toContain('publishersMaySkip: false')
    expect(
      setupText(
        '/nowhere/signOff.ts',
        undefined,
        { kind: 'workflow', workflow: { ...made, publishersMaySkip: true } },
        places,
      ),
    ).toContain('publishersMaySkip: true')
  })

  test('`upgrade check` names each workflow whose file does not say it, and changes nothing', () => {
    expect(statesSkip('  publishersMaySkip: false,')).toBe(true)
    expect(statesSkip("name: 'Sign-off',")).toBe(false)
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const root = mkdtempSync(join(process.cwd(), 'output', 'workflow-skip-upgrade-'))
    dirs.push(root)
    const said = join(root, 'components', 'said.ts')
    const unsaid = join(root, 'components', 'unsaid.ts')
    mkdirSync(join(root, 'components'), { recursive: true })
    writeFileSync(said, "workflow({ name: 'Said', publishersMaySkip: true })")
    const before = "workflow({ name: 'Unsaid' })"
    writeFileSync(unsaid, before)
    const loaded = {
      set: {
        workflows: [
          { alias: 'said', name: 'Said' },
          { alias: 'unsaid', name: 'Unsaid' },
        ],
      },
      files: new Map([
        ['workflow:said', said],
        ['workflow:unsaid', unsaid],
      ]),
    }
    const found = unstatedSkips({ siteDir: root } as never, loaded as never)
    expect(found).toEqual([{ workflow: 'Unsaid', file: 'components/unsaid.ts' }])
    expect(unstatedSkipLine(found[0] as (typeof found)[number])).toContain('"Unsaid"')
    expect(Bun.file(unsaid).size).toBe(before.length)
  })

  test('the hash an earlier release took, reading it as on, is still these definitions', () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const root = mkdtempSync(join(process.cwd(), 'output', 'workflow-skip-hash-'))
    dirs.push(root)
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/workflows/unsaid.ts': `import { workflow } from '@crombolo/crombolo/schema'

export const unsaid = workflow({
  name: 'Unsaid',
  stages: [{ alias: 'review', approvers: ['editor'] }],
})
`,
    })
    const loaded = loadSchemaDirectory(join(root, 'schema'))
    expect(loaded.problems).toEqual([])
    const read = loaded.set.workflows?.[0]
    expect(read?.publishersMaySkip).toBe(false)
    const before = hashSchemaSet({
      ...loaded.set,
      workflows: [{ ...(read as NonNullable<typeof read>), publishersMaySkip: true }],
    })
    expect(loaded.hashBySkipBefore).toBe(before)
    expect(before).not.toBe(hashSchemaSet(loaded.set))
    expect(storedByEarlier(before, loaded)).toBe(true)
  })

  test('an upgraded site holding the earlier hash keeps it, and its workflow is off', async () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const root = mkdtempSync(join(process.cwd(), 'output', 'workflow-skip-sync-'))
    dirs.push(root)
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/workflows/unsaid.ts': `import { workflow } from '@crombolo/crombolo/schema'

export const unsaid = workflow({
  name: 'Unsaid',
  stages: [{ alias: 'review', approvers: ['editor'] }],
})
`,
    })
    const db = await migratedDb()
    try {
      await seedIdentity(db, {
        admin: { name: 'A', login: 'a@b.c', email: 'a@b.c', password: 'x' },
        hashPassword,
        passwordConfig: passwordConfigJson(),
      })
      await seedContent(db)
      const loaded = loadSchemaDirectory(join(root, 'schema'))
      const node = { nodeId: 'n', version: loaded.set.version, revision: '1' }
      expect((await syncSchema(db, loaded, node, { mode: 'production' })).action).toBe('applied')
      // As the release before left it: its hash, and the workflow on.
      const read = loaded.set.workflows?.[0] as NonNullable<typeof loaded.set.workflows>[number]
      await updateSchemaStateHash(
        db,
        (await currentSchemaState(db)).id,
        loaded.hashBySkipBefore as string,
      )
      await syncWorkflows(db, [{ workflow: { ...read, publishersMaySkip: true }, version: 'old' }])
      const again = await syncSchema(db, loaded, node, { mode: 'production' })
      expect(again.action).toBe('skipped-same')
      expect((await currentSchemaState(db)).hash).toBe(hashSchemaSet(loaded.set))
      expect((await readWorkflows(db))[0]?.workflow.publishersMaySkip).toBe(false)
    } finally {
      await db.close()
    }
  })

  test('who may skip a workflow, by the rule alone', () => {
    const on = { ...newWorkflow({ alias: 'ed', name: 'Editorial' }), publishersMaySkip: true }
    const admin = { isAdmin: true, groups: [] }
    expect(skipRefusal({ ...on, publishersMaySkip: false }, [], admin)).toBe(
      SKIP_WORDS.notAllowed('Editorial'),
    )
    expect(
      skipRefusal({ ...on, appliesTo: { ...on.appliesTo, kinds: ['media'] } }, [], admin),
    ).toBe(SKIP_WORDS.kinds('Editorial'))
    expect(skipRefusal(on, [['a']], undefined)).toBe(SKIP_WORDS.mayNotPublish('Editorial'))
    expect(skipRefusal(on, [['a']], { ...admin, viaExchange: { provider: 'gh' } })).toBe(
      SKIP_WORDS.exchanged,
    )
    expect(skipRefusal(on, [['a']], admin)).toBeUndefined()
  })
})

describe(`skipping a workflow when a workspace is sent (${dialectUnderTest}, story 671)`, () => {
  test('a workflow whose file says nothing may not be skipped', async () => {
    const s = await site()
    const stored = new Map((await readWorkflows(s.db)).map((w) => [w.workflow.alias, w.workflow]))
    expect(stored.get('unsaid')?.publishersMaySkip).toBe(false)
    expect(stored.get('editorial')?.publishersMaySkip).toBe(true)
    const { key } = await s.workspace(s.people.editor, 'Memos', [['memo', 'Memo one']])
    const checked = (await (
      await s.ok(await s.send(s.people.editor, key, { check: true }))
    ).json()) as {
      workflows: Array<{ name: string; maySkip: boolean }>
    }
    expect(checked.workflows).toEqual([expect.objectContaining({ name: 'Unsaid', maySkip: false })])
    const refused = await s.send(s.people.editor, key, { skip: ['Unsaid'] })
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { message: string }).message).toBe(
      SKIP_WORDS.notAllowed('Unsaid'),
    )
  })

  test('one workflow skipped beside one that runs: the other still asks, then merges it', async () => {
    const s = await site()
    const { key, pages } = await s.workspace(s.people.editor, 'Launch', [
      ['policy', 'Privacy'],
      ['notice', 'Banner'],
    ])
    const checked = (await (
      await s.ok(await s.send(s.people.editor, key, { check: true }))
    ).json()) as {
      workflows: Array<{ alias: string; maySkip: boolean }>
    }
    expect(checked.workflows.map((w) => [w.alias, w.maySkip]).sort()).toEqual([
      ['editorial', true],
      ['legal', false],
    ])
    const sent = (await (
      await s.ok(await s.send(s.people.editor, key, { skip: ['Editorial'] }), 201)
    ).json()) as Shown
    expect(sent.state).toBe('waiting')
    expect(sent.workflows.map((w) => [w.workflow.alias, w.state]).sort()).toEqual([
      ['editorial', 'skipped'],
      ['legal', 'waiting'],
    ])
    const skipped = sent.workflows.find((w) => w.workflow.alias === 'editorial')
    expect(skipped?.history.map((h) => [h.kind, h.by?.name])).toEqual([
      ['skipped', expect.any(String)],
    ])
    // Only Legal is asked: its approver decides, and the last approval merges it.
    const decided = (await (
      await s.ok(
        await s.call(s.people.legal, 'POST', `${APPROVALS}/workspace/${sent.key}/approve`, {}),
      )
    ).json()) as Shown
    expect(decided.state).toBe('merged')
    for (const page of pages) expect(await s.published(page)).toBe('Published')
    const change = (await new ChangeRepository(s.db).list(0, 10)).items.find(
      (c) => c.key === decided.changeKey,
    )
    const records = new Map(change?.approvals?.map((a) => [a.workflow, a]))
    expect(records.get('Editorial')?.skippedBy?.name).toBeTruthy()
    expect(records.get('Editorial')?.approvedBy).toEqual([])
    expect(records.get('Legal')?.approvedBy).toHaveLength(1)
    const audited = await s.audit(key)
    expect(audited.find((a) => a.action === 'Skipped approval')?.detail).toBe(
      'Skipped "Editorial" for "Launch"',
    )
    expect(audited.find((a) => a.action === 'Sent for approval')?.detail).toContain('"Legal"')
    expect(audited.find((a) => a.action === 'Sent for approval')?.detail).not.toContain('Editorial')
  })

  test('every workflow skipped: it merges at once, by the sender’s own Publish', async () => {
    const s = await site()
    const { key, pages } = await s.workspace(s.people.editor, 'Quick fix', [['policy', 'Terms']])
    const sent = (await (
      await s.ok(await s.send(s.people.editor, key, { skip: ['editorial'] }), 201)
    ).json()) as Shown
    expect(sent.state).toBe('merged')
    expect(sent.workflows.map((w) => w.state)).toEqual(['skipped'])
    expect(await s.published(pages[0] as string)).toBe('Published')
    const audited = await s.audit(key)
    expect(audited.map((a) => a.action)).toContain('Skipped approval')
    expect(audited.map((a) => a.action)).not.toContain('Sent for approval')
    expect(audited.map((a) => a.action)).toContain('Merged')
  })

  test('a skip refused: not allowed, not for kinds, without Publish, or no such workflow', async () => {
    const s = await site()
    const both = await s.workspace(s.people.editor, 'Both', [
      ['notice', 'Banner'],
      ['leaflet', 'Flyer'],
    ])
    const said = async (body: Record<string, unknown>, who = s.people.editor, key = both.key) => {
      const answer = await s.send(who, key, body)
      return [answer.status, ((await answer.json()) as { message: string }).message]
    }
    expect(await said({ skip: ['Legal'] })).toEqual([403, SKIP_WORDS.notAllowed('Legal')])
    expect(await said({ skip: ['Media review'] })).toEqual([403, SKIP_WORDS.kinds('Media review')])
    expect(await said({ skip: ['Nothing'] })).toEqual([
      404,
      'No workflow called "Nothing" covers this workspace.',
    ])
    // A writer may not publish: the workflow approves their publish, but they may not skip it.
    const theirs = await s.workspace(s.people.writer, 'Writer', [['policy', 'Draft']])
    const checked = (await (
      await s.ok(await s.send(s.people.writer, theirs.key, { check: true }))
    ).json()) as { workflows: Array<{ maySkip: boolean }> }
    expect(checked.workflows.map((w) => w.maySkip)).toEqual([false])
    expect(await said({ skip: ['Editorial'] }, s.people.writer, theirs.key)).toEqual([
      403,
      SKIP_WORDS.mayNotPublish('Editorial'),
    ])
    // Nothing was sent.
    const request = await s.people.editor.json<{ request: unknown }>(
      `${WORKSPACES}/${both.key}/request`,
    )
    expect(request.request).toBeNull()
  })
})

describe(`Publish without approval in Main (${dialectUnderTest}, story 671)`, () => {
  const SKIP = { 'crombolo-without-approval': 'true' }

  test('the refusal says who may skip it; with the header it saves and publishes, recorded', async () => {
    const s = await site()
    const refused = await s.call(
      s.people.editor,
      'POST',
      `${V1}/document`,
      await s.newPage('policy', 'Cookies'),
    )
    expect(refused.status).toBe(409)
    const body = (await refused.json()) as { covered: { workflow: string; maySkip?: boolean } }
    expect(body.covered).toMatchObject({ workflow: 'Editorial', maySkip: true })
    const made = await s.ok(
      await s.call(
        s.people.editor,
        'POST',
        `${V1}/document`,
        await s.newPage('policy', 'Cookies'),
        SKIP,
      ),
      201,
    )
    const key = made.headers.get('umb-generated-resource') as string
    await s.ok(
      await s.call(
        s.people.editor,
        'PUT',
        `${V1}/document/${key}/publish`,
        { publishSchedules: [{ culture: null }] },
        SKIP,
      ),
    )
    expect(await s.published(key)).toBe('Published')
    const audited = await s.audit(key)
    expect(audited.length).toBeGreaterThan(0)
    expect(audited.every((a) => a.detail === 'Skipped "Editorial"')).toBe(true)
    const change = (await new ChangeRepository(s.db).list(0, 20)).items.find((c) =>
      c.approvals?.some((a) => a.workflow === 'Editorial'),
    )
    expect(change?.approvals?.[0]?.skippedBy?.name).toBeTruthy()
  })

  test('refused, naming why, where the skip is not allowed', async () => {
    const s = await site()
    const plain = await s.call(
      s.people.editor,
      'POST',
      `${V1}/document`,
      await s.newPage('notice', 'Hours'),
    )
    expect(
      ((await plain.json()) as { covered: { maySkip?: boolean } }).covered.maySkip,
    ).toBeUndefined()
    const asked = async (who: Harness, typeAlias: string) => {
      const answer = await s.call(
        who,
        'POST',
        `${V1}/document`,
        await s.newPage(typeAlias, 'X'),
        SKIP,
      )
      expect(answer.status).toBe(409)
      return ((await answer.json()) as { detail: string }).detail
    }
    expect(await asked(s.people.editor, 'notice')).toBe(SKIP_WORDS.notAllowed('Legal'))
    expect(await asked(s.people.editor, 'leaflet')).toBe(SKIP_WORDS.kinds('Media review'))
    expect(await asked(s.people.writer, 'policy')).toBe(SKIP_WORDS.mayNotPublish('Editorial'))
  })
})
