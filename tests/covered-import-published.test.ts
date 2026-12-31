/**
 * An import that a workflow covers, staged and never sent for approval, is refused where it is
 * published, from the command line and from the change's page, and is published once approved.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, DocumentRepository, WorkspaceRepository } from '@crombolo/data'
import { seedKey } from '@crombolo/server'
import { commandBeside } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, giveAdminsInstallCode, signInAsGroup } from './support/harness.ts'
import { hostedContent } from './support/hosted-content.ts'
import { writeFiles } from './support/schema-files.ts'

const PAGE = (title: string) => `import { page } from '@crombolo/crombolo/content'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, { name: 'Privacy', values: { title: '${title}' } })
`
// Nobody is an editor as the import is staged, so it can't be sent.
const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../content-types/contentPage.type.ts'

export const signOff = workflow({
  name: 'Sign-off',
  appliesTo: { contentTypes: [contentPage], kinds: ['types'] },
  stages: [{ alias: 'editors', approvers: ['editor'] }],
})
`
const COVERED = 'A workflow covers this workspace: send it for approval.'
const API = `${BACKOFFICE}/crombolo/api`

let site: Awaited<ReturnType<typeof hostedContent>>
let laptop: string

const git = (...args: string[]) => {
  const ran = Bun.spawnSync(
    ['git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
    { cwd: laptop },
  )
  expect(ran.exitCode, ran.stderr.toString()).toBe(0)
}
const run = (...args: string[]) =>
  commandBeside([...args, '--profile', 'prod'], {
    cwd: laptop,
    env: {
      ...process.env,
      // The laptop's own, apart from the database under test.
      CROMBOLO_DB: 'sqlite',
      CROMBOLO_SQLITE_FILE: ':memory:',
      CROMBOLO_PROFILES_FILE: join(site.dir, 'profiles'),
      CROMBOLO_TOKEN: site.token,
    },
  })
const live = async () => {
  const page = await new DocumentRepository(site.db, {
    nodeState: site.h.server.schema.nodeState,
  }).byKey(seedKey('content/privacy'))
  return page?.published ? page.values.find((v) => v.alias === 'title')?.value : undefined
}

const commit = (title: string) => {
  writeFiles(laptop, { 'content/pages/privacy.ts': PAGE(title) })
  git('add', '-A')
  git('commit', '--quiet', '-m', title)
}
/** Deploys what was committed, which waits, and gives its change. */
const deployed = async () => {
  const ran = await run('site', 'deploy', '--yes', '--no-restart')
  const change = /The change ([\w-]+)/.exec(ran.out + ran.err)?.[1] as string
  expect(change, ran.out + ran.err).toBeTruthy()
  return change
}

beforeAll(async () => {
  site = await hostedContent(
    { runtimeInstalls: true },
    { access: 'all', files: { 'components/workflows/signOff.ts': WORKFLOW } },
  )
  await giveAdminsInstallCode(site.h)
  laptop = mkdtempSync(join(process.cwd(), 'output', 'covered-import-'))
  for (const part of ['schema', 'components'])
    cpSync(join(site.root, part), join(laptop, part), { recursive: true })
  git('init', '--quiet', '--initial-branch', 'main')
  git('commit', '--quiet', '--allow-empty', '-m', 'As it is')
}, 60_000)
afterAll(async () => {
  rmSync(laptop, { recursive: true, force: true })
  await site.close()
})

const workspaceOf = async (change: string) =>
  (await new WorkspaceRepository(site.db).all()).find(
    (w) => w.key === change || w.stagedChanges?.some((staged) => staged.key === change),
  )
/** From the command line and from its page, now and at a time. */
const refusedEverywhere = async (change: string) => {
  const held = await workspaceOf(change)
  expect(held).toMatchObject({ stagedAsCame: true, state: 'open' })
  expect(held?.sent).toBeFalsy()
  const refused = await run('changes', 'publish', change, '--yes')
  expect(refused.code, refused.out + refused.err).not.toBe(0)
  expect(refused.out + refused.err).toContain(COVERED)
  const page = `${API}/workspaces/${held?.key}`
  expect(await site.h.json(page)).toMatchObject({ covered: true, mayPublish: false })
  for (const asked of [{}, { at: '2090-01-01T09:00:00Z' }]) {
    const answer = await site.h.post(`${page}/publish`, asked)
    expect(answer.status, await answer.clone().text()).toBe(409)
    expect(await answer.text()).toContain(COVERED)
  }
  return page
}

describe(`an import a workflow covers (${dialectUnderTest})`, () => {
  test('of a type alone, staged and never sent, is refused', async () => {
    writeFiles(laptop, {
      'components/content-types/note.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const note = pageType({ name: 'Notice' })
`,
    })
    git('add', '-A')
    git('commit', '--quiet', '-m', 'Notice')
    await refusedEverywhere(await deployed())
    const note = await new ContentTypeRepository(site.db).byAlias('note')
    expect(note?.name).toBe('Note')
  }, 120_000)

  test('of a page, staged and never sent, is published only once it is approved', async () => {
    commit('As imported')
    const page = await refusedEverywhere(await deployed())
    expect(await live()).toBeUndefined()

    const editor = await signInAsGroup(site.h, 'editor', 'editor@example.com')
    const { findings } = await site.h.json<{ findings: Array<{ id: string }> }>(`${page}/publish`)
    const sent = await site.h.post(`${page}/send`, { accept: findings.map((f) => f.id) })
    expect(sent.status, await sent.clone().text()).toBe(201)
    const { request } = await site.h.json<{ request: { key: string } }>(`${page}/request`)
    const approved = await editor.post(
      `${API}/approvals/workspace/${encodeURIComponent(request.key)}/approve`,
      {},
    )
    expect(approved.status, await approved.clone().text()).toBe(200)
    expect(await live()).toBe('As imported')
  }, 120_000)

  test('is published by an administrator without approval, who says why', async () => {
    commit('Put right')
    const change = await deployed()
    expect(await live()).toBe('As imported')
    const why = ['--without-approval', '--reason', 'Wrong phone number']
    const published = await run('changes', 'publish', change, ...why, '--yes')
    expect(published.code, published.out + published.err).toBe(0)
    expect(await live()).toBe('Put right')
  }, 120_000)
})
