/**
 * Story 686: approvals per workspace end to end, through the real command line against a site
 * run with `crombolo start`, each step spawned as the person taking it: sent and approved, sent
 * back and sent again, two stages and two workflows, a publisher's skip, an administrator's
 * merge without approval, a media workflow, rights taken away while a workspace waits, and an
 * import that leaves a covered page out.
 *
 * Named `*.integration.ts`, so `bun test` does not collect it: `bun run test:integration` runs
 * it, and CI on both databases.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ERROR_KINDS, OUTCOMES } from '../../packages/cli/src/errors.ts'
import { dropSiteDatabases } from './support/database.ts'
import { ADMIN_LOGIN, Receiver, StartedSite } from './support/started-site.ts'

const TEXT_PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'
import { notice } from './notice.type.ts'

export const textPage = pageType({
  name: 'Text page',
  allowAtRoot: true,
  get allowChildren() {
    return [textPage, notice]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const NOTICE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const notice = pageType({
  name: 'Notice',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const VIEW = `import type { PageProps } from '@crombolo/crombolo'

export default function Page({ model }: PageProps) {
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
      </body>
    </html>
  )
}
`

/** A 1×1 PNG. */
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)

const ADA = 'ada@example.com'
const WREN = 'wren@example.com'
const LEE = 'lee@example.com'
const BO = 'bo@example.com'
const ED = 'ed@example.com'
const MO = 'mo@example.com'

const REFUSED = ERROR_KINDS.refused.exitCode

interface Request {
  state: string
  outcome: string | null
  changeKey: string | null
  sentBy: { name: string }
  workspace: { name: string }
  workflows: Array<{ workflow: { alias: string; name: string }; state: string }>
}

let site: StartedSite
const hooks = new Receiver()

/** Changes a page's title in a workspace. */
const change = (page: string, title: string, workspace: string) =>
  site.done('content', 'update', page, '--set', `title=${title}`, '--workspace', workspace)

const title = async (page: string) =>
  (
    await site.json<{ values: Array<{ property: string; value: unknown }> }>(
      'content',
      'show',
      page,
    )
  ).values.find((v) => v.property === 'title')?.value

const request = async (workspace: string) => {
  const listed = await site.json<{ workspaces: Request[] }>('approvals', 'list', '--history')
  const found = listed.workspaces.find((w) => w.workspace.name === workspace)
  if (found) return found
  const waiting = await site.json<{ workspaces: Request[] }>('approvals', 'list')
  return waiting.workspaces.find((w) => w.workspace.name === workspace) as Request
}

beforeAll(async () => {
  site = await StartedSite.make('workflows')
  site.write({
    'components/content-types/textPage.type.ts': TEXT_PAGE,
    'components/content-types/notice.type.ts': NOTICE,
    'components/content-types/textPage.tsx': VIEW,
    'components/content-types/notice.tsx': VIEW,
  })
  site.ok('types', 'sync')
  const page = (path: string, type: string, value: string) =>
    site.ok('content', 'new', path, '--type', type, '--set', `title=${value}`)
  page('/Home', 'textPage', 'Welcome')
  page('/Home/Policies', 'textPage', 'Policies')
  for (const name of ['Privacy', 'Terms', 'Cookies', 'Refunds'])
    page(`/Home/Policies/${name}`, 'textPage', `${name} as it was`)
  page('/Home/News', 'textPage', 'News')
  page('/Home/News/Opening', 'notice', 'Open at nine')
  site.ok('content', 'export', '--root', '/Home/Policies')
  writeFileSync(join(site.folder, 'harbour.png'), PNG)
  await site.start()

  // The approvers' groups and the people, made by the administrator.
  for (const [alias, name] of [
    ['legal', 'Legal'],
    ['brand', 'Brand'],
    ['editorial', 'Editorial'],
    ['mediaTeam', 'Media team'],
  ])
    await site.done(
      'users',
      'groups',
      'new',
      alias as string,
      '--name',
      name as string,
      ...['site', 'pages', 'media'].flatMap((s) => ['--section', s]),
      ...['pages:read', 'media:read'].flatMap((p) => ['--permission', p]),
      '--language',
      'all',
      '--start-at',
      'root',
      '--media-start-at',
      'root',
    )
  await site.done(
    'users',
    'groups',
    'new',
    'authors',
    '--name',
    'Authors',
    ...['site', 'pages'].flatMap((s) => ['--section', s]),
    ...['read', 'create', 'update', 'publish', 'unpublish', 'property-value-write'].flatMap((p) => [
      '--permission',
      `pages:${p}`,
    ]),
    '--language',
    'all',
    '--start-at',
    'root',
  )
  await site.person(ADA, 'editor')
  await site.person(WREN, 'authors')
  await site.person(LEE, 'legal')
  await site.person(BO, 'brand')
  await site.person(ED, 'editorial')
  await site.person(MO, 'mediaTeam')

  // The workflows, set in Main: a branch's two stages, and a type's one, which publishers skip.
  site.as(ADMIN_LOGIN)
  await site.done(
    'workflows',
    'new',
    'policySignOff',
    '--name',
    'Policy sign-off',
    '--approver',
    'legal',
  )
  await site.done('workflows', 'update', 'policySignOff', '--branch', '/Home/Policies')
  await site.done(
    'workflows',
    'stage',
    'add',
    'policySignOff',
    'brand',
    '--approver',
    'brand',
    '--after',
    'approval',
  )
  await site.done(
    'workflows',
    'new',
    'noticeReview',
    '--name',
    'Notice review',
    '--content-type',
    'notice',
    '--approver',
    'editorial',
  )
  await site.done('workflows', 'update', 'noticeReview', '--publishers-may-skip')
  await site.done(
    'webhooks',
    'new',
    'approvals',
    '--url',
    hooks.url,
    ...[
      'sent-for-approval',
      'approved',
      'sent-back',
      'approval-finished',
      'approval-skipped',
      'published-without-approval',
    ].flatMap((e) => ['--event', e]),
  )
}, 600_000)

