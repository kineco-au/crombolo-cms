/**
 * Story 666: a workspace's request in the Inbox, one item however many of its workflows wait
 * on the person, with each workflow's changes grouped and each item marked accepted or
 * rejected. A mark is the stage's: every approver there sees it and the latest stands. Any
 * rejection at a stage refuses its approval, on the server too; sending back carries the
 * marks to whoever works in it. An approver not in the workspace compares its changes.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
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

const workflow = (alias: string, name: string, typeAlias: string, group: string) =>
  `import { workflow } from '@crombolo/crombolo/schema'
import { ${typeAlias} } from '../../components/content-types/${typeAlias}.type.ts'

export const ${alias} = workflow({
  name: '${name}',
  appliesTo: { contentTypes: [${typeAlias}] },
  publishersMaySkip: false,
  stages: [{ alias: '${group}', name: '${name} stage', approvers: ['${group}'], sendBack: 'editor' }],
})
`

interface Item {
  kind: string
  key: string
  name: string
  does: string[]
  where: string[]
  mark: { mark: string; note: string | null; by: { name: string }; changedSince: boolean } | null
}

interface InFull {
  key: string
  state: string
  note: string | null
  sentBy: { name: string }
  workspace: { key: string; name: string }
  workflows: Array<{ key: string; workflow: { name: string }; state: string }>
  groups: Array<{ key: string; workflow: { name: string }; mine: boolean; items: Item[] }>
  uncovered: Item[]
  rejected: number
  marks: Array<{ item: { name: string }; mark: string; note: string | null }>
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

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-marks-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/policy.type.ts': type('policy', 'Policy'),
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/content-types/notice.type.ts': type('notice', 'Notice'),
    'components/content-types/notice.tsx': 'export default () => <main />\n',
    'components/content-types/leaflet.type.ts': type('leaflet', 'Leaflet'),
    'components/content-types/leaflet.tsx': 'export default () => <main />\n',
    'components/content-types/note.type.ts': type('note', 'Note'),
    'components/content-types/note.tsx': 'export default () => <main />\n',
    'components/workflows/legalReview.ts': workflow('legalReview', 'Legal', 'policy', 'legal'),
    'components/workflows/brandReview.ts': workflow('brandReview', 'Brand', 'notice', 'brand'),
    'components/workflows/leafletReview.ts': workflow(
      'leafletReview',
      'Leaflets',
      'leaflet',
      'legal',
    ),
  })
  const admin = await signedInServer({
    // Story 669: its pages are made in Main, as a site an upgrade finds has them.
    server: { asBefore669: true },
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      workspaces: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
    },
  })
  open.push(admin)
  const db = admin.server.db
  const groups = new UserGroupRepository(db)
  const writer = (await groups.byAlias('writer')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  for (const alias of ['legal', 'brand'])
    expect(
      await groups.save({
        ...writer,
        key: crypto.randomUUID(),
        alias,
        name: alias,
        sections: [...writer.sections, 'approvals'],
      }),
    ).toBe('saved')
  const people = {
    editor: await signInAsGroup(admin, 'editor'),
    other: await signInAsGroup(admin, 'editor', 'other@example.com'),
    legal: await signInAsGroup(admin, 'legal'),
    legal2: await signInAsGroup(admin, 'legal', 'legal2@example.com'),
    brand: await signInAsGroup(admin, 'brand'),
  }
  open.push(...Object.values(people))
  const types = new ContentTypeRepository(db)
  const call = (who: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (response: Response, status = 200) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  const values = (text: string) => [{ alias: 'body', culture: null, segment: null, value: text }]
  const page = async (typeAlias: string, name: string) => {
    const made = await ok(
      await call(admin, 'POST', `${V1}/document`, {
        documentType: { id: (await types.byAlias(typeAlias))?.key },
        template: null,
        parent: null,
        values: values(`${name} first`),
        variants: [{ culture: null, segment: null, name }],
      }),
      201,
    )
    return made.headers.get('umb-generated-resource') as string
  }
  const edit = (key: string, name: string, text: string, workspace: string) =>
    call(
      people.editor,
      'PUT',
      `${V1}/document/${key}`,
      {
        template: null,
        values: values(text),
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    )
  const publish = (key: string, workspace: string) =>
    call(
      people.editor,
      'PUT',
      `${V1}/document/${key}/publish`,
      { publishSchedules: [{ culture: null }] },
      workspace,
    )
  /** The editor's workspace with each page changed and published in it. */
  const workspace = async (name: string, pages: Array<[string, string]>) => {
    const made = await ok(await call(people.editor, 'POST', WORKSPACES, { name }), 201)
    const key = ((await made.json()) as { key: string }).key
    for (const [page, text] of pages) await change(key, page, text)
    return key
  }
  const change = async (key: string, page: string, text: string) => {
    const shown = await admin.json<{ variants: Array<{ name: string }> }>(`${V1}/document/${page}`)
    await ok(await edit(page, shown.variants[0]?.name as string, text, key))
    await ok(await publish(page, key))
  }
  const send = async (key: string, note?: string) => {
    const findings = (
      await people.editor.json<{ findings: Array<{ id: string }> }>(`${WORKSPACES}/${key}/merge`)
    ).findings.map((f) => f.id)
    const sent = await ok(
      await call(people.editor, 'POST', `${WORKSPACES}/${key}/send`, {
        accept: findings,
        ...(note ? { note } : {}),
      }),
      201,
    )
    return ((await sent.json()) as { key: string }).key
  }
  const inFull = async (who: Harness, request: string) =>
    who.json<InFull>(`${APPROVALS}/workspace/${request}`)
  const mark = (who: Harness, request: string, body: Record<string, unknown>) =>
    call(who, 'POST', `${APPROVALS}/workspace/${request}/mark`, body)
  const decide = (who: Harness, request: string, verb: string, body: unknown = {}) =>
    call(who, 'POST', `${APPROVALS}/workspace/${request}/${verb}`, body)
  const remote = (by: Harness, method: string, path: string, body?: unknown) =>
    admin.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        method,
        headers: { 'content-type': 'application/json', cookie: by.cookie() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  return { admin, people, call, ok, page, workspace, change, send, inFull, mark, decide, remote }
}

