/**
 * Story 786: a merge asks no question of an extension's or the site's own. What is left of the
 * questions stops nothing: `mergeChoices` in a config or an extension is ignored and named,
 * answers a request still carries are ignored, and a workspace sent with some is approved and
 * merged as any other.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ChangeRepository, ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import {
  bundlesWithMergeChoices,
  LOG_FILE_PREFIX,
  loadConfig,
  mergeChoicesIgnored,
  REMOTE_API_PATH,
  retiredSettingAdvice,
  retiredSettings,
  type ServerBundle,
} from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { publishWorkspaces } from '../packages/cli/src/support/workspace-commands.ts'
import { siteDeclaring } from './support/bundles.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { cli, type LocalSite, localSite, serveSite } from './support/local-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const CONFIG_NAME = 'mergeChoices (crombolo.config.ts)'
const CONFIG_SAYS = `${CONFIG_NAME} is no longer read: ${retiredSettingAdvice(CONFIG_NAME)}.`

const ANSWERS = { 'releases.release': 'wait', 'site.when': 'later' }

const RELEASES = `export function releases() {
  return {
    id: 'releases',
    section: 'settings',
    capabilities: [],
    mergeChoices: [
      {
        key: 'release',
        label: 'Release',
        options: [{ key: 'now', label: 'Publish now' }, { key: 'wait', label: 'Wait' }],
        default: 'now',
      },
    ],
  }
}
`
const releasesPackage = {
  '@acme/releases': {
    json: {
      exports: './index.js',
      crombolo: { id: 'releases', name: 'Releases', server: 'releases', permissions: {} },
    },
    files: { 'index.js': RELEASES },
  },
}

const logged = (logsDir: string) =>
  readdirSync(logsDir)
    .filter((file) => file.startsWith(LOG_FILE_PREFIX))
    .flatMap((file) => readFileSync(join(logsDir, file), 'utf8').split('\n'))
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as { '@l'?: string; name?: string; ignored?: string })

describe('what is left of mergeChoices is named (story 786)', () => {
  test('in the config, whatever it holds', () => {
    for (const mergeChoices of [[], 'nonsense', [{ key: 'release' }]])
      expect(retiredSettings(loadConfig({ mergeChoices } as object))).toEqual([CONFIG_NAME])
    expect(retiredSettings(loadConfig({}))).toEqual([])
  })

  test('in an extension, by what it declares or by its source', () => {
    const root = siteDeclaring('merge-choices-left-scan', {})
    try {
      writeFiles(root, {
        'asks/index.js': RELEASES,
        'quiet/index.js': 'export const quiet = () => ({ id: "quiet", capabilities: [] })\n',
      })
      expect(
        bundlesWithMergeChoices(
          [{ id: 'wired', mergeChoices: [] } as { id: string }, { id: 'plain' }],
          [
            { id: 'asks', directory: join(root, 'asks') },
            { id: 'quiet', directory: join(root, 'quiet') },
          ],
        ),
      ).toEqual(['wired', 'asks'])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('a site and an extension that still have it (story 786)', () => {
  let here: LocalSite
  const extensions = { releases: { grant: [], timeoutMs: 5000 } }
  const run = (...args: string[]) => cli(here, args, { CROMBOLO_WORKSPACES: 'true' })

  beforeAll(() => {
    here = localSite(
      'merge-choices-left-cli',
      siteDeclaring('merge-choices-left-cli', releasesPackage),
    )
    writeFileSync(
      join(here.dir, 'crombolo.config.ts'),
      `export default { extensions: ${JSON.stringify(extensions)}, mergeChoices: [{ key: 'when' }] }\n`,
    )
    const synced = run('types', 'sync')
    expect(synced.code, synced.err).toBe(0)
  }, 60_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('start, and are named in the log', async () => {
    const logsDir = join(here.dir, 'logs')
    const h = await serveSite(
      here,
      {
        extensions,
        logsDir,
        mergeChoices: [{ key: 'when' }],
      } as object,
      {},
      { eachPublished: true },
    )
    try {
      const { items } = await h.json<{ items: Array<{ id: string; couldNotStart?: string }> }>(
        `${BACKOFFICE}/crombolo/api/bundles/installed`,
      )
      expect(items.find((one) => one.id === 'releases')?.couldNotStart).toBeFalsy()
    } finally {
      await h.db.close()
    }
    const lines = logged(logsDir)
    expect(lines.find((one) => one.name === CONFIG_NAME)?.['@l']).toBe('Warning')
    expect(lines.find((one) => one.ignored === mergeChoicesIgnored('releases'))?.['@l']).toBe(
      'Warning',
    )
  }, 60_000)

  test('are named by crombolo status, which finds no problem in them', () => {
    const said = run('status')
    expect(said.out).toContain(CONFIG_SAYS)
    expect(said.out).toContain(mergeChoicesIgnored('releases'))
    const status = JSON.parse(run('status', '-o', 'json').out) as {
      warnings: string[]
      problems: string[]
    }
    expect(status.warnings).toEqual([CONFIG_SAYS, mergeChoicesIgnored('releases')])
    expect(status.problems.join('\n')).not.toContain('mergeChoices')
  }, 60_000)

  test('are named by crombolo upgrade check, which they do not block', () => {
    const said = run('upgrade', 'check')
    expect(said.out).toContain(CONFIG_NAME)
    expect(said.out).toContain(mergeChoicesIgnored('releases'))
    expect(JSON.parse(run('upgrade', 'check', '-o', 'json').out)).toMatchObject({
      blocking: false,
      retiredSettings: [CONFIG_NAME],
      mergeChoices: ['releases'],
    })
  }, 60_000)

  test('--choice is refused by every command that took it, and approvals choose is gone', () => {
    for (const command of [
      ['workspace', 'publish', 'x'],
      ['workspace', 'send', 'x'],
      ['content', 'publish', '/x', '--workspace', 'W'],
      ['content', 'unpublish', '/x', '--workspace', 'W'],
      ['content', 'update', '/x', '--workspace', 'W'],
      ['translation', 'merge', 'x'],
      ['site', 'apply', 'x'],
      ['site', 'import', 'x'],
    ]) {
      const refused = run(...command, '--choice', 'releases.release=wait')
      expect(refused.code, command.join(' ')).toBe(ERROR_KINDS.usage.exitCode)
      expect(refused.err, command.join(' ')).toContain('--choice')
    }
    const chose = run('approvals', 'choose', 'x')
    expect(chose.code).toBe(ERROR_KINDS.usage.exitCode)
  }, 120_000)
})

test('the command line merges asking nothing, and a site’s refusal is a usage error (story 786)', async () => {
  const io = { say: () => {} } as never
  const sent: unknown[] = []
  const answering = (status: number, body: unknown) =>
    ({
      call: async (_method: string, _path: string, asked: unknown) => {
        sent.push(asked)
        return Response.json(body, { status })
      },
      json: async () => ({ pages: [] }),
    }) as never
  const merged = await publishWorkspaces(
    io,
    answering(200, { changeId: 'c', choices: [{}] }),
    ['k'],
    {
      yes: true,
    },
  )
  expect(sent[0]).not.toHaveProperty('choices')
  expect(merged).toMatchObject({ published: true, changeId: 'c' })
  expect(merged).not.toHaveProperty('choices')
  await expect(
    publishWorkspaces(io, answering(400, { message: 'Not like that.' }), ['k'], { yes: true }),
  ).rejects.toThrow('Not like that.')
})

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

const LEGAL = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const legalReview = workflow({
  name: 'Legal',
  appliesTo: { contentTypes: [policy] },
  publishersMaySkip: true,
  stages: [{ alias: 'legal', name: 'Legal stage', approvers: ['legal'], sendBack: 'editor' }],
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

/** A site whose config and whose extension still declare questions, with a workflow on policies. */
async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = siteDeclaring('merge-choices-left', {
    'releases-bundle': {
      json: { crombolo: { id: 'releases', server: 'releases', permissions: {} } },
    },
  })
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/policy.type.ts': type('policy', 'Policy'),
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/content-types/note.type.ts': type('note', 'Note'),
    'components/content-types/note.tsx': 'export default () => <main />\n',
    'components/workflows/legalReview.ts': LEGAL,
  })
  const releases = {
    id: 'releases',
    section: 'settings',
    capabilities: [],
    mergeChoices: 'whatever it was',
  } as unknown as ServerBundle
  const admin = await signedInServer({
    eachPublished: true,
    server: { asBefore669: true },
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      workspaces: true,
      bundles: [releases],
      mergeChoices: [{ key: 'when' }],
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
    } as object,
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
  const editor = await signInAsGroup(admin, 'editor')
  const legal = await signInAsGroup(admin, 'legal')
  open.push(editor, legal)
  const call = async (
    who: Harness,
    method: string,
    path: string,
    body?: unknown,
    status = 200,
    workspace?: string,
  ) => {
    const answer = await who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    expect(answer.status, `${method} ${path}\n${await answer.clone().text()}`).toBe(status)
    return answer
  }
  const values = (text: string) => [{ alias: 'body', culture: null, segment: null, value: text }]
  /** The editor's workspace holding a page changed and published there, and what a merge finds. */
  const workspace = async (typeAlias: string, name: string) => {
    const variants = [{ culture: null, segment: null, name }]
    const made = await call(
      admin,
      'POST',
      `${V1}/document`,
      {
        documentType: { id: (await new ContentTypeRepository(db).byAlias(typeAlias))?.key },
        template: null,
        parent: null,
        values: values('First'),
        variants,
      },
      201,
    )
    const page = `${V1}/document/${made.headers.get('umb-generated-resource')}`
    const opened = await call(editor, 'POST', WORKSPACES, { name }, 201)
    const key = ((await opened.json()) as { key: string }).key
    await call(
      editor,
      'PUT',
      page,
      { template: null, values: values('Changed'), variants },
      200,
      key,
    )
    const plan = await editor.json<{ findings: Array<{ id: string }> }>(
      `${WORKSPACES}/${key}/publish`,
    )
    expect(plan).not.toHaveProperty('choices')
    return { key, accept: plan.findings.map((f) => f.id) }
  }
  const remote = (by: Harness, method: string, path: string, body?: unknown) =>
    admin.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        method,
        headers: { 'content-type': 'application/json', cookie: by.cookie() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  /** The change, its event and the audit entries of a merge: none of them holds an answer. */
  const recordsNothing = async (changeId: string) => {
    const change = await new ChangeRepository(db).byId(changeId)
    expect(change).toBeTruthy()
    expect(change).not.toHaveProperty('choices')
    expect(
      await admin.json<object>(`${BACKOFFICE}/crombolo/api/changes/${changeId}`),
    ).not.toHaveProperty('choices')
    const row = await db.q
      .selectFrom('content_transfer_run')
      .selectAll()
      .where('id', '=', changeId)
      .executeTakeFirst()
    expect((row as { choices?: unknown } | undefined)?.choices ?? null).toBeNull()
    const events = await db.q
      .selectFrom('content_event')
      .select('facts')
      .where('entity_type', '=', 'Workspace')
      .execute()
    const facts = events.map((e) => String(e.facts)).join('\n')
    expect(facts).toContain('Crombolo.WorkspacePublished')
    expect(facts).not.toContain('choices')
    const audit = (await db.q.selectFrom('audit_entry').select(['action', 'detail']).execute())
      .map((a) => `${a.action} ${a.detail}`)
      .join('\n')
    expect(audit).not.toContain('Release')
    expect(audit).not.toContain('Wait')
  }
  return { admin, editor, legal, db, call, workspace, remote, recordsNothing }
}

describe(`answers a request still carries (${dialectUnderTest}, story 786)`, () => {
  test('a merge works without them, and the routes that asked are gone', async () => {
    const s = await site()
    const { key, accept } = await s.workspace('note', 'Blog')
    const merged = await s.call(s.editor, 'POST', `${WORKSPACES}/${key}/publish`, {
      accept,
      choices: { ...ANSWERS, 'no.such': 'thing' },
    })
    const done = (await merged.json()) as { changeId: string }
    expect(done).not.toHaveProperty('choices')
    await s.recordsNothing(done.changeId)

    await s.call(s.editor, 'GET', `${WORKSPACES}/choices`, undefined, 404)
    const other = await s.workspace('note', 'News')
    await s.call(s.editor, 'POST', `${WORKSPACES}/${other.key}/choices`, { choices: ANSWERS }, 404)
    const protocol = await (
      await s.admin.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}`, { headers: { cookie: s.admin.cookie() } }),
      )
    ).text()
    expect(protocol).not.toContain('merge-choices')
  }, 60_000)

  test('sent for approval and approved without them', async () => {
    const s = await site()
    const { key, accept } = await s.workspace('policy', 'Terms')
    const body = { accept, choices: ANSWERS }
    const checked = await s.call(s.editor, 'POST', `${WORKSPACES}/${key}/send`, {
      ...body,
      check: true,
    })
    expect(await checked.json()).not.toHaveProperty('choices')
    const sent = (await (
      await s.call(s.editor, 'POST', `${WORKSPACES}/${key}/send`, body, 201)
    ).json()) as { key: string; can: object }
    expect(sent).not.toHaveProperty('choices')
    expect(sent.can).not.toHaveProperty('choose')
    await s.call(
      s.legal,
      'POST',
      `${BACKOFFICE}/crombolo/api/approvals/workspace/${sent.key}/choices`,
      { choices: ANSWERS },
      404,
    )
    const chose = await s.remote(s.legal, 'POST', 'approvals/workspaces/Terms/choose', {
      choices: ANSWERS,
    })
    expect(chose.status).toBe(405)
    const approved = await s.remote(s.legal, 'POST', 'approvals/workspaces/Terms/approve', {
      choices: ANSWERS,
    })
    expect(approved.status, await approved.clone().text()).toBe(200)
    const done = (await approved.json()) as { state: string; changeKey: string }
    expect(done.state).toBe('published')
    const change = (await new ChangeRepository(s.db).list(0, 50)).items.find(
      (c) => c.key === done.changeKey,
    )
    await s.recordsNothing(change?.id as string)
  }, 60_000)

  test('a workspace sent with an answer before the upgrade is approved and published as any other', async () => {
    const s = await site()
    const { key, accept } = await s.workspace('policy', 'Terms')
    await s.call(s.editor, 'POST', `${WORKSPACES}/${key}/send`, { accept }, 201)
    await s.db.q
      .updateTable('workspace_request' as never)
      .set({
        choices: JSON.stringify({ answers: ANSWERS, changedBy: null, defaults: {} }),
      } as never)
      .execute()
    const shown = await s.remote(s.legal, 'GET', 'approvals/workspaces/Terms')
    expect(shown.status, await shown.clone().text()).toBe(200)
    expect(await shown.json()).not.toHaveProperty('choices')
    const approved = await s.remote(s.legal, 'POST', 'approvals/workspaces/Terms/approve', {})
    expect(approved.status, await approved.clone().text()).toBe(200)
    const done = (await approved.json()) as { state: string; changeKey: string }
    expect(done.state).toBe('published')
    const change = (await new ChangeRepository(s.db).list(0, 50)).items.find(
      (c) => c.key === done.changeKey,
    )
    await s.recordsNothing(change?.id as string)
  }, 60_000)
})
