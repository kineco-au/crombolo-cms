/**
 * Tries this commit's release beside an older one still running (story 601), on Postgres:
 * the database is upgraded under the older release's server and renderer, which must go on
 * publishing and serving. docs/packaging-and-upgrades.md, "Tried beside the release before".
 *
 *   bun run release:beside --against newest
 *   bun run release:beside --against previous-minor --check-notes
 *
 * `--version <older>` tries it beside a release named instead, whatever it declares. Needs
 * `CROMBOLO_POSTGRES_URL`, the generated types and the built back office.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { parseArgs } from 'node:util'
import { DEFAULT_BACKOFFICE_PATH, managementApiPath } from '@crombolo/core'
import { compareVersions } from '@crombolo/data'
import {
  BESIDE,
  type Beside,
  besideLine,
  besideVersions,
  notedBeside,
  publishedReleases,
  RELEASE_NOTES,
  SERVER_RESTARTS_SINCE,
  serverRestarts,
} from './beside-versions.ts'
import { freshDatabase, type Node, PASSWORD, Release, serves } from './installed-release.ts'
import { findsLeftInBin, leaveInBin } from './left-in-bin.ts'
import { administrator, answered, NPM, packAll, packedRegistry } from './packed-registry.ts'
import { declaredCompatibility, UMBRELLA_MANIFEST } from './release-compatibility.ts'

const API = managementApiPath(DEFAULT_BACKOFFICE_PATH)
const WORKSPACES = `${DEFAULT_BACKOFFICE_PATH}/crombolo/api/workspaces`

interface Page {
  values: Array<{ alias: string; culture: string | null; segment: string | null; value: unknown }>
  variants: Array<{ culture: string | null; segment: string | null; name: string }>
  template: { id: string } | null
  documentType: { id: string }
}

/**
 * An editor on one server: pages made, changed and published through its Management API, in a
 * workspace from 0.118.0 on, as Main takes them from nothing else.
 */
