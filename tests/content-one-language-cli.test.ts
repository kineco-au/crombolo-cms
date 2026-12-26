/**
 * Story 862: `content update` and `content block …` save and publish the language they name alone,
 * in a site's own folder and on a hosted one, in a workspace and with `--to-main`.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Db, UserGroupRepository } from '@crombolo/data'
import { type CromboloConfig, siteDocumentOperations } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { commandBeside, type Ran } from './support/command.ts'
import { CONTENT_SITE } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { ADMIN, signInAsGroup } from './support/harness.ts'
import { hostedContent } from './support/hosted-content.ts'
import { keepSignIn, localSite, serveSite, sessionFor, withSiteDb } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'
import { BULLETIN, bulletinLive, DE, EN, valuesSaid } from './support/two-languages.ts'

setDefaultTimeout(300_000)

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

type Who = 'admin' | 'german'
interface Place {
  run(who: Who, ...args: string[]): Promise<Ran>
  live(): Promise<Record<string, unknown>>
  draft(): Promise<Record<string, unknown>>
}

const GERMAN = { languages: [DE], hasAccessToAllLanguages: false }

async function pageIn(db: Db, config: CromboloConfig, key: string) {
  const { repository } = (await siteDocumentOperations(db, config)).operations
  return {
    live: valuesSaid((await repository.byKeyPublished(key))?.values),
    draft: valuesSaid((await repository.byKey(key))?.values),
  }
}

/** The site served elsewhere, asked with `--profile`. */
async function hostedSite(config: Partial<CromboloConfig>, drafted = true) {
  const site = await hostedContent(config, { files: BULLETIN })
  cleanup.push(site.close)
  const { key } = await bulletinLive(site.db, site.h.server.config, drafted)
  const german = await site.person('german', GERMAN)
  const read = () => pageIn(site.db, site.h.server.config, key)
  const place: Place = {
    run: (who, ...args) => (who === 'admin' ? site.run(...args) : site.runAs(german, ...args)),
    live: async () => (await read()).live,
    draft: async () => (await read()).draft,
  }
  return { ...place, site }
}

