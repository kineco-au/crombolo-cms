/**
 * Story 816 where pages go without an editor removing them: `crombolo content delete` and the
 * recycle bin's commands, undoing an import, replacing the site's content and an extension's
 * root. None leaves a page without its sign-in and no-access pages.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { contentImport } from '@crombolo/cli'
import { NodeRepository } from '@crombolo/data'
import { exportSite } from '@crombolo/server'
import {
  type ContentSet,
  checkRevert,
  exportBundle,
  importBundle,
  revertRun,
} from '@crombolo/transfer'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { type AccessSite, accessSite } from './support/access-site.ts'
import { writeTreeSchema } from './support/content-tree.ts'
import { dialectUnderTest } from './support/db.ts'
import { signInAsGroup, V1 } from './support/harness.ts'
import { type LocalSite, localSite, serveSite, withSiteDb } from './support/local-site.ts'
import { cliLive } from './support/published.ts'

const open: AccessSite[] = []
const dirs: string[] = []
const temp = (name: string) => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const dir = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  dirs.push(dir)
  return dir
}
const close = async (s: AccessSite) => {
  await s.h.db.close().catch(() => {})
  rmSync(s.root, { recursive: true, force: true })
}
afterEach(async () => {
  for (const s of open.splice(0)) await close(s)
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A site whose database a command's own connection opens too. */
async function site() {
  const s = await accessSite({ sqliteFile: join(temp('access-db'), 'site.sqlite') })
  open.push(s)
  return s
}
const USED = 'Used as the sign-in or no-access page of "Members". Give that page another first.'
const trashed = async (s: AccessSite, key: string) =>
  (await new NodeRepository(s.h.server.db).byKey(key))?.trashed

describe(`undoing an import (${dialectUnderTest}, story 816)`, () => {
  /** The page exported and deleted, then imported: a run that made it. */
  const imported = async (s: AccessSite, name: string) => {
    const { db } = s.h.server
    const key = await s.page(name)
    const node = await new NodeRepository(db).byKey(key)
    const { set } = await exportBundle(db, {
      roots: node ? [node] : [],
      asGiven: [key],
      descendants: true,
      snapshot: 'published',
      blueprints: false,
      withBlobs: false,
      siteName: 'Source',
      nodeId: 'source',
    })
    expect((await s.del(key)).status).toBe(200)
    const run = await importBundle(db, set as ContentSet, { publish: true })
    expect(run.runId, JSON.stringify(run.check.findings)).toBeDefined()
    return { key, runId: run.runId as string }
  }

  test('is refused while a page uses one it made, before anything is put back', async () => {
    const s = await site()
    const { db } = s.h.server
    const { key, runId } = await imported(s, 'New sign-in')
    await s.restrict(s.members, { login: key }, undefined, 'PUT')
    expect((await checkRevert(db, runId)).outstanding.map((f) => [f.code, f.message])).toEqual([
      [
        'access-page-used',
        'Used as the sign-in or no-access page of another page. Give that page another first.',
      ],
    ])
    const refused = await revertRun(db, runId, { mayOpen: 'everyone' })
    expect(refused.runId).toBeUndefined()
    expect(refused.check.outstanding.map((f) => f.message)).toEqual([USED])
    expect(await trashed(s, key)).toBe(false)

    await s.restrict(s.members, {}, undefined, 'PUT')
    expect((await revertRun(db, runId)).runId).toBeDefined()
    expect(await trashed(s, key)).toBe(true)
  }, 60_000)

  test('takes a restricted page it made to the bin with its rule', async () => {
    const s = await site()
    const { key, runId } = await imported(s, 'Club')
    await s.restrict(key)
    const done = await revertRun(s.h.server.db, runId, { force: true })
    expect(done.runId, JSON.stringify(done.check.outstanding)).toBeDefined()
    expect(await trashed(s, key)).toBe(true)
    expect(await s.rules()).toEqual(['Members', 'Club'])
  }, 60_000)
})

