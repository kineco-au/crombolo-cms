/** Story 1277: a site with its content locked refuses a command in its own folder, and says why. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { connect, WorkspaceRepository } from '@crombolo/data'
import { changing, least, nameOf, takes } from './support/changing-commands.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'

const LOCKED = {
  CROMBOLO_CONTENT: 'locked',
  CROMBOLO_CONTENT_EDITED_AT: 'https://edit.example.test/crombolo',
}
const REASON = 'This site takes its content by change'
const WHERE = 'https://edit.example.test/crombolo'

/** What opens no workspace though it was given one to open, with why. */
const ELSEWHERE: Record<string, string> = {}

let here: LocalSite
const open = async () => {
  const db = await connect({ dialect: 'sqlite', file: here.config.sqliteFile })
  try {
    return (await new WorkspaceRepository(db).all()).map((w) => w.name)
  } finally {
    await db.close()
  }
}

describe('a site with its content locked', () => {
  beforeAll(() => {
    here = localSite('locked-site')
    expect(cli(here, ['types', 'sync']).code).toBe(0)
    expect(cli(here, ['content', 'find']).code).toBe(0)
  })
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  const asked = changing.filter(takes)

  for (const one of asked)
    test(`${nameOf(one)} is refused before it opens a workspace`, async () => {
      const args = [...least(one), '--workspace', nameOf(one), '--new']
      const ran = cli(here, args, LOCKED)
      expect(await open()).toEqual([])
      if (ELSEWHERE[nameOf(one)]) return
      expect(ran.err).toContain(REASON)
      expect(ran.err).toContain(WHERE)
      expect(ran.code).toBe(8)
    }, 30_000)

  for (const args of [
    ['dictionary', 'set', 'Nav.Home', 'Home', '--culture', 'en-US'],
    ['dictionary', 'remove', 'Nav.Home'],
    ['dictionary', 'rename', 'Nav.Home', 'Nav.Start'],
    ['dictionary', 'move', 'Nav.Home', '--top'],
    ['languages', 'add', 'fr-FR'],
    ['languages', 'update', 'en-US', '--name', 'English'],
    ['languages', 'remove', 'en-US'],
    ['workflows', 'new', 'sign-off', '--kind', 'media', '--approver', 'editor'],
    ['workflows', 'remove', 'sign-off'],
    ['synonyms', 'add', 'post', 'mail'],
    ['workspace', 'open', 'Mine'],
    ['recycle-bin', 'restore', 'Home'],
    ['domains', 'set', '/', '--host', 'a.example.test'],
  ])
    test(`${args.slice(0, 2).join(' ')}, which the back office refuses there, is refused`, async () => {
      const ran = cli(here, args, LOCKED)
      expect(ran.err).toContain(REASON)
      expect(ran.err).toContain(WHERE)
      expect(await open()).toEqual([])
    }, 30_000)

  test('a dry run says the same', () => {
    const args = ['dictionary', 'set', 'Nav.Home', 'Home', '--culture', 'en-US', '--dry-run']
    expect(cli(here, args, LOCKED).err).toContain(REASON)
  }, 30_000)

  test('a workspace opened before it was locked is not written to, and its publish says why', async () => {
    expect(cli(here, ['workspace', 'open', 'Before']).code).toBe(0)
    const made = cli(here, ['media', 'folder', 'new', 'Photos', '--workspace', 'Before'], LOCKED)
    expect(made.err).toContain(REASON)
    const published = cli(here, ['workspace', 'publish', 'Before', '--yes'], LOCKED)
    expect(published.code).not.toBe(0)
    expect(published.err).toContain(REASON)
    expect(published.err).toContain(WHERE)
    expect(cli(here, ['workspace', 'discard', 'Before', '--yes']).code).toBe(0)
  }, 60_000)

  test('what it reads, and what a locked site keeps itself, go on', () => {
    for (const args of [
      ['content', 'find'],
      ['dictionary', 'list'],
      ['languages', 'list'],
      ['workspace', 'list'],
      ['types', 'sync'],
      ['release', 'new', 'Spring'],
      ['maintenance', 'status'],
    ]) {
      const ran = cli(here, args, LOCKED)
      expect(ran.err, args.join(' ')).not.toContain(REASON)
      expect(ran.code, `${args.join(' ')}: ${ran.err}`).toBe(0)
    }
  }, 60_000)
})