/** The site in this folder. */
async function folderSite(config: Partial<CromboloConfig>, drafted = true): Promise<Place> {
  const here = localSite('one-language')
  cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
  writeFiles(here.dir, { ...CONTENT_SITE, ...BULLETIN })
  writeFileSync(
    join(here.dir, 'crombolo.config.ts'),
    `export default ${JSON.stringify({ workspaces: true, ...config })}\n`,
  )
  const command = (...args: string[]) => commandBeside(args, { cwd: here.dir, env: here.env() })
  const synced = await command('types', 'sync')
  expect(synced.code, synced.err).toBe(0)
  const h = await serveSite(here, { workspaces: true })
  let key = ''
  try {
    key = (await bulletinLive(h.server.db, h.server.config, drafted)).key
    const groups = new UserGroupRepository(h.server.db)
    const { id: _, ...admins } = (await groups.byAlias('admin')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    const top = { root: true, key: null }
    await groups.save({
      ...admins,
      key: randomUUID(),
      alias: 'german',
      name: 'German',
      startNodes: { document: top, media: top, element: top, blueprint: top },
      ...GERMAN,
    })
    await signInAsGroup(h, 'german')
  } finally {
    await h.db.close()
  }
  const sessions = {
    admin: await sessionFor(here, ADMIN.username),
    german: await sessionFor(here, 'german@example.com'),
  }
  const read = () => withSiteDb(here, (db) => pageIn(db, here.config, key))
  return {
    async run(who, ...args) {
      await keepSignIn(here, sessions[who])
      return command(...args)
    },
    live: async () => (await read()).live,
    draft: async () => (await read()).draft,
  }
}

const PAGE = `/Bulletin ${EN}`
const german = ['--culture', DE]
const json = ['-o', 'json']
const update = (...more: string[]) => ['content', 'update', PAGE, ...more]
const block = (does: string, ...more: string[]) => ['content', 'block', does, PAGE, 'own', ...more]
const ok = (ran: Ran) => {
  expect(ran.code, ran.out + ran.err).toBe(0)
  return ran.out
}

const PLACES = { 'in this folder': folderSite, 'with --profile': hostedSite }

for (const [where, open] of Object.entries(PLACES))
  describe(`one language, ${where} (${dialectUnderTest})`, () => {
    test('is saved and published alone by someone who has that one', async () => {
      const { run, live, draft } = await open({})
      const saved = ok(await run('german', ...update(...german, '--set', 'title=Guten Tag')))
      expect(saved).toContain('A draft')
      expect((await live())[`title@${DE}`]).toBe('Hallo')
      const said = ok(await run('german', ...update(...german, '--publish')))
      expect(said).toContain(`  published in ${DE}\n`)
      expect(await live()).toMatchObject({
        [`title@${EN}`]: 'Hello',
        [`title@${DE}`]: 'Guten Tag',
      })

      const published = [...german, '--publish', ...json]
      for (const args of [
        update('--set', 'title=Moin', ...published),
        block('add', '--type', 'quote', '--alias', 'two', ...published),
        block('move', 'two', '--first', ...published),
        block('update', 'two', '--set', 'words=Zwei', ...published),
        block('remove', 'one', ...published),
      ])
        expect(JSON.parse(ok(await run('german', ...args))), args.join(' ')).toMatchObject({
          changed: true,
          published: true,
          cultures: [DE],
        })
      const now = await live()
      expect(now).toMatchObject({ [`title@${EN}`]: 'Hello', [`title@${DE}`]: 'Moin' })
      expect(JSON.stringify(now[`own@${DE}`])).toContain('Zwei')
      expect(JSON.stringify(now[`own@${EN}`])).toContain('One')

      const before = await draft()
      for (const args of [
        update('--culture', EN, '--set', 'title=x'),
        update('--set', 'title=x'),
        update('--publish'),
        block('remove', 'one', '--culture', EN),
      ]) {
        const refused = await run('german', ...args)
        expect(refused.code, args.join(' ')).toBe(ERROR_KINDS.refused.exitCode)
        expect(refused.err).toContain('You may not do that to this page.')
      }
      expect(await draft()).toEqual(before)

      const every = JSON.parse(ok(await run('admin', ...update('--publish', ...json))))
      expect(every.cultures.sort()).toEqual([DE, EN])
      expect((await live())[`title@${EN}`]).toBe('English draft')
    })

    test('is changed alone in a workspace, and goes live alone with it', async () => {
      const { run, live, draft } = await open({})
      const there = [...german, '--workspace', 'Spring', ...json]
      for (const args of [
        update('--set', 'title=Neu', ...there),
        block('add', '--type', 'quote', '--alias', 'two', ...there),
        block('move', 'two', '--first', ...there),
        block('update', 'two', '--set', 'words=Zwei', ...there),
        block('remove', 'one', ...there),
      ])
        expect(JSON.parse(ok(await run('german', ...args))), args.join(' ')).toMatchObject({
          changed: true,
          published: false,
          cultures: [],
          workspace: 'Spring',
        })
      const refused = await run('german', ...update('--set', 'title=x', '--workspace', 'Spring'))
      expect(refused.err).toContain('You may not do that to this page.')
      expect((await draft())[`title@${DE}`]).toBe('Hallo')
      ok(await run('admin', 'workspace', 'publish', 'Spring', '--yes'))
      const now = await live()
      expect(now).toMatchObject({ [`title@${EN}`]: 'Hello', [`title@${DE}`]: 'Neu' })
      expect(JSON.stringify(now[`own@${DE}`])).toContain('Zwei')
      expect((await draft())[`title@${EN}`]).toBe('English draft')
    })

    test('goes into Main alone with --to-main', async () => {
      const { run, live, draft } = await open({ mainWorkspaceOnly: true })
      const toMain = ['--publish', '--to-main', ...json]
      const args = update(...german, '--set', 'title=Neu', ...toMain)
      const done = JSON.parse(ok(await run('german', ...args)))
      expect(done).toMatchObject({ published: true, cultures: [DE] })
      expect(done.publishedToMain).toMatchObject({ workspace: expect.any(String) })
      expect(await live()).toMatchObject({ [`title@${EN}`]: 'Hello', [`title@${DE}`]: 'Neu' })
      expect((await draft())[`title@${EN}`]).toBe('English draft')

      const before = await live()
      for (const more of [['--culture', EN], []]) {
        const refused = await run('german', ...update(...more, '--set', 'title=x', ...toMain))
        expect(refused.code, refused.out).toBe(ERROR_KINDS.refused.exitCode)
      }
      expect(await live()).toEqual(before)
    })

    test('goes into Main with the others where --to-main names none', async () => {
      const { run, live } = await open({ mainWorkspaceOnly: true }, false)
      const args = update('--set', 'footer=New', '--publish', '--to-main', ...json)
      const every = JSON.parse(ok(await run('admin', ...args)))
      expect(every.cultures.sort()).toEqual([DE, EN])
      expect((await live()).footer).toBe('New')
    })
  })

test('a hosted site from before this publishes every language, so nothing is sent to it', async () => {
  const { run, live, site } = await hostedSite({})
  const sent: string[] = []
  site.between.before = (request) => void sent.push(new URL(request.url).pathname)
  site.between.after = (_request, answer) => {
    if (!answer.headers.get('content-type')?.includes('json')) return answer
    const headers = new Headers(answer.headers)
    headers.delete('content-length')
    return new Response(
      answer.body
        ?.pipeThrough(new TextDecoderStream())
        .pipeThrough(
          new TransformStream<string, string>({
            transform: (text, to) => to.enqueue(text.replace('"content-one-language",', '')),
          }),
        )
        .pipeThrough(new TextEncoderStream()),
      { status: answer.status, headers },
    )
  }
  const before = await live()
  for (const args of [
    update('--set', 'title=Neu', ...german, '--publish'),
    block('remove', 'one', ...german, '--publish'),
  ]) {
    const refused = await run('admin', ...args)
    expect(refused.code, refused.out).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.err).toContain('This site needs a newer crombolo for this command.')
  }
  expect(sent.filter((path) => /content-(changes|blocks)/.test(path))).toEqual([])
  expect(await live()).toEqual(before)
  ok(await run('admin', ...update('--set', 'title=Neu', ...german)))
})
