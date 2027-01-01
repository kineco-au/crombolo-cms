/** A site with approval workflows and someone in each part of one, for the stories about workspaces that wait (787, 788). */

import { expect } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { readAllWorkflows, UserGroupRepository, WORKFLOWS_KEY } from '@crombolo/data'
import { type EmailMessage, REMOTE_API_PATH } from '@crombolo/server'
import type { webhookPayload } from '../../packages/server/src/webhooks.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, signInAsGroup, V1 } from './harness.ts'
import { pagesInMain } from './in-main.ts'
import { SCHEMA_TS, writeFiles } from './schema-files.ts'
import { expectUndamaged } from './undamaged.ts'
import { siteOptions } from './waiting-options.ts'

export const API = `${BACKOFFICE}/crombolo/api`
export const WORKSPACES = `${API}/workspaces`

export const type = (
  alias: string,
  name: string,
) => `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  properties: {
    body: { type: textarea, name: 'Body' },
    more: { type: textarea, name: 'More' },
  },
})
`

export const workflow = (alias: string, name: string, typeAlias: string, group: string) =>
  `import { workflow } from '@crombolo/crombolo/schema'
import { ${typeAlias} } from '../../components/content-types/${typeAlias}.type.ts'

export const ${alias} = workflow({
  name: '${name}',
  appliesTo: { contentTypes: [${typeAlias}] },
  publishersMaySkip: true,
  scheduling: true,
  stages: [{ alias: '${group}', name: '${name} stage', approvers: ['${group}'], sendBack: 'editor' }],
})
`

export interface Shown {
  key: string
  state: string
  outcome: string | null
  changeKey: string | null
  publishAt: string | null
  heldBy: { name: string } | null
  approvedAt: string | null
  passedAt: string | null
  changedInMain?: string[]
  can: { withdraw: boolean; merge: boolean; reopen: boolean; mergeWithoutApproval: boolean }
}

const open: Harness[] = []
const dirs: string[] = []
/**
 * Closes the sites a test opened. Each test file gives it to its own `afterEach`: a hook made
 * here would be the first file's alone, where several run in one process.
 */
/** Fails where a test left any of the open sites damaged (story 940). */
export async function sitesUndamaged(): Promise<void> {
  for (const site of open) await expectUndamaged(site)
}

export async function closeSites(): Promise<void> {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}

/** Another server on the site's database and files, as one started again, or beside it. */
export async function another(root: string, sqliteFile: string) {
  const admin = await signedInServer({ keepDatabase: true, ...siteOptions(root, [], sqliteFile) })
  open.push(admin)
  return admin
}

