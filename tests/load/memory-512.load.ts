/**
 * Story 698: a site on the smallest instance it must run in. The site is the large-site
 * benchmark's Small with the demo's components and an extension, on the image a release
 * publishes, in a container with 512 MB and no swap; each step is measured and held to a
 * budget. docs/testing.md, "A site within 512 MB".
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_BACKOFFICE_PATH } from '@crombolo/core'
import { REMOTE_API_PATH } from '@crombolo/server'
import { API, WORKSPACES } from '../integration/support/back-office.ts'
import { CappedSite, dockerAnswers, type StepMemory } from './support/capped-site.ts'
import { buildMemorySite, IMAGE, REVISED, removeMemorySite } from './support/memory-site.ts'

const MEMORY_MB = 512
const REMOTE = `${REMOTE_API_PATH}/environments/production`

const why =
  Bun.env.CROMBOLO_DB === 'postgres'
    ? 'SQLite is the case held: with Postgres the database is outside the limit'
    : !dockerAnswers() && !Bun.env.CI
      ? 'it starts a container of its own, so it runs where docker does: `bun run docker:test:load:memory`'
      : undefined
if (why) console.log(`  memory-512 skipped: ${why}`)

let site: CappedSite
let pages: string[] = []

const ok = async (response: Response, what = '') => {
  if (response.status >= 300)
    throw new Error(`${what || response.url} answered ${response.status}: ${await response.text()}`)
  return response
}
const json = async <T>(method: string, path: string, body?: unknown, workspace?: string) => {
  const response = await ok(await site.admin.call(method, path, body, workspace), path)
  const text = await response.text()
  return (text ? JSON.parse(text) : undefined) as T
}
type Items = { total: number; items: Array<{ id: string; hasChildren?: boolean }> }
const children = (kind: string, parent: string, take = 100) =>
  json<Items>('GET', `${API}/tree/${kind}/children?parentId=${parent}&skip=0&take=${take}`)
const roots = (kind: string) => json<Items>('GET', `${API}/tree/${kind}/root?skip=0&take=100`)

/** Every generated page below the journal, by key. */
async function entries(count: number): Promise<string[]> {
  const home = (await roots('document')).items[0]?.id as string
  const under = await children('document', home)
  const found: string[] = []
  for (const top of under.items.filter((item) => item.hasChildren))
    for (const section of (await children('document', top.id)).items.filter((i) => i.hasChildren)) {
      found.push(...(await children('document', section.id)).items.map((i) => i.id))
      if (found.length >= count) return found.slice(0, count)
    }
  return found
}

/** Sends a workspace for approval, and approves it: the last approval merges it. */
async function approve(workspace: string, send: boolean) {
  if (send) {
    const plan = await json<{ findings: Array<{ id: string }> }>(
      'GET',
      `${WORKSPACES}/${workspace}/publish`,
    )
    await json('POST', `${WORKSPACES}/${workspace}/send`, {
      accept: plan.findings.map((f) => f.id),
    })
  }
  const decided = await json<{ state: string; changeKey: string | null }>(
    'POST',
    `${REMOTE}/approvals/workspaces/${workspace}/approve`,
    {},
  )
  if (!decided.changeKey) throw new Error(`It was not merged: ${JSON.stringify(decided)}`)
}

/** The media library's grid, its pictures asked for six at a time as a browser does. */
async function thumbnails(items: string[]) {
  const query = items.map((id) => `id=${id}`).join('&')
  const sized = await json<Array<{ urlInfos: Array<{ url: string }> }>>(
    'GET',
    `${API}/imaging/resize/urls?${query}&width=300&height=300&mode=Crop`,
  )
  const urls = sized.flatMap((item) => item.urlInfos.map((info) => info.url))
  expect(urls).toHaveLength(items.length)
  const fetching = async () => {
    for (let url = urls.pop(); url; url = urls.pop())
      await (await ok(await site.admin.send(url), url)).arrayBuffer()
  }
  await Promise.all(Array.from({ length: 6 }, fetching))
}

const live = async (path: string) =>
  (await ok(await fetch(`${site.admin.origin}${path}`), path)).text()

/**
 * What each step is held to, in MB: the most measured with 15% over for what the container
 * held, 25% over for the server's own figures, sampled once a second. docs/testing.md.
 */