const group = (full: InFull, name: string) =>
  full.groups.find((g) => g.workflow.name === name) as InFull['groups'][number]

describe(`a request in the Inbox, with each item marked (${dialectUnderTest}, story 666)`, () => {
  test('its approver reads who sent it, each workflow with its items, and what none covers', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const banner = await s.page('notice', 'Banner')
    const memo = await s.page('note', 'Memo')
    const key = await s.workspace('Spring campaign', [
      [privacy, 'Privacy new'],
      [banner, 'Banner new'],
      [memo, 'Memo new'],
    ])
    const request = await s.send(key, 'Ready for Monday')

    const full = await s.inFull(s.people.legal, request)
    expect(full.state).toBe('waiting')
    expect(full.note).toBe('Ready for Monday')
    expect(full.sentBy.name).toBe('editor@example.com')
    expect(full.workspace.name).toBe('Spring campaign')
    expect(full.groups.map((g) => [g.workflow.name, g.mine]).sort()).toEqual([
      ['Brand', false],
      ['Legal', true],
    ])
    expect(group(full, 'Legal').items.map((i) => [i.name, i.does, i.where, i.mark])).toEqual([
      ['Privacy', ['change', 'publish'], [], null],
    ])
    expect(group(full, 'Brand').items.map((i) => i.name)).toEqual(['Banner'])
    expect(full.uncovered.map((i) => i.name)).toEqual(['Memo'])
    expect(full.rejected).toBe(0)

    // Someone neither deciding it nor in it does not read it.
    const other = await s.call(s.people.other, 'GET', `${APPROVALS}/workspace/${request}`)
    expect(other.status).toBe(403)
  })

  test('a mark is the stage’s: every approver there sees it, the latest stands, and it is kept', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Stage marks', [[privacy, 'Privacy new']])
    const request = await s.send(key)

    await s.ok(
      await s.mark(s.people.legal, request, {
        item: privacy,
        mark: 'rejected',
        note: 'Wrong year',
      }),
    )
    const seen = await s.inFull(s.people.legal2, request)
    expect(group(seen, 'Legal').items[0]?.mark).toMatchObject({
      mark: 'rejected',
      note: 'Wrong year',
      by: { name: 'legal@example.com' },
      changedSince: false,
    })
    expect(seen.rejected).toBe(1)

    // By its name, the latest standing; an acceptance says nothing of a note.
    await s.ok(
      await s.mark(s.people.legal2, request, { item: 'Privacy', mark: 'accepted', note: 'x' }),
    )
    const again = await s.inFull(s.people.legal, request)
    expect(group(again, 'Legal').items[0]?.mark).toMatchObject({
      mark: 'accepted',
      note: null,
      by: { name: 'legal2@example.com' },
    })
    expect(again.rejected).toBe(0)

    // Taken away.
    await s.ok(await s.mark(s.people.legal, request, { item: privacy, mark: null }))
    expect(group(await s.inFull(s.people.legal, request), 'Legal').items[0]?.mark).toBeNull()
  })

  test('only an item of a workflow the approver decides is marked', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const banner = await s.page('notice', 'Banner')
    const memo = await s.page('note', 'Memo')
    const key = await s.workspace('Others', [
      [privacy, 'Privacy new'],
      [banner, 'Banner new'],
      [memo, 'Memo new'],
    ])
    const request = await s.send(key)
    for (const item of [banner, memo]) {
      const refused = await s.mark(s.people.legal, request, { item, mark: 'accepted' })
      expect(refused.status).toBe(403)
      expect(((await refused.json()) as { message: string }).message).toContain(
        'is not under a workflow you decide.',
      )
    }
    const nobody = await s.mark(s.people.other, request, { item: privacy, mark: 'accepted' })
    expect(nobody.status).toBe(403)
    const missing = await s.mark(s.people.legal, request, { item: 'Nothing', mark: 'accepted' })
    expect(missing.status).toBe(404)
  })

  test('a rejection refuses approval on the server; sending back carries the marks', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const terms = await s.page('policy', 'Terms')
    const banner = await s.page('notice', 'Banner')
    const key = await s.workspace('Refused', [
      [privacy, 'Privacy new'],
      [terms, 'Terms new'],
      [banner, 'Banner new'],
    ])
    const request = await s.send(key)
    await s.ok(await s.mark(s.people.legal, request, { item: privacy, mark: 'accepted' }))
    await s.ok(
      await s.mark(s.people.legal, request, { item: terms, mark: 'rejected', note: 'Too long' }),
    )

    for (const who of [s.people.legal, s.people.legal2]) {
      const refused = await s.decide(who, request, 'approve')
      expect(refused.status).toBe(409)
      expect(((await refused.json()) as { message: string }).message).toBe(
        '1 rejected: the whole workspace goes back',
      )
    }
    const byRemote = await s.remote(s.people.legal, 'POST', 'approvals/workspaces/Refused/approve')
    expect(byRemote.status).toBe(409)
    // Another workflow's stage has no rejection of its own.
    await s.ok(await s.decide(s.people.brand, request, 'approve'))

    const back = await s.ok(
      await s.decide(s.people.legal, request, 'send-back', { note: 'Two things' }),
    )
    expect(((await back.json()) as InFull).state).toBe('sent-back')
    const owner = await s.people.editor.json<{ past: InFull[] }>(`${WORKSPACES}/${key}/request`)
    expect(
      owner.past[0]?.marks
        .map((m) => [m.item.name, m.mark, m.note])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ).toEqual([
      ['Privacy', 'accepted', null],
      ['Terms', 'rejected', 'Too long'],
    ])
  })

  test('a mark carries to the next round; one on an item changed since no longer refuses', async () => {
    const s = await site()
    const terms = await s.page('policy', 'Terms')
    const key = await s.workspace('Rounds', [[terms, 'Terms new']])
    const first = await s.send(key)
    await s.ok(
      await s.mark(s.people.legal, first, { item: terms, mark: 'rejected', note: 'Too long' }),
    )
    await s.ok(await s.decide(s.people.legal, first, 'send-back'))

    // Sent again untouched: the rejection still stands.
    const second = await s.send(key)
    const untouched = await s.inFull(s.people.legal, second)
    expect(group(untouched, 'Legal').items[0]?.mark).toMatchObject({
      mark: 'rejected',
      changedSince: false,
    })
    expect((await s.decide(s.people.legal, second, 'approve')).status).toBe(409)
    await s.ok(await s.decide(s.people.legal, second, 'send-back'))

    // Changed, then sent: the old mark is shown changed since, and refuses nothing.
    await s.change(key, terms, 'Terms shorter')
    const third = await s.send(key)
    const changed = await s.inFull(s.people.legal, third)
    expect(group(changed, 'Legal').items[0]?.mark).toMatchObject({
      mark: 'rejected',
      changedSince: true,
    })
    expect(changed.rejected).toBe(0)
    const approved = await s.ok(await s.decide(s.people.legal, third, 'approve'))
    expect(((await approved.json()) as InFull).state).toBe('merged')
  })

  test('the Inbox lists one item per workspace request and counts it once', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const flyer = await s.page('leaflet', 'Flyer')
    const key = await s.workspace('Twice asked', [
      [privacy, 'Privacy new'],
      [flyer, 'Flyer new'],
    ])
    const request = await s.send(key)

    const waiting = await s.people.legal.json<{
      total: number
      items: Array<{ kind: string; key: string; workflows: Array<{ name: string }> }>
    }>(`${INBOX}?skip=0&take=25`)
    expect(waiting.total).toBe(1)
    expect(waiting.items.map((i) => [i.kind, i.key])).toEqual([['workspace', request]])
    expect(waiting.items[0]?.workflows.map((w) => w.name).sort()).toEqual(['Leaflets', 'Legal'])
    const listed = await s.people.legal.json<{
      total: number
      counts: Record<string, number>
      items: Array<{ kind: string; workspace: { name: string }; state: string }>
    }>(`${INBOX}?show=you&kind=approval&skip=0&take=25`)
    expect(listed.counts.approval).toBe(1)
    expect(listed.items.map((i) => [i.kind, i.workspace.name, i.state])).toEqual([
      ['workspace', 'Twice asked', 'waiting'],
    ])
    // Nobody at the brand stage is asked.
    expect((await s.people.brand.json<{ total: number }>(`${INBOX}?skip=0&take=0`)).total).toBe(0)
    // Once decided it waits on nobody, and is done.
    await s.ok(await s.decide(s.people.legal, request, 'send-back'))
    expect((await s.people.legal.json<{ total: number }>(`${INBOX}?skip=0&take=0`)).total).toBe(0)
    const done = await s.people.legal.json<{ items: Array<{ kind: string; state: string }> }>(
      `${INBOX}?show=done&kind=approval&skip=0&take=25`,
    )
    expect(done.items.map((i) => [i.kind, i.state])).toEqual([['workspace', 'sent-back']])
  })

  test('an approver not in it compares its changes while it waits or is sent back, and no longer after', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Looked at', [[privacy, 'Privacy new']])
    const request = await s.send(key)
    const diff = `${WORKSPACES}/${key}/changes/diff?page=${privacy}`
    const seen = await s.ok(await s.call(s.people.legal, 'GET', diff))
    expect(((await seen.json()) as { cards: unknown[] }).cards.length).toBeGreaterThan(0)
    expect((await s.call(s.people.other, 'GET', diff)).status).toBe(404)
    // Looking is not changing it: to anyone not in it, nothing else is there.
    const write = await s.call(s.people.legal, 'POST', `${WORKSPACES}/${key}/withdraw`)
    expect(write.status).toBe(404)
    // Story 675: sent back, its approvers still look, to talk in its comments.
    await s.ok(await s.decide(s.people.legal, request, 'send-back'))
    await s.ok(await s.call(s.people.legal, 'GET', diff))
    expect((await s.call(s.people.editor, 'DELETE', `${WORKSPACES}/${key}`)).status).toBe(204)
    expect((await s.call(s.people.legal, 'GET', diff)).status).toBe(404)
  })

  test('the command line’s routes show the groups and set a mark', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('By remote', [[privacy, 'Privacy new']])
    await s.send(key)
    const shown = await s.ok(
      await s.remote(s.people.legal, 'GET', 'approvals/workspaces/By%20remote'),
    )
    expect(group((await shown.json()) as InFull, 'Legal').items.map((i) => i.name)).toEqual([
      'Privacy',
    ])
    const marked = await s.ok(
      await s.remote(s.people.legal, 'POST', 'approvals/workspaces/By%20remote/mark', {
        item: 'Privacy',
        mark: 'rejected',
        note: 'No',
      }),
    )
    expect(((await marked.json()) as InFull).rejected).toBe(1)
    const bad = await s.remote(s.people.legal, 'POST', 'approvals/workspaces/By%20remote/mark', {
      item: 'Privacy',
      mark: 'maybe',
    })
    expect(bad.status).toBe(400)
    expect((await s.remote(s.people.legal, 'GET', 'approvals/workspaces/Nowhere')).status).toBe(404)
  })
})

