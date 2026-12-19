/**
 * Story 656: a merge keeps to a page's open approval request as a direct save does: under
 * `lock` it is refused, under `withdraw` the request ends, and a publish it would send for
 * approval beside one already open is refused before anything is written. Since story 664 a
 * workspace a workflow covers reaches Main only by being sent for approval: sending rehearses
 * the merge, so these refusals come as it is sent, and the merge is the last approval's.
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

const API = `${BACKOFFICE}/crombolo/api/approvals`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const POLICY = `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const policy = pageType({
  name: 'Policy',
  allowAtRoot: true,
  properties: { body: { type: textarea, name: 'Body' } },
})
`

const LEGAL = `import { userGroup } from '@crombolo/crombolo/schema'

export const legal = userGroup({ name: 'legal', sections: ['site'] })
`

const workflow = (onEdit: string) => `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const timed = workflow({
  name: 'Timed sign-off',
  appliesTo: { contentTypes: [policy] },
  publishersMaySkip: false,
  scheduling: true,
  onEdit: '${onEdit}',
  stages: [{ alias: 'legal', approvers: ['legal'] }],
})
`

interface View {
  key: string
  state: string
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

async function site(onEdit: string) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'merge-approvals-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'schema/user-groups/legal.ts': LEGAL,
    'components/workflows/timed.ts': workflow(onEdit),
    'components/content-types/policy.type.ts': POLICY,
    'components/content-types/policy.tsx': 'export default () => <main />\n',
  })
  const admin = await signedInServer({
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
  const groups = new UserGroupRepository(admin.server.db)
  const writer = (await groups.byAlias('writer')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  expect(
    await groups.save({
      ...writer,
      key: ((await groups.byAlias('legal'))?.key as string) ?? crypto.randomUUID(),
      alias: 'legal',
      name: 'legal',
      sections: [...writer.sections, 'approvals'],
    }),
  ).toBe('saved')
  const editor = await signInAsGroup(admin, 'editor')
  const legal = await signInAsGroup(admin, 'legal')
  open.push(editor, legal)
  const typeKey = (await new ContentTypeRepository(admin.server.db).byAlias('policy'))
    ?.key as string
  const call = (who: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const values = (text: string) => [{ alias: 'body', culture: null, segment: null, value: text }]
  const page = async (name: string) => {
    const made = await call(editor, 'POST', `${V1}/document`, {
      documentType: { id: typeKey },
      template: null,
      parent: null,
      values: values(`${name} text`),
      variants: [{ culture: null, segment: null, name }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  /** Sent with a time an hour off, and approved: the request is scheduled. */
  const approvedFor = async (key: string, at: Date) => {
    const sent = await call(editor, 'POST', `${API}/page/${key}/send`, {
      action: 'publish',
      schedule: [{ culture: null, publishTime: at }],
    })
    expect(sent.status, await sent.clone().text()).toBe(200)
    const view = (await sent.json()) as View
    const approved = await call(legal, 'POST', `${API}/request/${view.key}/approve`, {})
    expect(approved.status, await approved.clone().text()).toBe(200)
  }
  /** The editor's own workspace, the page changed in it. */
  const changedIn = async (key: string, text: string) => {
    const made = await call(editor, 'POST', WORKSPACES, { name: `Change ${text}` })
    expect(made.status).toBe(201)
    const workspace = ((await made.json()) as { key: string }).key
    const saved = await call(
      editor,
      'PUT',
      `${V1}/document/${key}`,
      {
        template: null,
        values: values(text),
        variants: [{ culture: null, segment: null, name: 'Policy' }],
      },
      workspace,
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
    return workspace
  }
  const refusals = async (workspace: string) =>
    (await editor.json<{ refusals: string[] }>(`${WORKSPACES}/${workspace}/merge`)).refusals
  const merge = (workspace: string) =>
    call(editor, 'POST', `${WORKSPACES}/${workspace}/merge`, { accept: [] })
  /** Story 664: sent for approval, the merge rehearsed as it goes. */
  const send = (workspace: string) =>
    call(editor, 'POST', `${WORKSPACES}/${workspace}/send`, { accept: [] })
  /** Story 664: Legal approves the workspace, and its merge is made. */
  const approveWorkspace = (workspace: string) =>
    admin.server.fetch(
      new Request(
        `${ORIGIN}${REMOTE_API_PATH}/environments/production/approvals/workspaces/${workspace}/approve`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: legal.cookie() },
          body: '{}',
        },
      ),
    )
  const request = async (key: string) =>
    (await editor.json<{ request?: View; past: View[] }>(`${API}/page/${key}`)).request
  const body = async (key: string) =>
    (
      await admin.json<{ values: Array<{ alias: string; value: unknown }> }>(
        `${V1}/document/${key}`,
      )
    ).values.find((v) => v.alias === 'body')?.value
  const run = (now: Date) => admin.server.jobs.runScheduledPublishing(now)
  return {
    call,
    editor,
    page,
    approvedFor,
    changedIn,
    refusals,
    merge,
    send,
    approveWorkspace,
    request,
    body,
    run,
  }
}

