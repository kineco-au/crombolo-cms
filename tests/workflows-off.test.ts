/**
 * Story 687: workflows turned off, for the whole site or one at a time, and on again. Each
 * workspace waiting or sent back on what is turned off is accepted or rejected first, in one
 * operation that a merge which cannot go ahead stops; off, nothing is covered, refused, asked
 * or shown; on again, kept workflows apply from then on and nothing waiting is revived; the
 * site's configuration wins over the toggle.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  parseWorkflowsSwitch,
  readWorkflows,
  UserGroupRepository,
} from '@crombolo/data'
import { canonicalWorkflow, loadSchemaDirectory, workflowVersion } from '@crombolo/schema'
import { coveredInSet, SWITCH_WORDS } from '@crombolo/server'
import {
  mayTurnAll,
  turnOffBody,
  turnOffReady,
  turnOffWords,
  waitingLine,
} from '../packages/backoffice-host/plugin/workflows-switch-model.js'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const APPROVALS = `${BACKOFFICE}/crombolo/api/approvals`
const INBOX = `${BACKOFFICE}/crombolo/api/inbox`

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

const workflow = (alias: string, name: string, typeAlias: string, more = '') =>
  `import { workflow } from '@crombolo/crombolo/schema'
import { ${typeAlias} } from '../../components/content-types/${typeAlias}.type.ts'

export const ${alias} = workflow({
  name: '${name}',
  appliesTo: { contentTypes: [${typeAlias}] },
  ${more}
  stages: [{ alias: 'review', name: '${name} review', approvers: ['legal'], sendBack: 'editor' }],
})
`

interface Shown {
  key: string
  state: string
  outcome: string | null
  workflows: Array<{ workflow: { alias: string; name: string }; state: string }>
}

interface Waiting {
  key: string
  name: string
  state: string
  sentBy: string
  alsoWaitingOn: string[]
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

/** Notices under Legal, policies under Editorial; both decided by the legal group. */
async function site(config: Record<string, unknown> = {}, workflows = true) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workflows-off-'))
  dirs.push(root)
  const files: Record<string, string> = { 'schema/schema.ts': SCHEMA_TS }
  for (const [alias, name] of [
    ['notice', 'Notice'],
    ['policy', 'Policy'],
  ] as const) {
    files[`components/content-types/${alias}.type.ts`] = type(alias, name)
    files[`components/content-types/${alias}.tsx`] = 'export default () => <main />\n'
  }
  if (workflows) {
    files['components/workflows/legal.ts'] = workflow('legal', 'Legal', 'notice')
    files['components/workflows/editorial.ts'] = workflow('editorial', 'Editorial', 'policy')
  }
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
      sections: [...writer.sections],
    }),
  ).toBe('saved')
  const people = {
    editor: await signInAsGroup(admin, 'editor'),
    legal: await signInAsGroup(admin, 'legal'),
  }
  open.push(people.editor, people.legal)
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
  const newPage = async (typeAlias: string, name: string) => ({
    documentType: { id: (await types.byAlias(typeAlias))?.key },
    template: null,
    parent: null,
    values: [{ alias: 'body', culture: null, segment: null, value: `${name} text` }],
    variants: [{ culture: null, segment: null, name }],
  })
  /** A workspace of the editor's with a new page of each type named in it. */
  const workspace = async (name: string, pages: Array<[string, string]>) => {
    const made = await ok(await call(people.editor, 'POST', WORKSPACES, { name }), 201)
    const key = ((await made.json()) as { key: string }).key
    const inIt = { 'crombolo-workspace': key }
    const keys: string[] = []
    for (const [typeAlias, page] of pages) {
      const done = await ok(
        await call(people.editor, 'POST', `${V1}/document`, await newPage(typeAlias, page), inIt),
        201,
      )
      const pageKey = done.headers.get('umb-generated-resource') as string
      keys.push(pageKey)
    }
    return { key, pages: keys }
  }
  const findings = async (key: string) =>
    (
      await people.editor.json<{ findings: Array<{ id: string }> }>(`${WORKSPACES}/${key}/publish`)
    ).findings.map((f) => f.id)
  const send = async (key: string) =>
    ok(
      await call(people.editor, 'POST', `${WORKSPACES}/${key}/send`, {
        accept: await findings(key),
      }),
      201,
    )
  const request = async (key: string) =>
    (await admin.json<{ request: Shown | null; past: Shown[] }>(`${WORKSPACES}/${key}/request`))
      .request
  const lastRequest = async (key: string) => {
    const read = await admin.json<{ request: Shown | null; past: Shown[] }>(
      `${WORKSPACES}/${key}/request`,
    )
    return read.request ?? read.past[0]
  }
  const switchOf = async (who: Harness, alias?: string) =>
    who.json<{ on: boolean; toggle: boolean; fixed: boolean | null; waiting: Waiting[] }>(
      `${APPROVALS}/switch${alias ? `/${alias}` : ''}`,
    )
  const turn = (who: Harness, body: Record<string, unknown>, alias?: string) =>
    call(who, 'POST', `${APPROVALS}/switch${alias ? `/${alias}` : ''}`, body)
  const published = async (key: string) =>
    (await admin.json<{ variants: Array<{ state: string }> }>(`${V1}/document/${key}`)).variants[0]
      ?.state
  /** A notice made in Main: 201, or the covered refusal's 409. */
  /** What the publish of a page of its own answers. */
  const inMain = async (name: string) => {
    const { key } = await workspace(name, [['notice', name]])
    const answer = await call(people.editor, 'POST', `${WORKSPACES}/${key}/publish`, {
      accept: await findings(key),
    })
    return answer.status
  }
  return {
    root,
    admin,
    db,
    people,
    call,
    ok,
    newPage,
    workspace,
    send,
    request,
    lastRequest,
    switchOf,
    turn,
    published,
    inMain,
  }
}

