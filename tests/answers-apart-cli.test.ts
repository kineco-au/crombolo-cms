/**
 * Story 907: `workspace resolve` settles the one part it names, here and on a hosted site;
 * story 971: and not over a value another than the one `conflicts` showed.
 */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Ran } from './support/command.ts'
import { CONTENT_SITE } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { hostedContent } from './support/hosted-content.ts'
import { localSite } from './support/local-site.ts'
import { commandBesideLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

setDefaultTimeout(180_000)

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

async function follow(run: (...args: string[]) => Promise<Ran>) {
  const ok = async (...args: string[]) => {
    const done = await run(...args)
    expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
    return done.out
  }
  const both = (side: string) => ['--set', `title=${side} title`, '--set', `body=<p>${side}</p>`]
  /** What it lists; it ends as refused while there are any. */
  const conflicts = async () => (await run('workspace', 'conflicts', 'Spring')).out
  await ok('content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=One')
  await ok('content', 'update', '/Home', ...both('Mine'), '--workspace', 'Spring')
  await ok('content', 'update', '/Home', ...both('Theirs'))
  await ok('content', 'publish', '/Home')
  const { key } = JSON.parse(await ok('content', 'show', '/Home', '-o', 'json')) as { key: string }

  const [shown = ''] = (await conflicts()).match(new RegExp(`${key}#title\\S+`)) ?? []
  await ok('content', 'update', '/Home', '--set', 'title=Theirs title again')
  await ok('content', 'publish', '/Home')
  const outdated = await run('workspace', 'resolve', 'Spring', shown, '--mine')
  expect(outdated.code).not.toBe(0)
  expect(`${outdated.out}${outdated.err}`).toContain('changed again')
  expect(await conflicts()).toContain(`${key}#title||`)
  await ok('workspace', 'resolve', 'Spring', `${key}#title||`, '--mine')
  const left = await conflicts()
  expect(left).toContain(`${key}#body||`)
  expect(left).not.toContain(`${key}#title||`)
  expect((await run('workspace', 'publish', 'Spring')).code).not.toBe(0)

  await ok('workspace', 'resolve', 'Spring', `${key}#body||`, '--theirs')
  expect(await conflicts()).not.toContain(key)
  await ok('workspace', 'publish', 'Spring', '--yes')
  const now = await ok('content', 'show', '/Home', '-o', 'json')
  expect(now).toContain('Mine title')
  expect(now).toContain('Theirs')
  expect(now).not.toContain('<p>Mine</p>')
}

describe('workspace resolve', () => {
  test(`on a hosted site (${dialectUnderTest})`, async () => {
    const hosted = await hostedContent({ workspaces: true })
    cleanup.push(hosted.close)
    await follow(hosted.run)
  })

  test('in a site’s own folder', async () => {
    const here = localSite('answers-apart')
    cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
    writeFiles(here.dir, CONTENT_SITE)
    writeFileSync(join(here.dir, 'crombolo.config.ts'), 'export default { workspaces: true }\n')
    const run = (...args: string[]) => commandBesideLive(args, { cwd: here.dir, env: here.env() })
    expect((await run('types', 'sync')).code).toBe(0)
    await follow(run)
  })
})
