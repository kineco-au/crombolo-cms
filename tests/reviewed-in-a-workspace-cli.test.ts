/** Story 1340 at the command line: who may publish and not write publishes what others wrote. */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { DocumentPermissions } from '@crombolo/core'
import { type Db, UserGroupRepository } from '@crombolo/data'
import { signInAsGroup } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const NOTE = `import { pageType } from '@crombolo/crombolo/schema'

export const note = pageType({ name: 'Note', allowAtRoot: true })
`

let here: LocalSite
const run = (...args: string[]) => cli(here, args, { CROMBOLO_CLI_ACCESS: 'sign-in' })
const ok = (...args: string[]) => {
  const done = run(...args)
  expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
  return done.out
}
const as = async (who: string) => keepSignIn(here, await sessionFor(here, `${who}@example.com`))

/** Lets reviewers do all an administrator may but these. */
async function reviewersWithout(db: Db, gone: readonly string[]) {
  const groups = new UserGroupRepository(db)
  const admins = await groups.byAlias('admin')
  if (!admins) throw new Error('The site has no administrators.')
  const { id: _, ...rest } = admins
  const top = { root: true, key: null }
  const saved = await groups.save({
    ...rest,
    key: (await groups.byAlias('reviewer'))?.key ?? crypto.randomUUID(),
    alias: 'reviewer',
    name: 'Reviewer',
    startNodes: { document: top, media: top, element: top, blueprint: top },
    permissions: rest.permissions.filter((each) => !gone.includes(each)),
  })
  expect(saved).toBe('saved')
}

const { Create, Update, Publish } = DocumentPermissions

beforeAll(async () => {
  here = localSite('reviewed-cli')
  writeFiles(here.dir, { 'components/content-types/note.type.ts': NOTE })
  const synced = cli(here, ['types', 'sync'])
  expect(synced.code, synced.err).toBe(0)
  const h = await serveSite(here)
  try {
    await reviewersWithout(h.server.db, [Create, Update])
    for (const group of ['writer', 'reviewer']) await signInAsGroup(h, group)
  } finally {
    await h.db.close()
  }
}, 120_000)
afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

test('it is tried and published with Publish, and without it both refuse in the same words', async () => {
  await as('writer')
  for (const name of ['Offer', 'Prices']) {
    ok('workspace', 'open', name)
    ok('content', 'new', `/${name}`, '--type', 'note', '--workspace', name)
    ok('workspace', 'request', name, '--notify', 'reviewer')
  }
  await as('reviewer')
  const own = run('content', 'new', '/Mine', '--type', 'note', '--workspace', 'Offer')
  expect(own.code).not.toBe(0)
  ok('workspace', 'publish', 'Offer', '--dry-run')
  ok('workspace', 'publish', 'Offer', '--yes')
  ok('content', 'show', '/Offer')

  await withSiteDb(here, (db) => reviewersWithout(db, [Create, Update, Publish]))
  const says = 'You may not make these changes to the page "Prices".'
  for (const how of ['--dry-run', '--yes']) {
    const done = run('workspace', 'publish', 'Prices', how)
    expect(done.out + done.err, how).toContain(says)
    if (how === '--yes') expect(done.code).toBe(22)
  }
}, 240_000)
