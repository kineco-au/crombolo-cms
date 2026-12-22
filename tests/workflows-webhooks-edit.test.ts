/**
 * Story 251: approval workflows and webhooks changed from the command line.
 * The pure edits on their own, then `workflows` and `webhooks` through the CLI
 * on a SQLite site with an approval request waiting. Story 708: a webhook is the
 * running site's, its file moved into the database at the first start.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { SchemaWorkflow } from '@crombolo/core'
import {
  ApprovalRepository,
  connect,
  WorkspaceRepository,
  WorkspaceRequestRepository,
} from '@crombolo/data'
import { addStage, removeStage, updateStage, updateWorkflow } from '@crombolo/schema'
import { updateWebhook, type WebhookDefinition, webhookKeyFor } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ROOT } from '../scripts/packages.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

// Each test runs the CLI a dozen times, which the default 5s leaves no room for under load.
setDefaultTimeout(30_000)

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')

const workflow = (): SchemaWorkflow => ({
  alias: 'signOff',
  name: 'Sign-off',
  appliesTo: { branches: [], contentTypes: ['page'] },
  publishersMaySkip: true,
  selfApproval: 'refused',
  comments: 'optional',
  unpublish: false,
  onChange: 'keep',
  stages: [
    {
      alias: 'review',
      approvers: ['editor'],
      required: 'one',
      next: ['legal'],
      sendBack: 'editor',
    },
    { alias: 'legal', approvers: ['admin'], required: 'all', next: [], sendBack: 'review' },
  ],
})

const webhook = (): WebhookDefinition => ({
  key: webhookKeyFor('searchIndex'),
  alias: 'searchIndex',
  name: null,
  description: null,
  url: 'https://search.example/hook',
  enabled: true,
  events: ['Crombolo.ContentPublish'],
  contentTypeKeys: [],
  headers: {},
})

describe('the workflow edits', () => {
  test('rules and what it covers', () => {
    const changed = updateWorkflow(workflow(), {
      name: 'Approval',
      addContentTypes: ['page', 'news'],
      removeContentTypes: ['page'],
      selfApproval: 'allowed',
      scheduling: true,
    })
    expect(changed.ok && changed.workflow).toMatchObject({
      name: 'Approval',
      appliesTo: { contentTypes: ['news'] },
      selfApproval: 'allowed',
      scheduling: true,
    })
    expect(updateWorkflow(workflow(), { removeBranches: ['x'] })).toMatchObject({ ok: false })
  })

  test('a stage added after the last, between two, and refused when it names nothing', () => {
    const last = addStage(workflow(), { alias: 'final', approvers: ['admin'] })
    expect(last.ok && last.workflow.stages.map((s) => [s.alias, s.next])).toEqual([
      ['review', ['legal']],
      ['legal', ['final']],
      ['final', []],
    ])
    const between = addStage(workflow(), {
      alias: 'copy',
      approvers: ['writer'],
      after: ['review'],
      next: ['legal'],
    })
    expect(between.ok && between.workflow.stages.map((s) => [s.alias, s.next])).toEqual([
      ['review', ['copy']],
      ['legal', []],
      ['copy', ['legal']],
    ])
    expect(addStage(workflow(), { alias: 'review', approvers: ['admin'] })).toMatchObject({
      ok: false,
    })
    expect(addStage(workflow(), { alias: 'x', approvers: [] })).toMatchObject({ ok: false })
    expect(addStage(workflow(), { alias: 'x', approvers: ['a'], after: ['nope'] })).toMatchObject({
      ok: false,
    })
  })

  test('a stage changed, and removed with what came after it passed on', () => {
    const changed = updateStage(workflow(), 'review', {
      addApprovers: ['writer'],
      removeApprovers: ['editor'],
      required: 'majority',
    })
    expect(changed.ok && changed.workflow.stages[0]).toMatchObject({
      approvers: ['writer'],
      required: 'majority',
    })
    expect(updateStage(workflow(), 'review', { removeApprovers: ['editor'] })).toMatchObject({
      ok: false,
    })
    const refused = removeStage(workflow(), 'review')
    expect(!refused.ok && refused.reason).toContain('"legal" sends back to "review"')
    const moved = updateStage(workflow(), 'legal', { sendBack: 'editor' })
    const removed = removeStage(moved.ok ? moved.workflow : workflow(), 'review')
    expect(removed.ok && removed.workflow.stages.map((s) => s.alias)).toEqual(['legal'])
    const one = removeStage(removed.ok ? removed.workflow : workflow(), 'legal')
    expect(one).toMatchObject({ ok: false })
  })
})

describe('the webhook edits', () => {
  test('events, content types and headers added and taken away', () => {
    const changed = updateWebhook(webhook(), {
      addEvents: ['Crombolo.ContentUnpublish'],
      addContentTypes: ['page'],
      setHeaders: { Authorization: 'env:SEARCH_TOKEN' },
      enabled: false,
    })
    expect(changed.ok && changed.webhook).toMatchObject({
      events: ['Crombolo.ContentPublish', 'Crombolo.ContentUnpublish'],
      contentTypeKeys: ['page'],
      headers: { Authorization: 'env:SEARCH_TOKEN' },
      enabled: false,
    })
    const back = updateWebhook(changed.ok ? changed.webhook : webhook(), {
      removeHeaders: ['Authorization'],
      removeContentTypes: ['page'],
    })
    expect(back.ok && back.webhook).toMatchObject({ headers: {}, contentTypeKeys: [] })
    expect(updateWebhook(webhook(), { removeEvents: ['nothing'] })).toMatchObject({ ok: false })
  })

  test('workflows and the payload are changed too, and a secret is a value like any', () => {
    const changed = updateWebhook(webhook(), {
      addWorkflows: ['legalReview'],
      payload: 'crombolo',
      setHeaders: { Authorization: 'Bearer abc' },
    })
    expect(changed.ok && changed.webhook).toMatchObject({
      workflows: ['legalReview'],
      payload: 'crombolo',
      headers: { Authorization: 'Bearer abc' },
    })
    const back = updateWebhook(changed.ok ? changed.webhook : webhook(), {
      removeWorkflows: ['legalReview'],
      payload: 'minimal',
    })
    expect(back.ok && back.webhook).toMatchObject({ workflows: [], payload: 'minimal' })
    expect(updateWebhook(webhook(), { removeWorkflows: ['nothing'] })).toMatchObject({ ok: false })
  })
})

describe('the commands, on a site with a request waiting', () => {
  let site: string
  const env = () => ({
    ...process.env,
    CROMBOLO_DB: 'sqlite',
    CROMBOLO_SQLITE_FILE: join(site, 'site.sqlite'),
    CROMBOLO_MEDIA_DIR: join(site, 'media'),
    CROMBOLO_COMPONENTS_DIR: join(site, 'components'),
    CROMBOLO_SCHEMA_DIR: join(site, 'schema'),
    CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
    CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
    CROMBOLO_LOG_TO_CONSOLE: 'false',
  })
  const cliIn = (stdin: string | undefined, ...args: string[]) => {
    const proc = Bun.spawnSync(['bun', BIN, ...args], {
      cwd: site,
      env: env(),
      stdin: stdin === undefined ? 'ignore' : Buffer.from(stdin),
    })
    const stdout = proc.stdout.toString()
    return { code: proc.exitCode, out: stdout + proc.stderr.toString(), stdout }
  }
  const cli = (...args: string[]) => cliIn(undefined, ...args)
  const schema = (path: string) => join(site, 'schema', path)
  const runs: Array<{ out: string }> = []
  const run = (...args: string[]) => {
    const result = cli(...args)
    runs.push(result)
    return result
  }

  beforeAll(() => {
    site = mkdtempSync(join(process.cwd(), 'output', 'workflows-webhooks-edit-'))
    writeFiles(site, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
      'components/content-types/contentPage.tsx': 'export default () => <main />\n',
      'components/content-types/news.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const news = pageType({ name: 'News', allowAtRoot: true })
`,
      'components/content-types/article.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const article = pageType({ name: 'Article', allowAtRoot: true })
`,
      'schema/webhooks/searchIndex.ts': `import { webhook } from '@crombolo/crombolo/schema'

export const searchIndex = webhook({
  url: 'https://search.example/hook',
  events: ['Crombolo.ContentPublish'],
})
`,
    })
    expect(cli('types', 'sync').code).toBe(0)
    for (const [alias, type] of [
      ['signOff', 'contentPage'],
      ['legalReview', 'news'],
    ] as const) {
      const made = cli('workflows', 'new', alias, '--content-type', type)
      expect(made.code, made.out).toBe(0)
    }
  }, 120_000)
  afterAll(() => rmSync(site, { recursive: true, force: true }))

  test('listed and shown', () => {
    const listed = run('workflows', 'list', '-o', 'json')
    expect(listed.code, listed.out).toBe(0)
    const items = (JSON.parse(listed.stdout) as { items: Array<{ alias: string }> }).items
    expect(items.map((i) => i.alias)).toEqual(['legalReview', 'signOff'])
    const shown = run('workflows', 'show', 'signOff')
    expect(shown.code, shown.out).toBe(0)
    expect(shown.out).toContain('Stages')
  })

  test('rules changed, idempotently, and a dry run changes nothing', () => {
    const file = schema('workflows/signOff.ts')
    const before = existsSync(file) ? readFileSync(file, 'utf8') : ''
    const dry = run('workflows', 'update', 'signOff', '--content-type', 'article', '--dry-run')
    expect(dry.code, dry.out).toBe(0)
    expect(existsSync(file) ? readFileSync(file, 'utf8') : '').toBe(before)
    const covered = run('workflows', 'update', 'signOff', '--content-type', 'news')
    expect(covered.code, covered.out).toBe(ERROR_KINDS.refused.exitCode)
    const changed = run(
      'workflows',
      'update',
      'signOff',
      '--content-type',
      'article',
      '--scheduling',
    )
    expect(changed.code, changed.out).toBe(0)
    expect(changed.out).toContain('  scheduling true')
    expect(changed.out).not.toContain('output text')
    const shown = JSON.parse(
      run('workflows', 'show', 'signOff', '-o', 'json').stdout,
    ) as SchemaWorkflow
    expect(shown.appliesTo.contentTypes).toEqual(['contentPage', 'article'])
    expect(shown.scheduling).toBe(true)
    const again = run('workflows', 'update', 'signOff', '--content-type', 'article', '--scheduling')
    expect(again.code).toBe(0)
    expect(again.out).toContain('nothing to change')
  })

  test('stages added, changed and removed; an unknown group or a send-back off its path refused', () => {
    const added = run('workflows', 'stage', 'add', 'signOff', 'legal', '--approver', 'admin')
    expect(added.code, added.out).toBe(0)
    const unknown = run('workflows', 'stage', 'add', 'signOff', 'x', '--approver', 'nobody')
    expect(unknown.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(unknown.out).toContain('"nobody"')
    const stages = () =>
      (JSON.parse(run('workflows', 'show', 'signOff', '-o', 'json').stdout) as SchemaWorkflow)
        .stages
    const first = stages()[0]?.alias as string
    const offPath = run('workflows', 'stage', 'update', 'signOff', first, '--send-back', 'legal')
    expect(offPath.code, offPath.out).toBe(ERROR_KINDS.refused.exitCode)
    const changed = run(
      'workflows',
      'stage',
      'update',
      'signOff',
      'legal',
      '--add-approver',
      'editor',
      '--required',
      'majority',
    )
    expect(changed.code, changed.out).toBe(0)
    expect(changed.out).not.toContain('output text')
    expect(stages().find((s) => s.alias === 'legal')).toMatchObject({
      approvers: ['admin', 'editor'],
      required: 'majority',
    })
    // Story 552: groups are named by alias, never imported.
    const text = readFileSync(join(site, 'components', 'workflows', 'signOff.ts'), 'utf8')
    expect(text).toContain("approvers: ['admin', 'editor']")
    expect(text).toContain("approvers: ['editor']")
    expect(text).not.toContain('user-groups')
    expect(text).toContain("import { workflow } from '@crombolo/crombolo/schema'")
    const removed = run('workflows', 'stage', 'remove', 'signOff', 'legal')
    expect(removed.code, removed.out).toBe(0)
    expect(stages().map((s) => s.alias)).toEqual([first])
  })

  test('removed with a request open: the request is withdrawn, and how many is said', async () => {
    const shown = JSON.parse(
      cli('workflows', 'show', 'legalReview', '-o', 'json').stdout,
    ) as SchemaWorkflow
    const db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
    // Story 692: a workspace's part, as only a workspace is sent for approval.
    const sender = crypto.randomUUID()
    const workspace = await new WorkspaceRepository(db).open({
      name: 'Waiting on legal',
      ownerKey: sender,
      quiet: true,
    })
    const sent = await new WorkspaceRequestRepository(db).create({
      workspaceId: workspace.id,
      sentBy: sender,
      note: null,
      publishAt: null,
      accepted: [],
    })
    const request = await new ApprovalRepository(db).create({
      nodeKey: null,
      cultures: null,
      action: 'publish',
      eventId: null,
      workflow: shown,
      workflowVersion: '1',
      requestedBy: sender,
      workspaceRequestId: sent.id,
    })
    await db.close()
    const removed = run('workflows', 'remove', 'legalReview')
    expect(removed.code, removed.out).toBe(0)
    expect(removed.out).toContain('1 request(s) waiting on it are withdrawn')
    expect(cli('workflows', 'show', 'legalReview').code).toBe(ERROR_KINDS.not_found.exitCode)
    const after = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
    expect((await new ApprovalRepository(after).byKey(request.key))?.state).not.toBe('waiting')
    await after.close()
  })

  test('the file webhook was moved into the database, kept, and the file is named as left', () => {
    const listed = JSON.parse(run('webhooks', 'list', '-o', 'json').stdout) as {
      items: Array<{ key: string; name: string | null }>
    }
    expect(listed.items).toEqual([
      expect.objectContaining({ key: webhookKeyFor('searchIndex'), name: 'searchIndex' }),
    ])
    const status = cli('status')
    expect(status.out).toContain('schema/webhooks/searchIndex.ts is no longer read')
    expect(status.out).toContain('Delete the file from the repository')
    const check = cli('upgrade', 'check')
    expect(check.out).toContain('schema/webhooks/searchIndex.ts is no longer read')
  })

  test('a webhook changed on the site; a secret as an argument refused, from stdin taken; removed', () => {
    const file = schema('webhooks/searchIndex.ts')
    const before = readFileSync(file, 'utf8')
    const changed = run(
      'webhooks',
      'update',
      'searchIndex',
      '--event',
      'Crombolo.ContentUnpublish',
      '--content-type',
      'contentPage',
      '--header',
      'Authorization=env:CROMBOLO_WEBHOOK_SEARCH_TOKEN',
      '--no-enabled',
    )
    expect(changed.code, changed.out).toBe(0)
    // Nothing the site carries holds it.
    expect(readFileSync(file, 'utf8')).toBe(before)
    const shown = JSON.parse(run('webhooks', 'show', 'searchIndex', '-o', 'json').stdout)
    expect(shown).toMatchObject({
      enabled: false,
      events: ['Crombolo.ContentPublish', 'Crombolo.ContentUnpublish'],
      contentTypes: ['contentPage'],
      headers: { Authorization: 'env:CROMBOLO_WEBHOOK_SEARCH_TOKEN' },
    })
    const again = run('webhooks', 'update', 'searchIndex', '--event', 'Crombolo.ContentUnpublish')
    expect(again.out).toContain('nothing to change')
    const argument = run('webhooks', 'update', 'searchIndex', '--header', 'X-Key=abc123')
    expect(argument.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(argument.out).toContain('--secret-header')
    const secret = cliIn(
      'abc123\n',
      'webhooks',
      'update',
      'searchIndex',
      '--secret-header',
      'X-Key',
    )
    expect(secret.code, secret.out).toBe(0)
    expect(secret.out).not.toContain('abc123')
    const masked = JSON.parse(run('webhooks', 'show', 'searchIndex', '-o', 'json').stdout)
    expect(masked.headers).toMatchObject({ 'X-Key': '********' })
    const badType = run('webhooks', 'update', 'searchIndex', '--content-type', 'nothing')
    expect(badType.code).toBe(ERROR_KINDS.refused.exitCode)
    const removed = run('webhooks', 'remove', 'searchIndex')
    expect(removed.code, removed.out).toBe(0)
    expect(cli('webhooks', 'show', 'searchIndex').code).toBe(ERROR_KINDS.not_found.exitCode)
  })

  test('a webhook made on the site, with a secret from a variable, and its name taken once', () => {
    const made = cliIn(
      undefined,
      'webhooks',
      'new',
      'Stored hook',
      '--url',
      'https://stored.example/hook',
      '--event',
      'content-published',
      '--payload',
      'crombolo',
      '--secret-env',
      'Authorization=STORED_HOOK_TOKEN',
    )
    expect(made.code, made.out).toBe(ERROR_KINDS.usage.exitCode)
    expect(made.out).toContain('STORED_HOOK_TOKEN is not set here')
    process.env.STORED_HOOK_TOKEN = 'a-token'
    try {
      const again = run(
        'webhooks',
        'new',
        'Stored hook',
        '--url',
        'https://stored.example/hook',
        '--event',
        'content-published',
        '--payload',
        'crombolo',
        '--secret-env',
        'Authorization=STORED_HOOK_TOKEN',
      )
      expect(again.code, again.out).toBe(0)
      expect(again.out).not.toContain('a-token')
    } finally {
      delete process.env.STORED_HOOK_TOKEN
    }
    const shown = JSON.parse(run('webhooks', 'show', 'stored hook', '-o', 'json').stdout)
    expect(shown).toMatchObject({ payload: 'crombolo', headers: { Authorization: '********' } })
    const twice = run(
      'webhooks',
      'new',
      'Stored hook',
      '--url',
      'https://x.example',
      '--event',
      'content-published',
    )
    expect(twice.code).toBe(ERROR_KINDS.conflict.exitCode)
  })

  test('no output names a file', () => {
    expect(runs.length).toBeGreaterThan(10)
    // The last line for scripts carries each problem's file, for tools (story 252)
    for (const { out } of runs)
      expect(out.replace(/^\{"error".*$/m, '')).not.toMatch(/\.ts\b|schema\//i)
  })
})
