/**
 * Story 686: a site with no workflow works as it did before approvals per workspace, through the
 * real command line against a site run with `crombolo start`: content made, saved, published,
 * scheduled, moved and deleted in Main; media added there; a workspace merged with no send; every
 * page written by `site apply` and `site import`; a group's rights changed with no new owner
 * asked; no approval in `workspace status`, `inbox`, `approvals list` or `upgrade check`; and no
 * approval webhook raised. Run twice: on a site that never set a workflow up, and on one whose
 * workflows are set up but turned off (story 687).
 *
 * Named `*.integration.ts`, so `bun test` does not collect it: `bun run test:integration` runs
 * it, and CI on both databases.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ERROR_KINDS } from '../../packages/cli/src/errors.ts'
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

/** Every event an approval raises. */
const APPROVAL_EVENTS = [
  'Crombolo.ApprovalSent',
  'Crombolo.ApprovalStageReached',
  'Crombolo.ApprovalApproved',
  'Crombolo.ApprovalSentBack',
  'Crombolo.ApprovalWithdrawn',
  'Crombolo.ApprovalStalled',
  'Crombolo.ApprovalFinished',
  'Crombolo.ApprovalSkipped',
  'Crombolo.MergedWithoutApproval',
]

const opened: Array<{ site: StartedSite; hooks: Receiver }> = []
afterAll(async () => {
  for (const { site, hooks } of opened) {
    hooks.stop()
    await site.stop()
  }
  await dropSiteDatabases()
})

/** A started site with its pages, people and a webhook hearing approvals and publishing. */
async function harbour(name: string, workflows: (site: StartedSite) => Promise<void>) {
  const site = await StartedSite.make(name)
  const hooks = new Receiver()
  opened.push({ site, hooks })
  site.write({
    'components/content-types/textPage.type.ts': TEXT_PAGE,
    'components/content-types/notice.type.ts': NOTICE,
    'components/content-types/textPage.tsx': VIEW,
    'components/content-types/notice.tsx': VIEW,
  })
  site.ok('types', 'sync')
  const page = (path: string, type: string, value: string) =>
    site.ok('content', 'new', path, '--type', type, '--set', `title=${value}`, '--publish')
  page('/Home', 'textPage', 'Welcome')
  page('/Home/Policies', 'textPage', 'Policies')
  page('/Home/Policies/Privacy', 'textPage', 'Privacy as it was')
  page('/Home/News', 'textPage', 'News')
  site.ok('content', 'export', '--root', '/Home')
  site.ok('site', 'export', '--out', 'before.tgz')
  writeFileSync(join(site.folder, 'harbour.png'), PNG)
  await site.start()

  for (const [alias, label] of [
    ['legal', 'Legal'],
    ['authors', 'Authors'],
  ] as const)
    await site.done(
      'users',
      'groups',
      'new',
      alias,
      '--name',
      label,
      ...['site', 'pages', 'media', 'approvals'].flatMap((s) => ['--section', s]),
      ...[
        'pages:read',
        'pages:create',
        'pages:update',
        'pages:publish',
        'pages:unpublish',
        'pages:delete',
        'pages:property-value-write',
        'media:read',
      ].flatMap((p) => ['--permission', p]),
      '--language',
      'all',
      '--start-at',
      'root',
      '--media-start-at',
      'root',
    )
  await site.person(ADA, 'editor')
  await site.person(WREN, 'authors')
  await site.person(LEE, 'legal')
  site.as(ADMIN_LOGIN)
  await site.done(
    'webhooks',
    'new',
    'watching',
    '--url',
    hooks.url,
    ...[
      'content-published',
      'sent-for-approval',
      'approval-stage-reached',
      'approved',
      'sent-back',
      'approval-withdrawn',
      'approval-stalled',
      'approval-finished',
      'approval-skipped',
      'merged-without-approval',
    ].flatMap((e) => ['--event', e]),
  )
  await workflows(site)
  return { site, hooks }
}