async function editor(node: Node, release: string) {
  const inMain = compareVersions(release, '0.118.0') < 0
  const signedIn = await administrator(node.url, PASSWORD)
  let workspace: string | undefined
  const call = (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (workspace) headers.set('crombolo-workspace', workspace)
    return signedIn(path, { ...init, headers })
  }
  const json = (method: string, body: unknown, headers: Record<string, string> = {}) => ({
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  const read = async (key: string) => {
    const response = await answered(await call(`${API}/document/${key}`), 200)
    return { etag: response.headers.get('etag'), page: (await response.json()) as Page }
  }
  const published = async (does: () => Promise<string>): Promise<void> => {
    if (inMain) {
      const key = await does()
      await answered(
        await call(
          `${API}/document/${key}/publish`,
          json('PUT', { publishSchedules: [{ culture: null }] }),
        ),
        200,
      )
      return
    }
    const opened = await call(WORKSPACES, json('POST', { name: `Beside ${Date.now()}` }))
    if (!opened.ok) await answered(opened, 201)
    const { key } = (await opened.json()) as { key: string }
    workspace = key
    await does()
    workspace = undefined
    await answered(await call(`${WORKSPACES}/${key}/publish`, json('POST', { accept: [] })), 200)
  }
  const titled = (page: Page, title: string) => [
    ...page.values
      .filter((v) => v.alias !== 'title')
      .map(({ alias, culture, segment, value }) => ({ alias, culture, segment, value })),
    { alias: 'title', culture: null, segment: null, value: title },
  ]
  return {
    async home(): Promise<string> {
      const response = await answered(await call(`${API}/tree/document/root?skip=0&take=10`), 200)
      const { items } = (await response.json()) as { items: Array<{ id: string }> }
      if (!items[0]) throw new Error(`The ${node.name} has no page.`)
      return items[0].id
    },
    /** A page under `parent`, of its type, published. */
    async add(parent: string, name: string, title: string): Promise<void> {
      const { page } = await read(parent)
      await published(async () => {
        const made = await answered(
          await call(
            `${API}/document`,
            json('POST', {
              documentType: { id: page.documentType.id },
              template: page.template,
              parent: { id: parent },
              values: titled({ ...page, values: [] }, title),
              variants: [{ culture: null, segment: null, name }],
            }),
          ),
          201,
        )
        return made.headers.get('umb-generated-resource') as string
      })
    },
    async change(key: string, title: string): Promise<void> {
      await published(async () => {
        const { etag, page } = await read(key)
        const body = {
          template: page.template,
          values: titled(page, title),
          variants: page.variants.map(({ culture, segment, name }) => ({ culture, segment, name })),
        }
        await answered(
          await call(`${API}/document/${key}`, json('PUT', body, etag ? { 'if-match': etag } : {})),
          200,
        )
        return key
      })
    },
  }
}

/** The servers `crombolo status` names as of an earlier release, each by its role and release. */
export const serversNamed = (json: string): string[] =>
  (
    JSON.parse(json) as { servers: Array<{ role: string; release: string; older: boolean }> }
  ).servers
    .map(({ role, release, older }) => `${role} ${release}${older ? '' : ', not as older'}`)
    .sort()

/** The whole trial. Each step is named, so a failure says which. */
async function tryBeside(candidate: string, older: string, server: string): Promise<void> {
  const work = mkdtempSync(join(tmpdir(), 'crombolo-beside-'))
  const nodes: Node[] = []
  const database = await freshDatabase(server)
  let packed: ReturnType<typeof packedRegistry> | undefined
  const step = async <T>(what: string, does: () => Promise<T>): Promise<T> => {
    const from = Date.now()
    try {
      const result = await does()
      console.log(`  ok  ${what} (${((Date.now() - from) / 1000).toFixed(1)}s)`)
      return result
    } catch (error) {
      // What a node prints of a failure comes just after its answer.
      await Bun.sleep(2_000)
      const tails = nodes.map(
        (node) => `\n── ${node.name} ──\n${node.output().split('\n').slice(-40).join('\n')}`,
      )
      throw new Error(
        `${candidate} failed beside ${older}, at: ${what}\n\n${(error as Error).message}\n${tails.join('\n')}`,
      )
    }
  }
  const started = async (starting: Promise<Node>) => {
    const node = await starting
    nodes.push(node)
    return node
  }
  const stopped = async (node: Node) => {
    nodes.splice(nodes.indexOf(node), 1)
    await node.stop()
  }
  try {
    const before = new Release(work, older, NPM, database.env)
    await step(`${older} is installed from npm, with a new site`, async () => {
      await before.installCli()
      await before.crombolo('init', '--name', 'Beside', '--template', 'basic')
      await before.installSite()
    })
    let [oldServer, oldRenderer] = await step(
      `${older} starts on a new database, a server and a renderer`,
      async () => {
        const api = await started(before.start('api', '--bundle', '.', '--publish'))
        return [api, await started(before.start('web'))] as [Node, Node]
      },
    )
    const old = await editor(oldServer, older)
    const home = await step(`${older} publishes a page and serves it`, async () => {
      const key = await old.home()
      await old.add(key, 'Before', 'Published before')
      await serves(oldRenderer, '/before', 'Published before')
      return key
    })

    const after = await step(`${candidate} is installed from its packed packages`, async () => {
      packAll()
      packed = packedRegistry()
      const release = new Release(work, candidate, packed.url, database.env)
      cpSync(before.site, release.site, {
        recursive: true,
        filter: (path) => !['node_modules', 'bun.lock'].includes(basename(path)),
      })
      await release.installCli()
      await release.installSite()
      return release
    })
    await step(`${candidate} upgrades the database under the running nodes`, () =>
      after.crombolo('upgrade'),
    )
    await step(`${candidate}'s copy of the site is brought up to it`, () =>
      after.crombolo('upgrade', 'check', '--fix'),
    )

    /** In production a command needs somebody signed in, and nobody is on this site. */
    const unguarded = (version: string, registry: string) =>
      new Release(work, version, registry, { ...database.env, CROMBOLO_CLI_ACCESS: 'open' })
    await step(
      `${candidate} names the two of ${older} as still running, and nothing else`,
      async () => {
        const asked = unguarded(candidate, (packed as { url: string }).url)
        // It exits with a problem where there is one, as these are.
        const { code, out, err } = await asked.tried('status', '-o', 'json')
        const said = `crombolo status exited with ${code}:\n${out}${err}`
        const named = out.startsWith('{') ? serversNamed(out) : []
        if (named.join() !== [`api ${older}`, `web ${older}`].join())
          throw new Error(`It names ${named.join(', ') || 'none'}. ${said}`)
      },
    )

    const published: Array<[string, string]> = [
      ['/before', 'Published before'],
      ['/after', 'Published after'],
      ['/', 'Changed after'],
    ]
    await step(`${older}, still running, publishes a new page and serves it`, async () => {
      await old.add(home, 'After', 'Published after')
      await serves(oldRenderer, '/after', 'Published after')
    })
    await step(`${older}, still running, changes an earlier page and serves it`, async () => {
      await old.change(home, 'Changed after')
      await serves(oldRenderer, '/', 'Changed after')
    })
    // From 0.118.0 on, nothing in the bin can be changed.
    if (compareVersions(older, '0.118.0') < 0)
      await step(
        `${candidate} lists, restores and deletes what ${older}, still running, left in the recycle bins`,
        async () => {
          const left = await leaveInBin(unguarded(older, NPM), oldServer)
          await findsLeftInBin(unguarded(candidate, (packed as { url: string }).url), left)
        },
      )
    await step(`${older} serves what ${candidate} publishes beside it`, async () => {
      const newServer = await started(after.start('api'))
      await (await editor(newServer, candidate)).add(home, 'Beside', 'Published beside')
      published.push(['/beside', 'Published beside'])
      await serves(oldRenderer, '/beside', 'Published beside')
    })
    await step(
      `${older}'s renderer restarts on the upgraded database and serves it all`,
      async () => {
        await stopped(oldRenderer)
        oldRenderer = await started(before.start('web'))
        for (const [path, words] of published) await serves(oldRenderer, path, words)
      },
    )
    if (!serverRestarts(older)) {
      console.log(
        `  --  ${older}'s server is not restarted: releases before ${SERVER_RESTARTS_SINCE} refuse a newer database`,
      )
      return
    }
    await step(`${older}'s server restarts on the upgraded database and publishes`, async () => {
      await stopped(oldServer)
      oldServer = await started(before.start('api'))
      await (await editor(oldServer, older)).add(home, 'Last', 'Published last')
      await serves(oldRenderer, '/last', 'Published last')
    })
  } finally {
    for (const node of nodes) await node.stop()
    packed?.stop()
    await database.drop()
    rmSync(work, { recursive: true, force: true })
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      against: { type: 'string', default: 'newest' },
      version: { type: 'string' },
      'check-notes': { type: 'boolean', default: false },
    },
  })
  const which = values.against as Beside
  if (!BESIDE.includes(which)) throw new Error(`--against is ${BESIDE.join(' or ')}.`)
  const server = Bun.env.CROMBOLO_POSTGRES_URL
  if (!server) throw new Error('CROMBOLO_POSTGRES_URL names the Postgres server to try it on.')

  const manifest = JSON.parse(readFileSync(UMBRELLA_MANIFEST, 'utf8')) as { version: string }
  const candidate = manifest.version
  const pairs = besideVersions(
    candidate,
    declaredCompatibility(manifest),
    await publishedReleases(),
  )
  const line = besideLine(pairs)
  if (values['check-notes']) {
    const noted = notedBeside(readFileSync(RELEASE_NOTES, 'utf8'), candidate)
    if (noted !== line)
      throw new Error(
        `docs/release-notes.md says ${noted ? `"${noted}"` : 'nothing'} for v${candidate}, not "${line}": run bun run release:version ${candidate} again.`,
      )
  }

  const pair = values.version ? { version: values.version } : pairs[which]
  const reason = pair
    ? (pair.skipped ?? null)
    : which === 'newest'
      ? 'there is no earlier release'
      : 'the newest release is the same one'
  console.log(
    reason
      ? `${candidate} is not tried${pair ? ` beside ${pair.version}` : ''}: ${reason}.`
      : `${candidate} beside ${pair?.version}`,
  )
  if (pair && !reason) await tryBeside(candidate, pair.version, server)
}

if (import.meta.main)
  try {
    await main()
  } catch (error) {
    console.error((error as Error).message)
    process.exit(1)
  }
