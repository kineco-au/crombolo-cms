/**
 * Story 831: every command that changes content does the same on a hosted site, with `--profile`,
 * as in a site's own folder: the same answers, refusals and exit codes, as text and as JSON.
 */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import { type Db, FolderRepository } from '@crombolo/data'
import { commandBeside, type Ran } from './support/command.ts'
import { CONTENT_SITE } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { ADMIN } from './support/harness.ts'
import { hostedContent, SITE } from './support/hosted-content.ts'
import { keepSignIn, localSite, sessionFor, withSiteDb } from './support/local-site.ts'
import { commandBesideLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

setDefaultTimeout(300_000)

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const WORKFLOW = {
  'components/workflows/newsroom.ts': `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../../components/content-types/contentPage.type.ts'
export const newsroom = workflow({ name: 'Newsroom', appliesTo: { contentTypes: [contentPage] }, stages: [{ alias: 'review', approvers: ['editor'] }] })
`,
}

/** What is answered with keys and paths of its own left out, in the order they came. */
function plain(dirs: string[]) {
  const keys = new Map<string, string>()
  return ({ code, out, err }: Ran) => {
    const said = (text: string) =>
      dirs
        .reduce((all, dir) => all.replaceAll(dir, '<dir>'), text)
        .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, (key) => {
          if (!keys.has(key)) keys.set(key, `<key ${keys.size}>`)
          return keys.get(key) as string
        })
        .replace(/^( *)(Riverside › local|prod › production)/gm, '$1<site>')
        .replace(/20[23]\d-\d\d-\d\dT[\d:.]+Z/g, (at) => (at.startsWith('2098') ? at : '<when>'))
    return { code, out: said(out), err: said(err) }
  }
}

/** The same site twice, one hosted and one in a folder, each command run on both. */
async function twice(config: Record<string, unknown> = {}, files: Record<string, string> = {}) {
  const hosted = await hostedContent(config, { files })
  cleanup.push(hosted.close)
  const here = localSite('content-beside')
  cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
  writeFiles(here.dir, { ...CONTENT_SITE, ...files })
  writeFileSync(
    join(here.dir, 'crombolo.config.ts'),
    `export default ${JSON.stringify({ workspaces: true, siteName: SITE, ...config })}\n`,
  )
  const folder = (...args: string[]) => commandBesideLive(args, { cwd: here.dir, env: here.env() })
  const synced = await folder('types', 'sync')
  expect(synced.code, synced.err).toBe(0)
  await keepSignIn(here, await sessionFor(here, ADMIN.username))
  const menus = (db: Db) =>
    new FolderRepository(db, ObjectTypes.ElementContainer, ObjectTypes.Element).create({
      name: 'Menus',
      parentKey: null,
    })
  await menus(hosted.db)
  await withSiteDb(here, menus)

  const [told, own] = [plain([hosted.dir, hosted.root]), plain([here.dir])]
  // A hosted site's publish is waited for as a job, which says how far it is (story 1257).
  const there = (ran: Ran) => {
    const { err, ...rest } = told(ran)
    return { ...rest, err: err.replace(/^ {2}(publishing|finishing)…\n/gm, '') }
  }
  const ran = new Set<string>()
  const alike = async (commands: string[][]) => {
    for (const args of commands) {
      ran.add(args.join(' '))
      const [a, b] = [there(await hosted.run(...args)), own(await folder(...args))]
      expect(a, args.join(' ')).toEqual(b)
    }
  }
  return { hosted, folder, alike, ran, here }
}

const page = (path: string, ...more: string[]) => [
  'content',
  'new',
  path,
  '--type',
  'contentPage',
  ...more,
]
const json = ['-o', 'json']
const block = (does: string, ...more: string[]) => [
  'content',
  'block',
  does,
  '/Home',
  'blocks',
  ...more,
]
const menu = (does: string, ...more: string[]) => ['content', 'menu', does, 'main', ...more]

/** Commands with no `--profile`, and why. */
const HERE_ONLY: Record<string, string> = {
  'content export': 'writes this folder’s content files',
  'media fetch': 'brings this folder the files its live site has',
}
/** Commands with `--profile` whose own tests run them on a hosted site. */
const ELSEWHERE =
  /^(content (access|comment|comments|find|history|inspect|rollback|show)|media (access|export|find|folder|history|import|list|rollback|show|storage|update)|recycle-bin (list|restore))\b/