describe('what turning off says and sends (story 687)', () => {
  const rows = [
    { key: 'a', name: 'Spring', state: 'waiting', sentBy: 'Priya', alsoWaitingOn: ['Legal'] },
    { key: 'b', name: 'Gifts', state: 'sent-back', sentBy: 'Tom', alsoWaitingOn: [] },
    { key: 'c', name: 'Menu', state: 'waiting', sentBy: 'Ama', alsoWaitingOn: [] },
  ]
  test('each row says who sent it and where it stands', () => {
    expect(rows.map(waitingLine)).toEqual([
      'Sent by Priya · also waiting on Legal',
      'Sent by Tom · Sent back',
      'Sent by Ama · Waiting for approval',
    ])
  })
  test('ready once every workspace is decided, and for all, the configuration', () => {
    const picks = { a: 'accept', b: 'reject' }
    expect(turnOffReady({ waiting: rows, picks, configuration: 'keep', all: true })).toBe(false)
    const every = { ...picks, c: 'accept' }
    expect(turnOffReady({ waiting: rows, picks: every, configuration: '', all: true })).toBe(false)
    expect(turnOffReady({ waiting: rows, picks: every, configuration: 'keep', all: true })).toBe(
      true,
    )
    expect(turnOffReady({ waiting: rows, picks: every, configuration: '', all: false })).toBe(true)
    expect(turnOffReady({ waiting: [], picks: {}, configuration: '', all: false })).toBe(true)
    expect(
      turnOffBody({ waiting: rows, picks: every, configuration: 'remove', all: true }),
    ).toEqual({ on: false, accept: ['a', 'c'], reject: ['b'], configuration: 'remove' })
    expect(turnOffBody({ waiting: rows, picks: every, configuration: '', all: false })).toEqual({
      on: false,
      accept: ['a', 'c'],
      reject: ['b'],
    })
  })
  test('the view is titled by what is turned off', () => {
    expect(turnOffWords()).toEqual({ headline: 'Turn off workflows', action: 'Turn off workflows' })
    expect(turnOffWords('Legal')).toEqual({ headline: 'Turn off Legal', action: 'Turn off' })
    expect(mayTurnAll({ mayTurn: true, fixed: null })).toBe(true)
    expect(mayTurnAll({ mayTurn: true, fixed: false })).toBe(false)
    expect(mayTurnAll({ mayTurn: false, fixed: null })).toBe(false)
  })
  test('the switch is on unless stored off; the configuration wins', () => {
    expect(parseWorkflowsSwitch(undefined)).toEqual({ on: true, toggle: true, fixed: null })
    expect(parseWorkflowsSwitch('{"toggle":false}')).toEqual({
      on: false,
      toggle: false,
      fixed: null,
    })
    expect(parseWorkflowsSwitch('{"toggle":false,"fixed":true}').on).toBe(true)
    expect(parseWorkflowsSwitch('{"toggle":true,"fixed":false}').on).toBe(false)
    expect(parseWorkflowsSwitch('not json').on).toBe(true)
  })
})