const BUDGETS = {
  'first start': { held: 355, resident: 365, heap: 140 },
  restart: { held: 275, resident: 405, heap: 220 },
  '2,000 page requests': { held: 275, resident: 300, heap: 115 },
  'back office': { held: 430, resident: 445, heap: 240 },
  'workspace of ten pages': { held: 290, resident: 330, heap: 135 },
  'site import': { held: 425, resident: 455, heap: 180 },
  'published cache rebuild': { held: 315, resident: 360, heap: 145 },
  "an extension's screen and a workspace's page": { held: 390, resident: 340, heap: 135 },
  'crombolo restart, once used': { held: 435, resident: 400, heap: 175 },
}
type Step = keyof typeof BUDGETS

const steps: Record<Step, () => Promise<unknown>> = {
  'first start': async () => {
    await site.start()
    expect(await live(pages.at(-1) as string)).toContain('Entry')
  },
  restart: async () => {
    await site.stop()
    await site.start()
    await live('/')
  },
  '2,000 page requests': async () => {
    let next = 0
    const visitor = async () => {
      while (next < 2_000) await live(pages[next++ % pages.length] as string)
    }
    await Promise.all(Array.from({ length: 10 }, visitor))
  },
  'back office': async () => {
    await site.signIn()
    await ok(await site.admin.send(`${DEFAULT_BACKOFFICE_PATH}/`), 'the back office')
    const [page] = await entries(1)
    await json('GET', `${API}/document/${page}`)
    const folder = (await roots('media')).items.find((item) => item.hasChildren)?.id as string
    const library = await json<Items>('GET', `${API}/collection/media?id=${folder}&skip=0&take=100`)
    expect(library.items).toHaveLength(100)
    await thumbnails(library.items.map((item) => item.id))
    await json('GET', `${DEFAULT_BACKOFFICE_PATH}/crombolo/api/inbox`)
  },
  'workspace of ten pages': async () => {
    const { key } = await json<{ key: string }>('POST', WORKSPACES, { name: 'Ten pages' })
    for (const page of await entries(10)) {
      const document = await json<{ values: Array<{ alias: string; value: unknown }> }>(
        'GET',
        `${API}/document/${page}`,
        undefined,
        key,
      )
      await json(
        'PUT',
        `${API}/document/${page}`,
        {
          ...document,
          values: document.values.map((v) =>
            v.alias === 'standfirst' ? { ...v, value: 'Changed in a workspace' } : v,
          ),
        },
        key,
      )
    }
    await approve(key, true)
  },
  'site import': async () => {
    const file = join(process.cwd(), 'output', 'memory-site', 'revised.tgz')
    mkdirSync(join(file, '..'), { recursive: true })
    site.copyOut(REVISED, file)
    const bytes = readFileSync(file)
    const signed = JSON.parse(
      Bun.spawnSync(['tar', '-xzOf', file, 'package/provenance.json']).stdout.toString(),
    ) as { key: { publicKey: string } }
    await json('POST', `${DEFAULT_BACKOFFICE_PATH}/crombolo/api/extensions/signers`, {
      name: 'The revised site',
      kind: 'site',
      publicKey: signed.key.publicKey,
    })
    const response = await ok(
      await site.admin.send(`${REMOTE}/bundles`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/gzip',
          'crombolo-sha256': createHash('sha256').update(bytes).digest('hex'),
          'crombolo-options': JSON.stringify({
            publish: true,
            resolveAll: 'take-bundle',
            workspace: 'Revised',
            new: true,
          }),
        },
        body: new Blob([bytes]),
      }),
      'the import',
    )
    const answer = (await response.json()) as { workspace: { key: string } | null }
    if (!answer.workspace) throw new Error(`It was not staged: ${JSON.stringify(answer)}`)
    await approve(answer.workspace.key, false)
    expect(await live(pages.at(-1) as string)).toContain('revised')
  },
  'published cache rebuild': async () => {
    const home = (await roots('document')).items[0]?.id as string
    for (let n = 0; n < 10; n++) {
      const { key } = await json<{ key: string }>('POST', WORKSPACES, { name: `Home ${n}` })
      const document = await json<{ values: Array<{ alias: string; value: unknown }> }>(
        'GET',
        `${API}/document/${home}`,
        undefined,
        key,
      )
      const values = document.values.map((v) =>
        v.alias === 'title' ? { ...v, value: `Home, edit ${n}` } : v,
      )
      await json('PUT', `${API}/document/${home}`, { ...document, values }, key)
      await json('POST', `${WORKSPACES}/${key}/publish`, { accept: [] })
      expect(await live('/')).toContain(`Home, edit ${n}`)
    }
  },
  "an extension's screen and a workspace's page": async () => {
    await json('POST', `${DEFAULT_BACKOFFICE_PATH}/crombolo/api/bundle/redirects/_screen/rules`, {})
    const { key } = await json<{ key: string }>('POST', WORKSPACES, { name: 'New footer' })
    const footer = readFileSync(
      join(import.meta.dir, '../../sites/harbourstone/components/shared/site-footer.tsx'),
      'utf8',
    )
    await json(
      'PUT',
      `${API}/partial-view/${encodeURIComponent('/shared/site-footer.tsx')}`,
      { content: footer.replace('<footer ', '<footer data-new ') },
      key,
    )
    const path = encodeURIComponent(pages.at(-1) as string)
    const rendered = await json<{ status: string; views: string; html: string }>(
      'GET',
      `${WORKSPACES}/${key}/render?path=${path}`,
    )
    expect(rendered).toMatchObject({ status: 'ok', views: 'workspace' })
    expect(rendered.html).toContain('<footer data-new')
  },
  // Story 718: with room for one server, not two.
  'crombolo restart, once used': async () => {
    expect(site.exec('crombolo', 'restart')).toContain('restarted')
    await live('/')
  },
}