afterAll(async () => {
  hooks.stop()
  await site?.stop()
  await dropSiteDatabases()
})

describe('approvals per workspace, end to end (story 686)', () => {
  test('send and approve: not published by itself, made in a workspace, marked, approved, merged and published', async () => {
    site.as(ADA)
    const refused = await site.refused(
      OUTCOMES.conflicts_found.code,
      'content',
      'update',
      '/Home/Policies/Privacy',
      '--set',
      'title=Privacy, revised',
    )
    expect(refused).toContain('A workflow covers this workspace')

    await change('/Home/Policies/Privacy', 'Privacy, revised', 'Privacy update')
    await site.done('workspace', 'send', 'Privacy update', '--note', 'Ready')
    await site.serves('/policies/privacy', 'Privacy as it was')

    site.as(LEE)
    const shown = await site.done('approvals', 'show', 'Privacy update')
    expect(shown).toContain('Yours to decide')
    expect(shown).toContain('Privacy')
    await site.done('approvals', 'mark', 'Privacy update', 'Privacy', '--accept')
    await site.done('approvals', 'approve', 'Privacy update')
    expect((await request('Privacy update')).state).toBe('waiting')

    site.as(BO)
    expect(await site.done('approvals', 'approve', 'Privacy update')).toContain(
      'approved and published',
    )
    await site.serves('/policies/privacy', 'Privacy, revised')

    const done = await request('Privacy update')
    expect(done.state).toBe('published')
    site.as(ADMIN_LOGIN)
    const merged = await site.json<{ change: Record<string, unknown> }>(
      'changes',
      done.changeKey as string,
    )
    expect(JSON.stringify(merged.change)).toContain(LEE)
  }, 300_000)

  test('send back and resend: rejected with a note, shown to its owner, changed and sent again, approved', async () => {
    site.as(ADA)
    await change('/Home/Policies/Terms', 'Terms, short', 'Terms update')
    await site.done('workspace', 'send', 'Terms update')

    site.as(LEE)
    await site.done(
      'approvals',
      'mark',
      'Terms update',
      'Terms',
      '--reject',
      '--note',
      'Missing a clause',
    )
    const refused = await site.refused(
      ERROR_KINDS.conflict.exitCode,
      'approvals',
      'approve',
      'Terms update',
    )
    expect(refused).toContain('1 rejected: the whole workspace goes back')
    await site.done('approvals', 'send-back', 'Terms update', '--note', 'See the mark')
    expect((await request('Terms update')).state).toBe('sent-back')

    site.as(ADA)
    expect(await site.done('workspace', 'status', 'Terms update')).toContain(
      'Terms  Rejected (Policy sign-off): Missing a clause',
    )
    await change('/Home/Policies/Terms', 'Terms, with the clause', 'Terms update')
    await site.done('workspace', 'send', 'Terms update')

    site.as(LEE)
    await site.done('approvals', 'approve', 'Terms update')
    site.as(BO)
    await site.done('approvals', 'approve', 'Terms update')
    await site.serves('/policies/terms', 'Terms, with the clause')
  }, 300_000)

  test('two stages and two workflows: each must approve, and one sending back sends all of it back', async () => {
    site.as(ADA)
    await change('/Home/Policies/Cookies', 'Cookies, fewer', 'Spring')
    await change('/Home/News/Opening', 'Open at eight', 'Spring')
    const sent = await site.json<Request>('workspace', 'send', 'Spring')
    expect(sent.workflows.map((w) => w.workflow.name).sort()).toEqual([
      'Notice review',
      'Policy sign-off',
    ])

    site.as(ED)
    await site.done('approvals', 'approve', 'Spring')
    site.as(LEE)
    await site.done('approvals', 'approve', 'Spring')
    const halfway = await request('Spring')
    expect(halfway.state).toBe('waiting')
    expect(halfway.workflows.find((w) => w.workflow.alias === 'noticeReview')?.state).toBe(
      'approved',
    )
    await site.serves('/news/opening', 'Open at nine')
    site.as(BO)
    expect(await site.done('approvals', 'approve', 'Spring')).toContain('approved and published')
    await site.serves('/policies/cookies', 'Cookies, fewer')
    await site.serves('/news/opening', 'Open at eight')

    site.as(ADA)
    await change('/Home/Policies/Refunds', 'Refunds in a week', 'Autumn')
    await change('/Home/News/Opening', 'Open at ten', 'Autumn')
    await site.done('workspace', 'send', 'Autumn')
    site.as(ED)
    await site.done('approvals', 'approve', 'Autumn')
    site.as(LEE)
    await site.done('approvals', 'send-back', 'Autumn', '--note', 'Not yet')
    const back = await request('Autumn')
    expect(back.state).toBe('sent-back')
    expect(back.outcome).toContain('Not yet')
    // Open again to its owner, and nothing of it published.
    site.as(ADA)
    await change('/Home/News/Opening', 'Open at half past nine', 'Autumn')
    await site.serves('/news/opening', 'Open at eight')
  }, 300_000)

  test("a publisher's skip where the workflow allows it, refused where it doesn't", async () => {
    site.as(ADA)
    await change('/Home/News/Opening', 'Open at seven', 'Early opening')
    const skipped = await site.json<Request>(
      'workspace',
      'send',
      'Early opening',
      '--without-approval',
      'noticeReview',
    )
    expect(skipped.state).toBe('published')
    await site.serves('/news/opening', 'Open at seven')

    await change('/Home/Policies/Privacy', 'Privacy, skipped', 'Skip policy')
    const refused = await site.run(
      'workspace',
      'send',
      'Skip policy',
      '--without-approval',
      'policySignOff',
    )
    expect(refused.code).not.toBe(0)
    expect(refused.out + refused.err).toContain(
      '"Policy sign-off" does not let publishers skip it.',
    )
    expect(await site.done('workspace', 'status', 'Skip policy')).not.toContain('waiting')
  }, 300_000)

  test("an administrator's merge without approval, with a reason, and refused without one", async () => {
    site.as(ADA)
    await change('/Home/Policies/Terms', 'Terms, urgent', 'Urgent terms')
    await site.done('workspace', 'send', 'Urgent terms')
    const notAdmin = await site.run(
      'workspace',
      'publish',
      'Urgent terms',
      '--yes',
      '--without-approval',
      '--reason',
      'Deadline',
    )
    expect(notAdmin.code).not.toBe(0)
    expect(notAdmin.out + notAdmin.err).toContain(
      'Only an administrator publishes without approval.',
    )

    site.as(ADMIN_LOGIN)
    const noReason = await site.run(
      'workspace',
      'publish',
      'Urgent terms',
      '--yes',
      '--without-approval',
    )
    expect(noReason.code).toBe(ERROR_KINDS.usage.exitCode)
    const blank = await site.run(
      'workspace',
      'publish',
      'Urgent terms',
      '--yes',
      '--without-approval',
      '--reason',
      ' ',
    )
    expect(blank.code).not.toBe(0)
    expect(blank.out + blank.err).toContain('Give a reason to publish without approval.')
    expect((await request('Urgent terms')).state).toBe('waiting')

    await site.done(
      'workspace',
      'publish',
      'Urgent terms',
      '--yes',
      '--without-approval',
      '--reason',
      'The regulator asked for it today',
    )
    await site.serves('/policies/terms', 'Terms, urgent')
    const merged = await request('Urgent terms')
    expect(merged.state).toBe('published')
    expect(merged.outcome).toContain('The regulator asked for it today')
  }, 300_000)

  test('a kind: a media workflow needs approval for a workspace of media only', async () => {
    site.as(ADMIN_LOGIN)
    await site.done(
      'workflows',
      'new',
      'mediaReview',
      '--name',
      'Media review',
      '--kind',
      'media',
      '--approver',
      'mediaTeam',
    )
    site.as(ADA)
    const main = await site.run('media', 'import', 'harbour.png', '--name', 'Harbour')
    expect(main.code).not.toBe(0)
    expect(main.out + main.err).toContain('A workflow covers this workspace')
    await site.done('media', 'import', 'harbour.png', '--name', 'Harbour', '--workspace', 'Photos')
    const sent = await site.json<Request>('workspace', 'send', 'Photos')
    expect(sent.workflows.map((w) => w.workflow.name)).toEqual(['Media review'])

    site.as(MO)
    expect(await site.done('approvals', 'show', 'Photos')).toContain('Harbour')
    expect(await site.done('approvals', 'approve', 'Photos')).toContain('approved and published')
    site.as(ADA)
    expect(await site.done('media', 'list')).toContain('Harbour')
  }, 300_000)

  test('rights taken away: refused until a new owner, whose approval then merges the waiting workspace', async () => {
    site.as(WREN)
    await change('/Home/Policies/Cookies', 'Cookies, by Wren', "Wren's cookies")
    await site.done('workspace', 'send', "Wren's cookies")

    site.as(ADMIN_LOGIN)
    const take = ['users', 'groups', 'update', 'authors', '--remove-permission', 'pages:update']
    const refused = await site.refused(REFUSED, ...take)
    expect(refused).toContain(`${WREN}'s workspaces need a new owner`)
    expect(refused).toContain('--new-owner <user>')
    await site.done(...take, '--new-owner', ADA)

    site.as(LEE)
    await site.done('approvals', 'approve', "Wren's cookies")
    site.as(BO)
    expect(await site.done('approvals', 'approve', "Wren's cookies")).toContain(
      'approved and published',
    )
    await site.serves('/policies/cookies', 'Cookies, by Wren')
    expect((await request("Wren's cookies")).sentBy.name).toBe(ADA)
  }, 300_000)

  test('an import carrying a covered page is sent for approval, and an administrator may publish it without (story 695)', async () => {
    site.as(ADMIN_LOGIN)
    const apply = ['site', 'apply', '--resolve-all=take-bundle', '-o', 'json']
    const run = await site.typed(...apply, '--workspace', 'Policies import', '--new')
    expect(run.code, run.out + run.err).toBe(0)
    const sent = JSON.parse(run.out) as {
      workspace: { name: string } | null
      request: { workflows: string[] } | null
      leftOut?: unknown
    }
    expect(sent.leftOut).toBeUndefined()
    expect(sent.workspace?.name).toBe('Policies import')
    expect(sent.request?.workflows).toContain('Policy sign-off')
    expect(await title('/Home/Policies/Privacy')).toBe('Privacy, revised')

    const why = ['--without-approval', '--reason', 'Back as it was', '--yes']
    await site.done('workspace', 'publish', 'Policies import', ...why)
    expect(await title('/Home/Policies/Privacy')).toBe('Privacy as it was')
  }, 300_000)

  test('each step was heard by the approval webhook', async () => {
    await hooks.heard('Crombolo.ApprovalSent')
    await hooks.heard('Crombolo.ApprovalApproved')
    await hooks.heard('Crombolo.ApprovalSentBack')
    await hooks.heard('Crombolo.ApprovalFinished')
    await hooks.heard('Crombolo.ApprovalSkipped')
    await hooks.heard('Crombolo.PublishedWithoutApproval')
  }, 120_000)
})