const inAnHour = () => new Date(Date.now() + 3600_000)
const after = (date: Date) => new Date(date.getTime() + 1000)

describe(`a merge keeps to a page's approval (${dialectUnderTest}, story 656)`, () => {
  test('lock: a merge changing a scheduled, approved page is refused and nothing is written', async () => {
    const s = await site('lock')
    const key = await s.page('Locked')
    const at = inAnHour()
    await s.approvedFor(key, at)
    const workspace = await s.changedIn(key, 'unapproved words')
    expect((await s.refusals(workspace)).join(' ')).toContain('approved and will be published at')
    // Story 664: covered, it is not merged directly.
    const merged = await s.merge(workspace)
    expect(merged.status).toBe(409)
    expect(await merged.text()).toContain('A workflow covers this workspace: send it for approval.')
    const sent = await s.send(workspace)
    expect(sent.status).toBe(409)
    expect(await sent.text()).toContain('approved and will be published at')
    expect(await s.body(key)).toBe('Locked text')
    expect((await s.request(key))?.state).toBe('scheduled')
    await s.run(after(at))
    expect(await s.body(key)).toBe('Locked text')
  })

  test('withdraw: a merge changing a scheduled, approved page ends the request and its schedule', async () => {
    const s = await site('withdraw')
    const key = await s.page('Withdrawn')
    const at = inAnHour()
    await s.approvedFor(key, at)
    const workspace = await s.changedIn(key, 'merged words')
    const sent = await s.send(workspace)
    expect(sent.status, await sent.clone().text()).toBe(201)
    const merged = await s.approveWorkspace(workspace)
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(((await merged.json()) as { state: string }).state).toBe('merged')
    expect(await s.body(key)).toBe('merged words')
    expect(await s.request(key)).toBeUndefined()
    expect((await s.run(after(at))).published).toEqual([])
  })

  test('a merge that would send a page for approval beside an open request is refused first', async () => {
    const s = await site('approve-latest')
    const key = await s.page('Waiting')
    const sent = await s.call(s.editor, 'POST', `${API}/page/${key}/send`, { action: 'publish' })
    expect(sent.status, await sent.clone().text()).toBe(200)
    const workspace = await s.changedIn(key, 'published here')
    const published = await s.call(
      s.editor,
      'PUT',
      `${V1}/document/${key}/publish`,
      { publishSchedules: [{ culture: null }] },
      workspace,
    )
    expect(published.status, await published.clone().text()).toBe(200)
    expect((await s.refusals(workspace)).join(' ')).toContain('already waiting for approval')
    const refused = await s.send(workspace)
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('already waiting for approval')
    expect(await s.body(key)).toBe('Waiting text')
    expect((await s.request(key))?.state).not.toBe('withdrawn')
  })
})