/** Each figure of a step past its budget, in words. */
const overBudget = (m: StepMemory, budget: (typeof BUDGETS)[Step]) =>
  (['held', 'resident', 'heap'] as const)
    .filter((figure) => m[figure] > budget[figure])
    .map((figure) => `${m.step}: ${figure} ${m[figure].toFixed(0)} MB, over ${budget[figure]} MB`)

const printed = (m: StepMemory, budget: (typeof BUDGETS)[Step]) =>
  [
    `  ${m.step.padEnd(46)} peak ${m.peak.toFixed(0)}`,
    ...(['held', 'resident', 'heap'] as const).map(
      (figure) => `${figure} ${m[figure].toFixed(0)} of ${budget[figure]}`,
    ),
    `${m.seconds.toFixed(0)} s`,
    `(${m.processes.map((p) => `${p.name} ${p.mb.toFixed(0)}`).join(', ')})`,
  ].join('  ')

describe.skipIf(why !== undefined)(`a site within ${MEMORY_MB} MB`, () => {
  beforeAll(async () => {
    pages = await buildMemorySite()
    site = CappedSite.create({
      image: IMAGE,
      memoryMb: MEMORY_MB,
      env: {
        CROMBOLO_SCHEMA_WRITABLE: 'true',
        CROMBOLO_REMOTE_ACCESS: 'all',
        CROMBOLO_REMOTE_ENVIRONMENT: 'production',
        CROMBOLO_REMOTE_PROTECTED: 'false',
      },
    })
  })
  afterAll(() => {
    site?.remove()
    removeMemorySite()
  })

  // One test: a site the limit has killed has no later steps to measure.
  test('starts and runs every step, each within its budget', async () => {
    const over: string[] = []
    for (const [name, work] of Object.entries(steps) as Array<[Step, () => Promise<unknown>]>) {
      const measured = await site.step(name, work)
      console.log(printed(measured, BUDGETS[name]))
      over.push(...overBudget(measured, BUDGETS[name]))
    }
    // Story 755: the workspace's islands were built in that memory too; looked for once all is measured.
    const kept = site.exec('sh', '-c', 'find /site/.crombolo/components-workspaces 2>&1; true')
    const built = kept.split('\n').filter((path) => path.endsWith('/.islands/out/manifest.json'))
    if (built.length !== 1)
      console.log(kept, site.log.filter((line) => /island|workspace/i.test(line)).join('\n'))
    expect(built).toHaveLength(1)
    // Story 699: how often a healthy site nears its limit, and that it never sheds.
    const said = (words: string) => site.log.filter((line) => line.includes(words)).length
    console.log(`  close to the limit ${said('Close to the memory limit')} times`)
    expect(said('Short of memory')).toBe(0)
    expect(over).toEqual([])
  })
})