interface Command {
  name: string
  effects: string
  args?: Array<{ name: string }>
}
const specified = () =>
  (
    JSON.parse(readFileSync(join(process.cwd(), 'docs/cli/clispec.json'), 'utf8')) as {
      commands: Command[]
    }
  ).commands.filter(({ name }) => /^(content|media|dictionary|recycle-bin)\b/.test(name))
const profiled = ({ args }: Command) =>
  ['--profile', '--env'].every((flag) => args?.some((arg) => arg.name === flag))

describe(`content commands on a hosted site (${dialectUnderTest})`, () => {
  test('every command that changes content takes --profile, or says why not', () => {
    const without = specified()
      .filter((command) => command.effects !== 'read_only' && !profiled(command))
      .map(({ name }) => name)
    expect(without.sort()).toEqual(Object.keys(HERE_ONLY).sort())
  })

  test('each answers and refuses as it does in a site’s own folder', async () => {
    const { alike, ran, here } = await twice()
    const body = join(here.dir, 'body.md')
    writeFileSync(body, '# Hello\n\nSome **bold**.\n')
    await alike([
      // Pages.
      page('/Home', '--set', 'title=Welcome', '--set-file', `body=${body}`),
      page('/Home/News', ...json),
      page('/Home/News'),
      page('/Home/Dry', '--set', 'title=x', '--dry-run', ...json),
      page('/Nowhere/x'),
      page('/Home/x', '--set', 'nothing=1'),
      ['content', 'new', '/Home/x'],
      ['content', 'new', '/Home/x', '--type', 'note'],
      ['content', 'update', '/Home', '--set', 'title=Hello', '--unset', 'featured'],
      ['content', 'update', '/Home', '--set', 'title=x', '--dry-run', ...json],
      ['content', 'update', '/Home/News', '--name', 'Press', ...json],
      ['content', 'update', '/Home'],
      ['content', 'update', '/Gone', '--set', 'title=x', ...json],
      ['content', 'publish', '/Home', '--dry-run'],
      ['content', 'publish', '/Home', '--descendants'],
      ['content', 'publish', '/Home', ...json],
      ['content', 'publish', '/Gone'],
      ['content', 'publish', '/Home', '--at', '2098-01-04T09:00:00Z'],
      ['content', 'unschedule', '/Home'],
      ['content', 'unpublish', '/Home/Press', '--dry-run', ...json],
      ['content', 'unpublish', '/Home/Press'],
      ['content', 'copy', '/Home', '--to', '/', '--descendants'],
      ['content', 'copy', '/Home/Press', '--to', '/Home', '--dry-run', ...json],
      ['content', 'copy', '/Gone', '--to', '/'],
      page('/Home/Team'),
      ['content', 'sort', '/Home', 'Team', 'Press'],
      ['content', 'sort', '/Home', 'Zed', ...json],
      ['content', 'move', '/Home/Team', '--to', '/', '--dry-run'],
      ['content', 'move', '/Home/Team', '--to', '/', ...json],
      ['content', 'move', '/Home', '--to', '/Home/Press'],
      ['content', 'delete', '/Team', '--dry-run', ...json],
      ['content', 'delete', '/Team'],
      ['content', 'delete', '/Home/Press', '/Gone'],
      // In a workspace, opened by the first change that passes.
      page('/Gone/x', '--workspace', 'Spring'),
      ['content', 'update', '/Home', '--set', 'title=Dry', '--dry-run', '--workspace', 'Spring'],
      ['content', 'update', '/Home', '--set', 'title=Sale', '--workspace', 'Spring'],
      ['content', 'unpublish', '/Home', '--workspace', 'spring', ...json],
      ['content', 'bring-back', '/Home', '--workspace', 'Spring'],
      ['content', 'bring-back', '/Gone', '--workspace', 'Spring', ...json],
      ['content', 'publish', '/Home', '--workspace', 'Spring'],
      // Blocks.
      block('add', '--type', 'highlight', '--alias', 'one', '--set', 'heading=One'),
      block('add', '--type', 'highlight', '--alias', 'two', '--first', ...json),
      block('add', '--type', 'note'),
      block('add', '--type', 'highlight', '--dry-run'),
      block('move', 'one', '--first', '--dry-run'),
      block('move', 'one', '--first', ...json),
      block('update', 'one', '--set', 'heading=Uno', '--settings-set', 'tone=dark'),
      block('update', 'gone', '--set', 'heading=Uno', ...json),
      block('remove', 'two', '--dry-run'),
      block('remove', 'two', ...json),
      // The Library and its menus.
      ['content', 'new', 'library:/Menus/Main', '--type', 'menu', '--set', 'alias=main'],
      ['content', 'update', 'library:/Menus/Main', '--name', 'Top', ...json],
      ['content', 'publish', 'library:/Menus/Top', '--dry-run'],
      ['content', 'publish', 'library:/Menus/Top'],
      ['content', 'copy', 'library:/Menus/Top', '--to', 'library:/'],
      menu('add', '/Home', '--label', 'Start'),
      menu('add', 'https://example.com', '--label', 'Out', ...json),
      menu('add', '/Gone'),
      menu('add', '/Home', '--dry-run'),
      menu('move', 'Out', '--first'),
      menu('move', 'Nope', '--first', ...json),
      menu('show'),
      menu('show', ...json),
      ['content', 'menu', 'show', 'nope'],
      menu('remove', 'Out', '--dry-run'),
      menu('remove', 'Out', ...json),
      // Blueprints.
      ['content', 'blueprint', 'list'],
      ['content', 'blueprint', 'new', 'Landing', '--from', '/Home'],
      ['content', 'blueprint', 'new', 'Landing', '--from', '/Home', ...json],
      ['content', 'blueprint', 'list', '--type', 'contentPage', ...json],
      ['content', 'new', '/From', '--blueprint', 'Landing'],
      ['content', 'blueprint', 'remove', 'Landing'],
      ['content', 'blueprint', 'remove', 'Landing', '--yes', ...json],
      ['content', 'blueprint', 'remove', 'Landing', '--yes'],
      // Media.
      ['media', 'folder', 'new', '/Logos'],
      ['media', 'folder', 'new', '/Logos/Old'],
      ['media', 'move', '/Logos/Old', '--to', '/', '--dry-run'],
      ['media', 'move', '/Logos/Old', '--to', '/', ...json],
      ['media', 'move', '/Logos', '--to', '/Gone'],
      ['media', 'delete', '/Old', '--dry-run', ...json],
      ['media', 'delete', '/Old'],
      ['media', 'delete', '/Old'],
      // Translations.
      ['dictionary', 'list'],
      ['dictionary', 'set', 'Greeting', 'Hello', '--culture', 'en-US'],
      ['dictionary', 'set', 'Greeting', 'Hello', '--culture', 'en-US', ...json],
      ['dictionary', 'set', 'Greeting', 'Hej', '--culture', 'da-DK'],
      ['dictionary', 'set', 'Bye', 'Bye', '--culture', 'en-US', '--parent', 'Greeting'],
      ['dictionary', 'rename', 'Bye', 'Farewell', '--dry-run'],
      ['dictionary', 'rename', 'Bye', 'Farewell', ...json],
      ['dictionary', 'move', 'Farewell', '--top'],
      ['dictionary', 'move', 'Farewell', '--parent', 'Gone', ...json],
      ['dictionary', 'list', ...json],
      ['dictionary', 'remove', 'Farewell'],
      ['dictionary', 'remove', 'Farewell', ...json],
      // What is left.
      ['content', 'check'],
      ['content', 'check', ...json],
      ['recycle-bin', 'empty', '--dry-run'],
      ['recycle-bin', 'empty', '--older-than', '5', '--yes'],
      ['recycle-bin', 'empty'],
      ['recycle-bin', 'empty', '--media', '--yes', ...json],
      ['recycle-bin', 'empty', '--yes'],
      ['recycle-bin', 'empty', '--yes', ...json],
    ])
    // The next test's: each writes or reads a file of its own.
    for (const name of ['dictionary export', 'dictionary import']) ran.add(name)
    const missed = specified()
      .filter((command) => profiled(command) && !ELSEWHERE.test(command.name))
      .map(({ name }) => name)
      .filter((name) => ![...ran].some((line) => `${line} `.startsWith(`${name} `)))
    expect(missed).toEqual([])
  })

  test('translations are written to a file here and read from one here', async () => {
    const { hosted, folder } = await twice()
    const { ok, run, dir } = hosted
    await ok('dictionary', 'set', 'Greeting', 'Hello', '--culture', 'en-US')
    expect((await ok('dictionary', 'export', '--out', 'words.ts')).out).toContain('words.ts')
    const file = join(dir, 'words.ts')
    expect(existsSync(file)).toBe(true)
    await ok('dictionary', 'remove', 'Greeting')
    expect((await ok('dictionary', 'import', 'words.ts', '--dry-run')).out).toContain(
      'would create  Greeting',
    )
    expect((await ok('dictionary', 'list')).out).toContain('No items.')
    const there = await ok('dictionary', 'import', 'words.ts', ...json)
    const own = await folder('dictionary', 'import', file, ...json)
    const [a, b] = [JSON.parse(there.out), JSON.parse(own.out)] as Array<{ change: string }>
    expect(a?.change).toBeTruthy()
    expect({ ...a, change: null }).toEqual({ ...b, change: null })
    expect((await ok('dictionary', 'list')).out).toContain('Greeting')
    writeFileSync(join(dir, 'bad.ts'), 'export const x = 1\n')
    for (const args of [['gone.ts'], ['bad.ts'], ['profiles']]) {
      const refused = await run('dictionary', 'import', ...args)
      expect(refused.code, refused.out).not.toBe(0)
      expect(refused.err).not.toContain('was asked again')
    }
  })

  test('a change names its workspace, there as here, and Main is none to name', async () => {
    const { hosted, folder } = await twice()
    const both = async (...args: string[]) =>
      Promise.all([
        commandBeside([...args, '--profile', 'prod'], {
          cwd: hosted.dir,
          env: {
            ...process.env,
            CROMBOLO_PROFILES_FILE: join(hosted.dir, 'profiles'),
            CROMBOLO_TOKEN: hosted.token,
          },
        }),
        folder(...args, '--workspace', 'main'),
      ])
    const [none, main] = await both('content', 'new', '/Home', '--type', 'contentPage')
    expect([none?.code, main?.code]).toEqual([2, 2])
    expect(none?.err).toContain('Name a workspace to make this change in')
    expect(main?.err).toContain('Main changes only when a workspace is published.')
    expect((await hosted.audit()).filter((entry) => entry.entityType !== 'User')).toEqual([])
  })

  test('a page a workflow covers is held in its workspace, in the same words, until an administrator goes past it', async () => {
    const { hosted, alike, folder } = await twice({}, WORKFLOW)
    await alike([
      page('/Home'),
      page('/Home', '--workspace', 'Set up'),
      ['workspace', 'publish', 'Set up', '--yes'],
      ['workspace', 'publish', 'Set up', '--without-approval', '--yes'],
    ])
    const why = ['--without-approval', '--reason', 'Åbning i dag', '--yes']
    await hosted.ok('workspace', 'publish', 'Set up', ...why)
    expect((await folder('workspace', 'publish', 'Set up', ...why)).code).toBe(0)
    await alike([
      ['content', 'update', '/Home', '--set', 'title=x'],
      ['content', 'delete', '/Home'],
      ['content', 'unpublish', '/Home', '--workspace', 'Down'],
    ])
    expect(JSON.stringify(await hosted.audit())).toContain('Åbning i dag')
  })

  test('what is in the way of a scheduled workspace is held, then live with --accept scheduled', async () => {
    const { hosted, alike, folder } = await twice()
    await alike([
      page('/Home'),
      ['content', 'update', '/Home', '--set', 'title=Sale', '--workspace', 'Autumn'],
      ['dictionary', 'set', 'Hi', 'Hi', '--culture', 'en-US'],
    ])
    const at = ['workspace', 'publish', 'Autumn', '--at', '2098-01-04T09:00:00Z']
    await hosted.ok(...at)
    expect((await folder(...at)).code).toBe(0)
    await alike([
      ['content', 'delete', '/Home'],
      ['content', 'delete', '/Home', ...json],
      ['content', 'update', '/Home', '--set', 'title=Now', '--workspace', 'Autumn'],
      ['content', 'delete', '/Home', '--accept', 'scheduled'],
    ])
  })
})