describe(`a workflow's enabled, in its file (story 687)`, () => {
  test('read, written only when off, and no change to its version', () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'workflows-enabled-'))
    dirs.push(root)
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/notice.type.ts': type('notice', 'Notice'),
      'components/workflows/legal.ts': workflow('legal', 'Legal', 'notice', 'enabled: false,'),
    })
    const loaded = loadSchemaDirectory(join(root, 'schema'), {
      componentsDir: join(root, 'components'),
    })
    expect(loaded.problems).toEqual([])
    const legal = loaded.set.workflows?.[0]
    expect(legal?.enabled).toBe(false)
    if (!legal) return
    const { enabled: _off, ...on } = legal
    expect(canonicalWorkflow(legal)).toContain('enabled = false')
    expect(canonicalWorkflow(on)).not.toContain('enabled')
    expect(workflowVersion(legal)).toBe(workflowVersion(on))
  })
})

describe(`one workflow turned off (${dialectUnderTest}, story 687)`, () => {
  test('two workspaces waiting on it: one carries on under the other, one merges; on again covers from then on', async () => {
    aboutMain('1123')
    const s = await site()
    const both = await s.workspace('Spring campaign', [
      ['notice', 'Spring notice'],
      ['policy', 'Spring policy'],
    ])
    const alone = await s.workspace('Menu photos', [['notice', 'Menu']])
    await s.send(both.key)
    await s.send(alone.key)
    expect(await s.inMain('Refused while on')).toBe(409)

    const asked = await s.switchOf(s.admin, 'legal')
    expect(asked.waiting.map((w) => [w.name, w.state, w.alsoWaitingOn])).toEqual([
      ['Spring campaign', 'waiting', ['Editorial']],
      ['Menu photos', 'waiting', []],
    ])
    // Refused while one is not named, and by someone who may not change workflows.
    const undecided = await s.turn(s.admin, { on: false, accept: ['Spring campaign'] }, 'legal')
    expect(undecided.status).toBe(409)
    expect(((await undecided.json()) as { message: string }).message).toBe(
      SWITCH_WORDS.undecided(['Menu photos']),
    )
    expect((await s.turn(s.people.editor, { on: false }, 'legal')).status).toBe(403)

    const done = (await (
      await s.ok(
        await s.turn(s.admin, { on: false, accept: ['Spring campaign', 'Menu photos'] }, 'legal'),
      )
    ).json()) as { published: string[]; carriedOn: string[] }
    expect(done).toMatchObject({ published: ['Menu photos'], carriedOn: ['Spring campaign'] })
    expect(await s.published(alone.pages[0] as string)).toBe('Published')
    expect((await s.lastRequest(alone.key))?.outcome).toContain('Not approved')

    // The other carries on, its Legal part passed over.
    const carried = await s.request(both.key)
    expect(carried?.state).toBe('waiting')
    expect(
      carried?.workflows
        .map((w): [string, string] => [w.workflow.alias, w.state])
        .sort((a, b) => a[0].localeCompare(b[0])),
    ).toEqual([
      ['editorial', 'waiting'],
      ['legal', 'not-approved'],
    ])

    // Off, it covers nothing: written in its file, gone from what the gates read.
    expect(readFileSync(join(s.root, 'components/workflows/legal.ts'), 'utf8')).toContain(
      'enabled: false',
    )
    expect((await readWorkflows(s.db)).map((w) => w.workflow.alias)).toEqual(['editorial'])
    expect(await s.inMain('Allowed while off')).toBe(200)
    const listed = await s.admin.json<{ items: Array<{ alias: string; enabled?: boolean }> }>(
      `${APPROVALS}/workflows`,
    )
    expect(listed.items.find((w) => w.alias === 'legal')?.enabled).toBe(false)

    // The approval of the workflow left merges it.
    await s.ok(
      await s.call(s.people.legal, 'POST', `${APPROVALS}/workspace/${carried?.key}/approve`, {}),
    )
    expect((await s.lastRequest(both.key))?.state).toBe('published')

    // On again: it covers from then on.
    await s.ok(await s.turn(s.admin, { on: true }, 'legal'))
    expect(readFileSync(join(s.root, 'components/workflows/legal.ts'), 'utf8')).not.toContain(
      'enabled: false',
    )
    expect(await s.inMain('Refused again')).toBe(409)
  })

  test('nothing waiting: turned off at once; rejected, a workspace is sent back whole', async () => {
    const s = await site()
    const sent = await s.workspace('Gift cards', [['notice', 'Gifts']])
    await s.send(sent.key)
    await s.ok(await s.turn(s.admin, { on: false, reject: ['Gift cards'] }, 'legal'))
    expect((await s.lastRequest(sent.key))?.state).toBe('sent-back')
    // Off already: asked again, nothing waits on it.
    expect((await s.switchOf(s.admin, 'legal')).waiting).toEqual([])
    await s.ok(await s.turn(s.admin, { on: false }, 'editorial'))
    expect(await readWorkflows(s.db)).toEqual([])
  })
})

