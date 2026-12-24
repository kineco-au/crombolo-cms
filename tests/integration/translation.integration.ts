/**
 * Story 585 end to end: a site running in a process of its own, and the real command line
 * beside it on the same folder. A page is sent for translation, its file translated by a
 * script, imported into a workspace and merged there; the running site answers in the new
 * language only after that merge and a publish.
 *
 * Named `*.integration.ts`, so `bun test` does not collect it: it spawns processes.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Job, JobDetail } from '../../packages/cli/src/support/translation.ts'
import { ROOT } from '../../scripts/packages.ts'
import { cli, type LocalSite, localSite } from '../support/local-site.ts'
import { writeFiles } from '../support/schema-files.ts'

const ENV = { CROMBOLO_WORKSPACES: 'true', CROMBOLO_CLI_ACCESS: 'open' }
const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const note = pageType({
  name: 'Note',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`
const TRANSLATOR = `const [file] = process.argv.slice(2)
const text = await Bun.file(file).text()
await Bun.write(file, text.replace(/<source[^>]*>([\\s\\S]*?)<\\/source>/g, '$&<target>FR $1</target>'))
`

let here: LocalSite
let served: ReturnType<typeof Bun.spawn> | undefined
let origin = ''

const run = (...args: string[]) => {
  let ran = cli(here, args, ENV)
  // The running site may still hold the database after a merge; the command says to try again.
  for (
    let tries = 0;
    ran.code !== 0 && tries < 3 && /Try again in a moment/.test(ran.out + ran.err);
    tries++
  ) {
    Bun.sleepSync(2_000)
    ran = cli(here, args, ENV)
  }
  expect(ran.code, `crombolo ${args.join(' ')}\n${ran.out}${ran.err}`).toBe(0)
  return ran.out
}

beforeAll(async () => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  here = localSite('translation-integration')
  writeFiles(here.dir, {
    'components/content-types/note.type.ts': TYPE,
    'components/content-types/note.tsx': 'export default () => <main />\n',
    'translate.ts': TRANSLATOR,
  })
  run('types', 'sync')
  run('languages', 'add', 'fr-FR')
  run('content', 'new', '/Plan', '--type', 'note', '--set', 'title=Harbour')
  run('content', 'publish', '/Plan')
  const proc = Bun.spawn(['bun', join(ROOT, 'packages/cli/bin/crombolo.ts'), 'start'], {
    cwd: here.dir,
    env: here.env({ ...ENV, PORT: '0', CROMBOLO_LOG_TO_CONSOLE: 'false' }),
    stdout: 'pipe',
    stderr: 'pipe',
  })
  served = proc
  const decoder = new TextDecoder()
  let banner = ''
  for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
    banner += decoder.decode(chunk)
    if (banner.includes('└─')) break
  }
  const url = /site\s+(http:\/\/\S+)/.exec(banner)?.[1]
  if (!url) throw new Error(`the site did not start:\n${banner}`)
  origin = new URL(url).origin
}, 180_000)
afterAll(async () => {
  served?.kill()
  await served?.exited
  rmSync(here.dir, { recursive: true, force: true })
})

/** The titles the running site serves in a language. */
async function titles(language: string): Promise<unknown[]> {
  const response = await fetch(`${origin}/umbraco/delivery/api/v2/content`, {
    headers: { 'accept-language': language },
  })
  expect(response.status).toBe(200)
  const { items } = (await response.json()) as {
    items: Array<{ properties: { title?: unknown } }>
  }
  return items.map((item) => item.properties.title)
}

test('a page goes out, comes back, is merged and then served in its new language', async () => {
  expect(await titles('en-US')).toEqual(['Harbour'])
  expect(await titles('fr-FR')).toEqual([])

  const sent = JSON.parse(run('translation', 'send', '/Plan', '--to', 'fr-FR', '-o', 'json')) as {
    jobs: Job[]
  }
  const id = sent.jobs[0]?.id as string
  const file = join(here.dir, 'plan.xlf')
  run('translation', 'export', id, '--out', file)
  const translated = Bun.spawnSync(['bun', join(here.dir, 'translate.ts'), file])
  expect(translated.exitCode).toBe(0)
  const { job } = JSON.parse(run('translation', 'import', id, file, '-o', 'json')) as {
    job: JobDetail
  }
  expect(await titles('fr-FR')).toEqual([])
  expect(run('translation', 'status', '/Plan')).toContain('not translated')

  run('workspace', 'publish', job.workspace?.key as string, '--yes')
  expect(run('translation', 'status', '/Plan')).toContain('up to date')
  expect(await titles('fr-FR')).toEqual([])
  run('content', 'publish', '/Plan', '--culture', 'fr-FR')
  const deadline = Date.now() + 30_000
  while ((await titles('fr-FR')).length === 0 && Date.now() < deadline) await Bun.sleep(500)
  expect(await titles('fr-FR')).toEqual(['FR Harbour'])
  expect(await titles('en-US')).toEqual(['Harbour'])
}, 180_000)