interface Review {
  sent: boolean
  review: {
    items: Array<{
      kind: string
      key: string
      name: string
      workflows: Array<{ name: string }>
      mark: {
        mark: string
        note: string | null
        by: { name: string }
        workflow: { name: string }
        stage: { name: string }
        changedSince: boolean
      } | null
    }>
  } | null
}

const reviewed = (marks: Review, key: string) =>
  marks.review?.items.find((i) => i.key === key) as NonNullable<Review['review']>['items'][number]

describe(`the workspace shows what was accepted and rejected (${dialectUnderTest}, story 667)`, () => {
  test('marks carry across two rounds: untouched stays, edited shows changed since', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const terms = await s.page('policy', 'Terms')
    const memo = await s.page('note', 'Memo')
    const key = await s.workspace('Two rounds', [
      [privacy, 'Privacy new'],
      [terms, 'Terms new'],
      [memo, 'Memo new'],
    ])
    const marksOf = async () => s.people.editor.json<Review>(`${WORKSPACES}/${key}/marks`)
    // Never sent: nothing reviewed.
    expect((await marksOf()).review).toBeNull()

    const first = await s.send(key)
    await s.ok(await s.mark(s.people.legal, first, { item: privacy, mark: 'accepted' }))
    await s.ok(
      await s.mark(s.people.legal, first, { item: terms, mark: 'rejected', note: 'Too long' }),
    )
    // Everyone in the workspace sees the marks as they are made.
    const waiting = await marksOf()
    expect(waiting.sent).toBe(true)
    expect(reviewed(waiting, terms).mark?.mark).toBe('rejected')
    await s.ok(await s.decide(s.people.legal, first, 'send-back'))

    const back = await marksOf()
    expect(back.sent).toBe(false)
    expect(reviewed(back, privacy)).toMatchObject({
      name: 'Privacy',
      workflows: [{ name: 'Legal' }],
      mark: { mark: 'accepted', note: null, changedSince: false, workflow: { name: 'Legal' } },
    })
    expect(reviewed(back, terms)).toMatchObject({
      mark: {
        mark: 'rejected',
        note: 'Too long',
        by: { name: 'legal@example.com' },
        stage: { name: 'Legal stage' },
        changedSince: false,
      },
    })
    expect(reviewed(back, memo)).toMatchObject({ workflows: [], mark: null })

    // The owner edits the rejected page: it is changed since; the accepted one is not.
    await s.change(key, terms, 'Terms shorter')
    const edited = await marksOf()
    expect(reviewed(edited, terms).mark).toMatchObject({ mark: 'rejected', changedSince: true })
    expect(reviewed(edited, privacy).mark).toMatchObject({ mark: 'accepted', changedSince: false })

    // Sent again: the approver sees the untouched acceptance standing and the rest changed.
    const second = await s.send(key)
    const full = await s.inFull(s.people.legal, second)
    const items = group(full, 'Legal').items
    expect(items.find((i) => i.key === privacy)?.mark).toMatchObject({
      mark: 'accepted',
      changedSince: false,
    })
    expect(items.find((i) => i.key === terms)?.mark).toMatchObject({
      mark: 'rejected',
      changedSince: true,
    })
    expect(full.rejected).toBe(0)
    const approved = await s.ok(await s.decide(s.people.legal, second, 'approve'))
    expect(((await approved.json()) as InFull).state).toBe('merged')
  })

  test('an approver looks round the waiting workspace in the back office, read only', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Looked round', [[privacy, 'Privacy new']])
    const request = await s.send(key)

    // Listed to the approver, to look round it; not to someone else.
    const listed = await s.people.legal.json<{
      items: Array<{ key: string; member: boolean; reviewing?: boolean }>
    }>(WORKSPACES)
    expect(listed.items.find((w) => w.key === key)).toMatchObject({
      member: false,
      reviewing: true,
    })
    const others = await s.people.other.json<{ items: Array<{ key: string }> }>(WORKSPACES)
    expect(others.items.some((w) => w.key === key)).toBe(false)

    // Its pages as the workspace has them, its marks and its request.
    const page = await s.ok(
      await s.call(s.people.legal, 'GET', `${V1}/document/${privacy}`, undefined, key),
    )
    expect(JSON.stringify(await page.json())).toContain('Privacy new')
    const marks = await s.ok(await s.call(s.people.legal, 'GET', `${WORKSPACES}/${key}/marks`))
    expect(((await marks.json()) as Review).sent).toBe(true)
    const asked = await s.ok(await s.call(s.people.legal, 'GET', `${WORKSPACES}/${key}/request`))
    expect(((await asked.json()) as { request: { key: string } }).request.key).toBe(request)

    // Marking there is marking the request.
    await s.ok(
      await s.mark(s.people.legal, request, { item: privacy, mark: 'rejected', note: 'No' }),
    )
    const seen = (await (
      await s.call(s.people.legal, 'GET', `${WORKSPACES}/${key}/marks`)
    ).json()) as Review
    expect(reviewed(seen, privacy).mark).toMatchObject({ mark: 'rejected', note: 'No' })
    expect(group(await s.inFull(s.people.legal, request), 'Legal').items[0]?.mark?.mark).toBe(
      'rejected',
    )

    // Nothing is changed by looking, and nobody else looks.
    const write = await s.call(
      s.people.legal,
      'PUT',
      `${V1}/document/${privacy}`,
      {
        template: null,
        values: [{ alias: 'body', culture: null, segment: null, value: 'x' }],
        variants: [{ culture: null, segment: null, name: 'Privacy' }],
      },
      key,
    )
    expect(write.status).toBe(404)
    expect(
      (await s.call(s.people.other, 'GET', `${V1}/document/${privacy}`, undefined, key)).status,
    ).toBe(404)

    // Story 675: sent back, it is still looked round; once discarded, it is not.
    await s.ok(await s.decide(s.people.legal, request, 'send-back'))
    await s.ok(await s.call(s.people.legal, 'GET', `${V1}/document/${privacy}`, undefined, key))
    expect((await s.call(s.people.editor, 'DELETE', `${WORKSPACES}/${key}`)).status).toBe(204)
    expect(
      (await s.call(s.people.legal, 'GET', `${V1}/document/${privacy}`, undefined, key)).status,
    ).toBe(404)
    expect((await s.call(s.people.legal, 'GET', `${WORKSPACES}/${key}/marks`)).status).toBe(404)
  })
})