describe(`every workflow turned off (${dialectUnderTest}, story 687)`, () => {
  test('one workspace merged and one sent back; then every gate is open, and on again applies', async () => {
    aboutMain('1123')
    const s = await site()
    const merged = await s.workspace('Spring campaign', [['notice', 'Spring']])
    const back = await s.workspace('Gift cards', [['notice', 'Gifts']])
    await s.send(merged.key)
    await s.send(back.key)

    expect((await s.switchOf(s.admin)).waiting.map((w) => w.name)).toEqual([
      'Spring campaign',
      'Gift cards',
    ])
    expect((await s.turn(s.people.editor, { on: false, configuration: 'keep' })).status).toBe(403)
    const unchosen = await s.turn(s.admin, {
      on: false,
      accept: ['Spring campaign'],
      reject: ['Gift cards'],
    })
    expect(unchosen.status).toBe(400)
    expect(((await unchosen.json()) as { message: string }).message).toBe(
      SWITCH_WORDS.configuration,
    )

    const done = (await (
      await s.ok(
        await s.turn(s.admin, {
          on: false,
          accept: ['Spring campaign'],
          reject: ['Gift cards'],
          configuration: 'keep',
        }),
      )
    ).json()) as { published: string[]; sentBack: string[]; on: boolean }
    expect(done).toMatchObject({
      published: ['Spring campaign'],
      sentBack: ['Gift cards'],
      on: false,
    })
    expect(await s.published(merged.pages[0] as string)).toBe('Published')
    expect((await s.lastRequest(back.key))?.state).toBe('sent-back')
    const audit = await s.db.q
      .selectFrom('audit_entry')
      .select(['action', 'detail'])
      .where('action', '=', 'Workflows turned off')
      .execute()
    expect(audit).toHaveLength(1)
    expect(String(audit[0]?.detail)).toContain('kept')

    // Every gate open: what every gate reads is none, so an import leaves nothing out, Main
    // takes a covered change and the workspace merges with no send.
    expect(await readWorkflows(s.db)).toEqual([])
    const imported = await coveredInSet(s.db, [
      { key: crypto.randomUUID(), name: 'Imported', parent: null, typeAlias: 'notice' },
    ])
    expect(imported).toEqual({ carried: [], kept: [] })
    expect(await s.inMain('Open')).toBe(200)
    const sendNow = await s.call(s.people.editor, 'POST', `${WORKSPACES}/${back.key}/send`, {})
    expect(sendNow.status).toBe(409)
    expect((await s.admin.json<{ active: boolean }>(`${APPROVALS}/active`)).active).toBe(false)
    const inbox = await s.people.legal.json<{ items: Array<{ kind: string }> }>(
      `${INBOX}?show=everything`,
    )
    expect(inbox.items.filter((i) => i.kind === 'workspace' || i.kind === 'approval')).toEqual([])
    const review = await s.people.editor.json<{ review: unknown }>(
      `${WORKSPACES}/${back.key}/marks`,
    )
    expect(review.review ?? null).toBeNull()
    // Kept: the files stay, listed on the card.
    expect(existsSync(join(s.root, 'components/workflows/legal.ts'))).toBe(true)
    const listed = await s.admin.json<{ items: unknown[]; switch: { on: boolean } }>(
      `${APPROVALS}/workflows`,
    )
    expect(listed.items).toHaveLength(2)
    expect(listed.switch.on).toBe(false)

    // On again: kept workflows apply from then on, and nothing waiting is revived.
    await s.ok(await s.turn(s.admin, { on: true }))
    expect(await s.inMain('Closed again')).toBe(409)
    expect((await s.lastRequest(back.key))?.state).toBe('sent-back')
    expect((await s.switchOf(s.admin)).waiting.map((w) => [w.name, w.state])).toEqual([
      ['Gift cards', 'sent-back'],
    ])
  })

  test('a merge that cannot go ahead stops it, naming the workspace, and nothing changes', async () => {
    const s = await site()
    const reason = {
      'crombolo-without-approval': 'true',
      'crombolo-without-approval-reason': 'Fix',
    }
    const made = await s.ok(
      await s.call(s.admin, 'POST', `${V1}/document`, await s.newPage('notice', 'Hours'), reason),
      201,
    )
    const page = made.headers.get('umb-generated-resource') as string
    const ws = await s.ok(await s.call(s.people.editor, 'POST', WORKSPACES, { name: 'Hours' }), 201)
    const key = ((await ws.json()) as { key: string }).key
    const body = (text: string) => ({
      template: null,
      values: [{ alias: 'body', culture: null, segment: null, value: text }],
      variants: [{ culture: null, segment: null, name: 'Hours' }],
    })
    await s.ok(
      await s.call(s.people.editor, 'PUT', `${V1}/document/${page}`, body('workspace'), {
        'crombolo-workspace': key,
      }),
    )
    await s.send(key)
    await s.ok(await s.call(s.admin, 'PUT', `${V1}/document/${page}`, body('main'), reason))
    const refused = await s.turn(s.admin, { on: false, accept: ['Hours'], configuration: 'keep' })
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { message: string }).message).toBe(
      SWITCH_WORDS.blocked('Hours'),
    )
    expect((await s.switchOf(s.admin)).on).toBe(true)
    expect((await s.request(key))?.state).toBe('waiting')
  })

  test('Remove it: the workflow files go', async () => {
    const s = await site()
    await s.ok(await s.turn(s.admin, { on: false, configuration: 'remove' }))
    expect(existsSync(join(s.root, 'components/workflows/legal.ts'))).toBe(false)
    expect(existsSync(join(s.root, 'components/workflows/editorial.ts'))).toBe(false)
    expect((await s.admin.json<{ items: unknown[] }>(`${APPROVALS}/workflows`)).items).toHaveLength(
      0,
    )
  })
})

