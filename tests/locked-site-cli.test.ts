/** Story 1277: a site with its content locked refuses a command in its own folder, and says why. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { connect, WorkspaceRepository } from '@crombolo/data'
import { changing, least, nameOf, takes } from './support/changing-commands.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'

const LOCKED = {
  CROMBOLO_CONTENT: 'locked',
  CROMBOLO_CONTENT_EDITED_AT: 'https://edit.example.test/crombolo',
}
const REASON = 'This site takes its content by change'
const WHERE = 'https://edit.example.test/crombolo'

/** What a locked site takes: a package's change, staged as one sent from another site is. */
const TAKES = new Set(['site apply', 'site import', 'site deploy'])

/** What a command asks for beside what it cannot do without, looked at before the site is. */
const GIVEN: Record<string, string[]> = {
  'content access set': ['--group', 'made-up'],
  'content block move': ['--first'],
  'content block update': ['--set', 'heading=Spring'],
  'content menu move': ['--first'],
  'content new': ['--type', 'made-up'],
  'content update': ['--name', 'Spring'],
  'media access set': ['--anyone'],
  'media update': ['--name', 'Spring'],
  'synonyms add': ['another'],
  'synonyms update': ['--add', 'another'],
}
/** The same for those whose arguments have to be there. */
const INSTEAD: Record<string, string[]> = {
  'media import': ['media', 'import', 'crombolo.config.ts'],
  'media rollback': ['media', 'rollback', '/second.txt', 'previous'],
  'seo set': ['seo', 'set', 'siteName', 'Spring'],
  'seo unset': ['seo', 'unset', 'siteName'],
}
/** Refused here for want of a shop, and of an extension, before any workspace is looked for. */
const WANTS_MORE = new Set(['commerce match', 'extension settings'])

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
    writeFileSync(join(here.dir, 'notes.txt'), 'Notes')
    for (const words of [
      ['import', 'notes.txt'],
      ['update', '/notes.txt', '--name', 'second.txt'],
    ]) {
      const changed = cli(here, ['media', ...words, '--workspace', 'Media', '--new'])
      expect(changed.code, changed.err).toBe(0)
      expect(cli(here, ['workspace', 'publish', 'Media', '--yes']).code).toBe(0)
    }
  })
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  const asked = changing.filter((one) => takes(one) && !TAKES.has(nameOf(one)))

  for (const one of asked)
    test(`${nameOf(one)} is refused before it opens a workspace`, async () => {
      const name = nameOf(one)
      const words = INSTEAD[name] ?? [...least(one), ...(GIVEN[name] ?? [])]
      const args = [...words, '--workspace', name, '--new']
      const ran = cli(here, args, LOCKED)
      expect(await open()).not.toContain(name)
      if (WANTS_MORE.has(name)) return
      expect(ran.err).toContain(REASON)
      expect(ran.err).toContain(WHERE)
      expect(ran.code, ran.err).toBe(8)
    }, 30_000)

  for (const args of [
    ['dictionary', 'set', 'Nav.Home', 'Home', '--culture', 'en-US'],
    ['dictionary', 'remove', 'Nav.Home'],
    ['dictionary', 'rename', 'Nav.Home', 'Nav.Start'],
    ['dictionary', 'move', 'Nav.Home', '--top'],
    ['languages', 'add', 'fr-FR'],
    ['languages', 'update', 'en-US', '--name', 'English'],
    ['languages', 'remove', 'en-US'],
    ['workflows', 'new', 'signOff', '--kind', 'media', '--approver', 'editor'],
    ['workflows', 'remove', 'signOff'],
    ['synonyms', 'add', 'post', 'mail', '--workspace', 'Mine', '--new'],
    ['users', 'groups', 'new', 'writers', '--name', 'Writers'],
    ['users', 'groups', 'update', 'editor', '--name', 'Editors'],
    ['users', 'groups', 'update', 'editor', '--start-at', 'root'],
    ['users', 'groups', 'remove', 'editor'],
    ['users', 'groups', 'access', 'set', 'editor', '/', '--permission', 'none'],
    ['users', 'groups', 'access', 'clear', 'editor', '/'],
    ['content', 'history', 'keep', '/', 'previous'],
    ['workspace', 'open', 'Mine'],
    ['recycle-bin', 'restore', 'Home'],
    ['domains', 'set', '/', '--host', 'a.example.test'],
  ])
    test(`${args.slice(0, 2).join(' ')}, which the back office refuses there, is refused`, async () => {
      const ran = cli(here, args, LOCKED)
      expect(ran.err).toContain(REASON)
      expect(ran.err).toContain(WHERE)
      expect(ran.code, ran.err).toBe(8)
    }, 30_000)

  test('a user group defined outside the site is said to be', () => {
    for (const args of [
      ['users', 'groups', 'new', 'writers', '--name', 'Writers'],
      ['users', 'groups', 'access', 'clear', 'editor', '/'],
    ]) {
      const ran = cli(here, args, { ...LOCKED, CROMBOLO_GROUPS_MANAGED_BY: 'directory' })
      expect(ran.err).toContain('user groups are defined outside it')
      expect(ran.code, ran.err).toBe(8)
    }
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
    expect(published.code).toBe(8)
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
      ['seo', 'set', 'indexable', 'false'],
      ['release', 'new', 'Spring'],
      ['maintenance', 'status'],
    ]) {
      const ran = cli(here, args, LOCKED)
      expect(ran.err, args.join(' ')).not.toContain(REASON)
      expect(ran.code, `${args.join(' ')}: ${ran.err}`).toBe(0)
    }
  }, 60_000)
})

describe('a hosted site with its content locked', () => {
  let hosted: HostedContent
  beforeAll(async () => {
    hosted = await hostedContent()
    await hosted.ok('workspace', 'open', 'Before')
    Object.assign(hosted.h.server.config, { contentEditing: 'locked', contentEditedAt: WHERE })
  }, 60_000)
  afterAll(() => hosted.close())

  for (const args of [
    ['content', 'new', '/Spring', '--type', 'contentPage', '--workspace', 'Mine', '--new'],
    ['dictionary', 'set', 'Nav.Home', 'Home', '--culture', 'en-US'],
    ['workspace', 'open', 'Mine'],
  ])
    test(`${args.slice(0, 2).join(' ')} --profile is refused with the same`, async () => {
      const ran = await hosted.run(...args)
      expect(ran.err).toContain(REASON)
      expect(ran.err).toContain(WHERE)
      expect(ran.code, ran.err).toBe(8)
    }, 30_000)

  test('workspace publish --profile of one opened before is too', async () => {
    const ran = await hosted.run('workspace', 'publish', 'Before', '--yes')
    expect(ran.err).toContain(REASON)
    expect(ran.err).toContain(WHERE)
    expect(ran.code, ran.err).toBe(8)
  }, 30_000)
})