describe(`replacing the site's content (${dialectUnderTest}, story 816)`, () => {
  /** A file of the site as it stands, then what `after` makes of it here. */
  const fileOf = async (s: AccessSite) => {
    const out = join(temp('access-file'), 'site.tgz')
    await exportSite(s.h.server.db, s.h.server.config, { out })
    return out
  }
  const replaced = (s: AccessSite, bundle: string, replace: 'replace' | 'replace-all') =>
    contentImport(s.h.server.config, { bundle, replace, backupTaken: true })

  for (const mode of ['replace', 'replace-all'] as const) {
    test(`${mode}: pages here that the file lacks go together, rules and all`, async () => {
      const s = await site()
      const file = await fileOf(s)
      const login = await s.page('Club sign-in')
      const club = await s.page('Club')
      await s.restrict(club, { login, denied: login })
      const done = await replaced(s, file, mode)
      expect(done.problems).toEqual([])
      expect(await s.rules()).toEqual(mode === 'replace' ? ['Members', 'Club'] : ['Members'])
      expect(await trashed(s, login)).toBe(mode === 'replace' ? true : undefined)
    }, 60_000)

    test(`${mode}: a page the file gives its own sign-in page back lets this one's go`, async () => {
      const s = await site()
      const file = await fileOf(s)
      const other = await s.page('Other sign-in')
      await s.restrict(s.members, { login: other, denied: other }, undefined, 'PUT')
      const done = await replaced(s, file, mode)
      expect(done.problems).toEqual([])
      expect(await trashed(s, other)).toBe(mode === 'replace' ? true : undefined)
      expect(await s.rules()).toEqual(['Members'])
    }, 60_000)

    test(`${mode}: refused where a page it keeps would lose its sign-in page`, async () => {
      const s = await site()
      const open = await s.page('Open')
      const file = await fileOf(s)
      const other = await s.page('Other sign-in')
      await s.restrict(open, { login: other, denied: other })
      const done = await replaced(s, file, mode)
      const rules = await s.rules()
      // The file says nothing of who may see it, so its rule here stays, and what it names.
      expect(done.problems).toEqual([
        'Used as the sign-in or no-access page of "Open". Give that page another first.',
      ])
      expect(done.runId).toBeUndefined()
      expect(rules).toEqual(['Members', 'Open'])
      expect(await trashed(s, other)).toBe(false)
    }, 60_000)
  }
})

describe('from the command line, in a site folder (story 816)', () => {
  let here: LocalSite
  const run = (...args: string[]) => cliLive(here, args)
  const ok = (...args: string[]) => {
    const done = run(...args)
    expect(done.code, done.err).toBe(0)
    return done
  }
  const refused = (says: string, ...args: string[]) => {
    const plain = run(...args)
    expect(plain.code, plain.out).toBe(ERROR_KINDS.refused.exitCode)
    expect(plain.err.replace(/\s+/g, ' ')).toContain(says)
    const asJson = run(...args, '-o', 'json')
    expect(asJson.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(`${asJson.out}${asJson.err}`).toContain(JSON.stringify(says).slice(1, -1))
  }

  test('content delete, recycle-bin empty and restore refuse with the same reasons', async () => {
    here = localSite('access-cli')
    dirs.push(here.dir)
    writeTreeSchema(here.dir)
    ok('types', 'sync')
    for (const name of ['Login', 'Members', 'Other'])
      ok('content', 'new', `/${name}`, '--type', 'contentPage')
    const h = await serveSite(here, {}, {}, { eachPublished: true })
    try {
      expect((await h.post(`${V1}/member-group`, { name: 'Subscribers' })).status).toBe(201)
      await signInAsGroup(h, 'writer', 'writer@example.com')
    } finally {
      await h.db.close()
    }
    ok(
      ...['content', 'access', 'set', '/Members', '--group', 'Subscribers'],
      ...['--login-page', '/Login', '--no-access-page', '/Login'],
    )
    refused(USED, 'content', 'delete', '/Login')
    refused(USED, 'content', 'delete', '/Login', '--dry-run')

    ok('content', 'delete', '/Members')
    ok('content', 'delete', '/Login')
    refused(
      'The sign-in or no-access page of "Members" is in the recycle bin. Restore it first.',
      ...['recycle-bin', 'restore', 'Members'],
    )
    ok('recycle-bin', 'restore', 'Login')
    ok('recycle-bin', 'restore', 'Members')

    // As a release before this one could leave it: the sign-in page binned, its user not.
    ok('content', 'delete', '/Other')
    await withSiteDb(here, async (db) => {
      const [login] = await db.query<{ id: number }>("SELECT id FROM node WHERE text = 'Login'")
      await db.q
        .updateTable('node')
        .set({ trashed: db.dialect.boolValue(true) as boolean })
        .where('id', '=', Number(login?.id))
        .execute()
      await new NodeRepository(db).move(Number(login?.id), -20)
    })
    refused(USED, 'recycle-bin', 'empty', '--yes')
    refused(USED, 'recycle-bin', 'empty', '--dry-run')
    const names = async () =>
      withSiteDb(
        here,
        async (db) =>
          (
            await db.query<{ text: string }>(
              "SELECT text FROM node WHERE text IN ('Login','Other')",
            )
          ).length,
      )
    expect(await names()).toBe(2)
    ok('recycle-bin', 'restore', 'Login')
    ok('recycle-bin', 'empty', '--yes')
    expect(await names()).toBe(1)
  }, 180_000)
})