describe(`the site's configuration (${dialectUnderTest}, story 687)`, () => {
  test('workflows: false wins over the toggle, which shows it and cannot be turned', async () => {
    const s = await site({ workflows: false })
    const state = await s.switchOf(s.admin)
    expect(state).toMatchObject({ on: false, fixed: false, waiting: [] })
    expect(await s.inMain('Open')).toBe(200)
    const turned = await s.turn(s.admin, { on: true })
    expect(turned.status).toBe(409)
    expect(((await turned.json()) as { message: string }).message).toBe(SWITCH_WORDS.fixed)
    const listed = await s.admin.json<{ switch: { fixed: boolean | null; mayTurn: boolean } }>(
      `${APPROVALS}/workflows`,
    )
    expect(listed.switch).toMatchObject({ fixed: false, mayTurn: true })
  })
})

describe(`no approval webhook, never set up or turned off (${dialectUnderTest}, story 686)`, () => {
  const APPROVAL_EVENTS = [
    'Crombolo.ApprovalSent',
    'Crombolo.ApprovalStageReached',
    'Crombolo.ApprovalApproved',
    'Crombolo.ApprovalSentBack',
    'Crombolo.ApprovalWithdrawn',
    'Crombolo.ApprovalStalled',
    'Crombolo.ApprovalFinished',
    'Crombolo.ApprovalSkipped',
    'Crombolo.PublishedWithoutApproval',
  ]

  for (const [when, setUp] of [
    ['never set up', false],
    ['turned off', true],
  ] as const)
    test(`${when}: a workspace merges and Main publishes, heard, and nothing of approvals is`, async () => {
      const heard: string[] = []
      const receiver = Bun.serve({
        port: 0,
        fetch: async (request) => {
          heard.push(request.headers.get('webhook-event') ?? '')
          await request.text()
          return new Response('ok')
        },
      })
      try {
        const s = await site({ allowPrivateAddresses: true }, setUp)
        if (setUp) await s.ok(await s.turn(s.admin, { on: false, configuration: 'keep' }))
        await s.ok(
          await s.call(s.admin, 'POST', `${V1}/webhook`, {
            enabled: true,
            contentTypeKeys: [],
            headers: {},
            url: `${receiver.url}hook`,
            events: [...APPROVAL_EVENTS, 'Crombolo.WorkspacePublished', 'Crombolo.ContentPublish'],
          }),
          201,
        )
        const spring = await s.workspace('Spring', [['notice', 'Spring']])
        const send = await s.call(s.people.editor, 'POST', `${WORKSPACES}/${spring.key}/send`, {})
        expect(send.status).toBe(409)
        await s.ok(
          await s.call(s.people.editor, 'POST', `${WORKSPACES}/${spring.key}/publish`, {
            accept: [],
          }),
        )
        expect(await s.published(spring.pages[0] as string)).toBe('Published')

        // In Main, asked to skip with nothing to skip, a save and publish go ahead as ever.
        const made = await s.ok(
          await s.call(
            s.people.editor,
            'POST',
            `${V1}/document`,
            await s.newPage('notice', 'Hours'),
            {
              'crombolo-without-approval': 'true',
            },
          ),
          201,
        )
        const hours = made.headers.get('umb-generated-resource') as string
        await s.ok(
          await s.call(s.people.editor, 'PUT', `${V1}/document/${hours}/publish`, {
            publishSchedules: [{ culture: null }],
          }),
        )
        expect((await s.admin.json<{ active: boolean }>(`${APPROVALS}/active`)).active).toBe(false)
        const inbox = await s.people.legal.json<{ items: Array<{ kind: string }> }>(
          `${INBOX}?show=everything`,
        )
        expect(inbox.items.filter((i) => ['workspace', 'approval'].includes(i.kind))).toEqual([])

        await Bun.sleep(20)
        await s.admin.server.jobs.runWebhooks()
        expect(heard).toContain('Crombolo.WorkspacePublished')
        expect(heard).toContain('Crombolo.ContentPublish')
        expect(heard.filter((e) => APPROVAL_EVENTS.includes(e))).toEqual([])
      } finally {
        receiver.stop(true)
      }
    })
})
