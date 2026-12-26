/**
 * Story 862: `content update` and `content block …` save and publish the language they name alone,
 * in a site's own folder and on a hosted one, in a workspace and with `--to-main`.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import type { Ran } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Cleanup, folderSite, hostedSite } from './support/one-language-sites.ts'
import { DE, EN } from './support/two-languages.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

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
      const { run, live, draft } = await open(cleanup, {})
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
      const { run, live, draft } = await open(cleanup, {})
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
      const { run, live, draft } = await open(cleanup, { mainWorkspaceOnly: true })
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
      const { run, live } = await open(cleanup, { mainWorkspaceOnly: true }, false)
      const args = update('--set', 'footer=New', '--publish', '--to-main', ...json)
      const every = JSON.parse(ok(await run('admin', ...args)))
      expect(every.cultures.sort()).toEqual([DE, EN])
      expect((await live()).footer).toBe('New')
    })
  })

test('a hosted site from before this publishes every language, so nothing is sent to it', async () => {
  const { run, live, site } = await hostedSite(cleanup, {})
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