export async function site(
  options: {
    sqliteFile?: string
    files?: Record<string, string>
    writesMain?: string
    cliTokens?: boolean
  } = {},
) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-waits-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/policy.type.ts': type('policy', 'Policy'),
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/content-types/notice.type.ts': type('notice', 'Notice'),
    'components/content-types/notice.tsx': 'export default () => <main />\n',
    'components/content-types/note.type.ts': type('note', 'Note'),
    'components/content-types/note.tsx': 'export default () => <main />\n',
    'components/workflows/legalReview.ts': workflow('legalReview', 'Legal', 'policy', 'legal'),
    'components/workflows/brandReview.ts': workflow('brandReview', 'Brand', 'notice', 'brand'),
    ...options.files,
  })
  const emails: EmailMessage[] = []
  const given = siteOptions(
    root,
    emails,
    options.sqliteFile ? join(root, options.sqliteFile) : undefined,
  )
  const admin = await signedInServer({
    ...given,
    config: { ...given.config, cliTokens: options.cliTokens ?? false },
    writesMain: options.writesMain,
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
        sections: [...writer.sections],
      }),
    ).toBe('saved')
  const people = {
    editor: await signInAsGroup(admin, 'editor'),
    other: await signInAsGroup(admin, 'editor', 'other@example.com'),
    writer: await signInAsGroup(admin, 'writer'),
    legal: await signInAsGroup(admin, 'legal'),
    brand: await signInAsGroup(admin, 'brand'),
  }
  open.push(...Object.values(people))
  const keyOf = async (who: Harness) => (await who.json<{ id: string }>(`${V1}/user/current`)).id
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
  const values = (body: string) => [{ alias: 'body', culture: null, segment: null, value: body }]
  const page = async (typeAlias: string, name: string) => {
    const [key] = await pagesInMain(
      admin,
      [{ type: typeAlias, name, values: { body: `${name} first` } }],
      { reason: 'Set up' },
    )
    return key as string
  }
  /** A page changed in the workspace; with none in Main, where `goAhead` goes past a scheduled one of it (story 817). */
  const edit = (
    key: string,
    text: string,
    workspace?: string,
    who: Harness = people.editor,
    goAhead = false,
  ) =>
    who.call(`${V1}/document/${key}`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        ...(goAhead ? { 'crombolo-accept': 'scheduled' } : {}),
      },
      body: JSON.stringify({
        template: null,
        values: values(text),
        variants: [{ culture: null, segment: null, name: text.split(' ')[0] as string }],
      }),
    })
  /** The editor's workspace with each page changed in it. */
  const workspace = async (name: string, pages: Array<[string, string]>) => {
    const made = await ok(await call(people.editor, 'POST', WORKSPACES, { name }), 201)
    const key = ((await made.json()) as { key: string }).key
    for (const [each, text] of pages) await ok(await edit(each, text, key))
    return key
  }
  const send = async (key: string, body: Record<string, unknown> = {}) => {
    const { findings } = await people.editor.json<{ findings: Array<{ id: string }> }>(
      `${WORKSPACES}/${key}/publish`,
    )
    return ok(
      await call(people.editor, 'POST', `${WORKSPACES}/${key}/send`, {
        accept: findings.map((f) => f.id),
        ...body,
      }),
      201,
    )
  }
  const remote = (by: Harness, method: string, path: string, body?: unknown) =>
    admin.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        method,
        headers: { 'content-type': 'application/json', cookie: by.cookie() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  const approve = async (by: Harness, key: string, body: unknown = {}) =>
    (await (
      await ok(await remote(by, 'POST', `approvals/workspaces/${key}/approve`, body))
    ).json()) as Shown
  const request = (key: string, who: Harness = people.editor) =>
    who.json<{ request: Shown | null; past: Shown[] }>(`${WORKSPACES}/${key}/request`)
  const viewOf = (key: string, who: Harness = people.editor) =>
    who.json<{
      state: string
      sent: boolean
      approvedAt: string | null
      mayPublish: boolean
      goLive?: { at: string; state: string; reason: string | null; by: { name: string } }
    }>(`${WORKSPACES}/${key}`)
  const merge = (who: Harness, key: string, body: unknown = {}) =>
    call(who, 'POST', `${WORKSPACES}/${key}/publish`, body)
  const inMain = async (key: string) => {
    const doc = await admin.json<{
      values: Array<{ alias: string; value: unknown }>
      variants: Array<{ state: string }>
    }>(`${V1}/document/${key}`)
    return {
      body: doc.values.find((v) => v.alias === 'body')?.value,
      state: doc.variants[0]?.state,
    }
  }
  const events = async () =>
    (
      await db.q
        .selectFrom('content_event')
        .select(['kind', 'facts'])
        .where('entity_type', '=', 'WorkspaceRequest')
        .orderBy('occurred_at')
        .orderBy('create_date')
        .execute()
    ).map((e) => ({
      alias: String(e.kind).replace('approval:', ''),
      facts: String(e.facts),
      said: (
        JSON.parse(String(e.facts)) as {
          webhook: Parameters<typeof webhookPayload>[0] & {
            workspaceApproval: {
              heldBy?: { name: string }
              by?: { name: string }
              publishAt?: string
            }
          }
        }
      ).webhook.workspaceApproval,
    }))
  const ready = async (who: Harness) =>
    (
      await who.json<{ items: Array<{ kind: string; workspace?: { key: string } }> }>(
        `${API}/inbox`,
      )
    ).items
      .filter((i) => i.kind === 'ready')
      .map((i) => i.workspace?.key)
  const share = async (key: string, who: Harness) =>
    ok(
      await call(people.editor, 'POST', `${WORKSPACES}/${key}/members`, {
        userKey: await keyOf(who),
      }),
      200,
    )
  return {
    admin,
    root,
    db,
    emails,
    people,
    keyOf,
    call,
    ok,
    page,
    edit,
    workspace,
    send,
    remote,
    approve,
    request,
    viewOf,
    merge,
    inMain,
    events,
    ready,
    share,
  }
}

export type Site = Awaited<ReturnType<typeof site>>

/** A workflow synced since, over this type. */
export async function cover(s: Site, typeAlias: string, name: string) {
  const all = await readAllWorkflows(s.db)
  const [like] = all
  if (!like) throw new Error('No workflow is synced.')
  const text = JSON.stringify(like)
  const {
    alias,
    name: called,
    appliesTo,
  } = like.workflow as unknown as {
    alias: string
    name: string
    appliesTo: { contentTypes: string[] }
  }
  const made = JSON.parse(
    text
      .replaceAll(`"${alias}"`, '"notesReview"')
      .replaceAll(`"${called}"`, JSON.stringify(name))
      .replaceAll(`"${appliesTo.contentTypes[0]}"`, `"${typeAlias}"`),
  )
  await s.db.q
    .updateTable('key_value')
    .set({ value: JSON.stringify([...all, made]) })
    .where('key', '=', WORKFLOWS_KEY)
    .execute()
}