/** The journey a site with no workflow takes, as it always has. */
function asBefore(name: string, workflows: (site: StartedSite) => Promise<void>) {
  let site: StartedSite
  let hooks: Receiver
  const title = async (page: string) =>
    (
      await site.json<{ values: Array<{ property: string; value: unknown }> }>(
        'content',
        'show',
        page,
      )
    ).values.find((v) => v.property === 'title')?.value
  const nothingOfApprovals = (said: string) => expect(said).not.toMatch(/approv|workflow/i)

  test('content is made, saved, published, scheduled, moved and deleted in Main', async () => {
    ;({ site, hooks } = await harbour(name, workflows))
    site.as(ADA)
    await site.done(
      'content',
      'new',
      '/Home/News/Hours',
      '--type',
      'notice',
      '--set',
      'title=Open at nine',
      '--publish',
    )
    await site.serves('/news/hours', 'Open at nine')
    await site.done('content', 'update', '/Home/Policies/Privacy', '--set', 'title=Privacy, kept')
    await site.done('content', 'publish', '/Home/Policies/Privacy')
    await site.serves('/policies/privacy', 'Privacy, kept')

    const tomorrow = new Date(Date.now() + 86_400_000).toISOString()
    await site.done('content', 'update', '/Home/News/Hours', '--set', 'title=Open at ten')
    await site.done('content', 'publish', '/Home/News/Hours', '--at', tomorrow)
    const scheduled = await site.json<{ schedule: unknown[] }>(
      'content',
      'show',
      '/Home/News/Hours',
    )
    expect(scheduled.schedule).not.toEqual([])

    await site.done('content', 'new', '/Home/Archive', '--type', 'textPage', '--set', 'title=Old')
    await site.done('content', 'move', '/Home/News/Hours', '--to', '/Home/Archive')
    await site.done('content', 'delete', '/Home/Archive/Hours')
    const gone = await site.run('content', 'show', '/Home/Archive/Hours')
    expect(gone.code).toBe(ERROR_KINDS.not_found.exitCode)

    await site.done('media', 'import', 'harbour.png', '--name', 'Harbour')
    expect(await site.done('media', 'list')).toContain('Harbour')
  }, 600_000)

  test('a workspace is merged directly, with no send and nothing of approvals in its status', async () => {
    site.as(ADA)
    await site.done(
      'content',
      'update',
      '/Home',
      '--set',
      'title=Spring',
      '--publish',
      '--workspace',
      'Spring',
    )
    nothingOfApprovals(await site.done('workspace', 'status', 'Spring'))
    const send = await site.refused(ERROR_KINDS.conflict.exitCode, 'workspace', 'send', 'Spring')
    expect(send).toContain('No workflow covers this workspace: merge it instead.')
    await site.done('workspace', 'merge', 'Spring', '--yes')
    await site.serves('/', 'Spring')
  }, 300_000)

  test("a group's rights are changed with no new owner asked", async () => {
    site.as(WREN)
    await site.done(
      'content',
      'update',
      '/Home/News',
      '--set',
      'title=News, by Wren',
      '--publish',
      '--workspace',
      'Wren',
    )
    site.as(ADMIN_LOGIN)
    const changed = await site.done(
      'users',
      'groups',
      'update',
      'authors',
      '--remove-permission',
      'pages:delete',
    )
    expect(changed).not.toContain('new owner')
    site.as(WREN)
    await site.done('workspace', 'merge', 'Wren', '--yes')
    await site.serves('/news', 'News, by Wren')
  }, 300_000)

  test('nothing of approvals in the inbox, the approvals list or upgrade check', async () => {
    for (const who of [ADA, LEE, ADMIN_LOGIN]) {
      site.as(who)
      nothingOfApprovals(await site.done('inbox'))
      const listed = await site.json<{ workspaces: unknown[]; items?: unknown }>(
        'approvals',
        'list',
        '--history',
      )
      expect(listed.workspaces).toEqual([])
      // Story 692: a page's own requests are no longer listed.
      expect(listed.items).toBeUndefined()
    }
    site.as(ADMIN_LOGIN)
    nothingOfApprovals(await site.done('upgrade', 'check'))
  }, 300_000)

  test('no approval webhook is raised, while publishing is heard', async () => {
    // Published last of all: deliveries go out in the order raised, so every earlier one has.
    site.as(ADA)
    const last = await site.json<{ key: string }>(
      'content',
      'new',
      '/Home/Last of all',
      '--type',
      'textPage',
      '--set',
      'title=Last',
      '--publish',
    )
    await hooks.heard('Crombolo.ContentPublish', last.key)
    expect(hooks.events.filter((e) => APPROVAL_EVENTS.includes(e))).toEqual([])
  }, 300_000)
  test('site apply and site import write every page, leaving nothing out', async () => {
    site.as(ADMIN_LOGIN)
    await site.done('content', 'update', '/Home/Policies/Privacy', '--set', 'title=Privacy, again')
    const applied = await site.json<{ workspace: unknown }>(
      'site',
      'apply',
      '--resolve-all=take-bundle',
    )
    expect(applied.workspace).toBeNull()
    expect(await title('/Home/Policies/Privacy')).toBe('Privacy as it was')

    await site.done('content', 'update', '/Home/Policies/Privacy', '--set', 'title=Privacy, again')
    const imported = await site.json<{ workspace: unknown }>(
      'site',
      'import',
      'before.tgz',
      '--replace',
      '--backup-taken',
    )
    expect(imported.workspace).toBeNull()
    expect(await title('/Home/Policies/Privacy')).toBe('Privacy as it was')
  }, 300_000)
}

describe('a site that never set a workflow up works as before (story 686)', () => {
  asBefore('never-set-up', async () => {})
})

describe('a site whose workflows are set up but turned off works as before (stories 686, 687)', () => {
  asBefore('turned-off', async (site) => {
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
    for (const [alias, label, covers] of [
      ['noticeReview', 'Notice review', ['--content-type', 'notice']],
      ['homeReview', 'Home review', ['--content-type', 'textPage']],
      ['mediaReview', 'Media review', ['--kind', 'media']],
    ] as const)
      await site.done('workflows', 'new', alias, '--name', label, ...covers, '--approver', 'legal')
    const off = await site.done('workflows', 'off', '--keep')
    expect(off).toContain('Workflows are off.')
  })
})
