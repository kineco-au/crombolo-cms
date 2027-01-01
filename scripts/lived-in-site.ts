/**
 * A site somebody has worked in for a while, made with an earlier release's own command line
 * (story 954): work open, waiting, approved and scheduled, changes that can be undone, things in
 * each recycle bin, types changed since their pages were written, and people with limits.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DEFAULT_BACKOFFICE_PATH, managementApiPath } from '@crombolo/core'
import { type Node, PASSWORD, type Ran, type Release } from './installed-release.ts'
import { isLeftInBin } from './left-in-bin.ts'
import { administrator, answered } from './packed-registry.ts'

/** What Main holds: enough to tell whether an undo put it back. */
export interface Held {
  pages: string[]
  media: string[]
  library: string[]
  bin: string[]
  words: string[]
  texts: string[]
}

/** A change made in Main, and what Main held just before it. */
export interface Made {
  what: string
  id: string
  /** What the site held before it; undefined where it is one of several made together, and not the first. */
  before: Held | undefined
  /** An import is undone by a command of its own. */
  imported: boolean
  /** What its undo leaves otherwise, beside the change: what it made goes to the bin. */
  leaves?: RegExp
}

export interface Lived {
  changes: Made[]
  /** Open workspaces by name, with a text the site must show once each is published, and where. */
  open: Array<{ name: string; types?: boolean; shows?: [path: string, words: string] }>
  scheduled: { workspace: string }
  waiting: string
  approved: string
  /** Its time passes during the upgrade. */
  due: { name: string; at: number; shows: [path: string, words: string] }
  held: Held
  group: string
}

const FACTS = `import { dataType } from '@crombolo/crombolo/schema'
import { fact } from '../content-types/fact.type.ts'

export const facts = dataType({
  name: 'Facts',
  editor: 'Umbraco.BlockList',
  blocks: [{ element: fact }],
})
`
const ARTICLE = `import { pageType, textarea, textstring } from '@crombolo/crombolo/schema'
import { facts } from '../data-types/facts.type.ts'

export const article = pageType({
  name: 'Article',
  allowAtRoot: true,
  variesByCulture: true,
  get allowChildren() {
    return [article]
  },
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
    summary: { type: textarea, name: 'Summary', variesByCulture: true },
    byline: { type: textstring, name: 'Byline' },
    facts: { type: facts, name: 'Facts' },
  },
})
`
const FACT = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const fact = blockType({
  name: 'Fact',
  allowInLibrary: true,
  properties: { words: { type: textstring, name: 'Words' }, source: { type: textstring, name: 'Source' } },
})
`
const NOTICE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const notice = pageType({
  name: 'Notice',
  allowAtRoot: true,
  get allowChildren() {
    return [notice]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`
const view = (type: string) => `import type { PageProps } from '@crombolo/crombolo'
import type { ${type} } from './${type}.type.ts'

export default function View({ model, culture }: PageProps<typeof ${type}>) {
  return (
    <html lang={culture ?? 'en'}>
      <body>
        <h1>{model.text('title') || model.name}</h1>
      </body>
    </html>
  )
}
`

/** The site's own files: its developer's work, before anybody writes in it. */
export function siteFiles(site: string): void {
  const files: Record<string, string> = {
    'content-types/article.type.ts': ARTICLE,
    'data-types/facts.type.ts': FACTS,
    'content-types/article.tsx': view('article'),
    'content-types/fact.type.ts': FACT,
    'content-types/notice.type.ts': NOTICE,
    'content-types/notice.tsx': view('notice'),
  }
  for (const [name, text] of Object.entries(files)) {
    const file = join(site, 'components', name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
}

/** Runs a command, and again accepting what it names to be accepted, as a person who has read it would. */
export async function accepting(release: Release, ...args: string[]): Promise<Ran> {
  const accepted: string[] = []
  for (let tries = 0; ; tries++) {
    const ran = await release.tried(...args, ...accepted)
    const said = `${ran.out}${ran.err}`
    const asked = [...said.matchAll(/(--accept(?:-lossy)?)[ =]([^\s"',)]+)/g)].flatMap(
      ([, flag, id]) =>
        id?.startsWith('<') ? [] : [[flag as string, (id as string).replace(/\.$/, '')]],
    )
    // A publish names what it loses, and not the flag that accepts it.
    for (const [, id] of said.matchAll(/ Accept "([^"]+)"[^\n]* to go ahead/g))
      asked.push(['--accept-lossy', id as string])
    const more = asked.filter(([, id]) => !accepted.includes(id as string))
    if (ran.code === 0 || more.length === 0 || tries === 5) return ran
    accepted.push(
      ...new Set(more.map((pair) => JSON.stringify(pair)))
        .values()
        .toArray()
        .flatMap((pair) => JSON.parse(pair) as string[]),
    )
  }
}

/** The kinds and ids a dry run of a publish says have to be accepted, as flags. */
export async function lossOf(release: Release, name: string): Promise<string[]> {
  const { out } = await release.tried('workspace', 'publish', name, '--dry-run', '-o', 'json')
  const { toAccept = [] } = JSON.parse(out || '{}') as { toAccept?: Array<{ id: string }> }
  return toAccept.flatMap(({ id }) => ['--accept-lossy', id])
}

const rows = (json: string): Array<Record<string, unknown>> =>
  (JSON.parse(json) as { items: Array<Record<string, unknown>> }).items

/** Each text field's words and nothing else of what `content show` says. */
export async function held(release: Release): Promise<Held> {
  const read = async (...args: string[]) => {
    let { code, out, err } = await release.tried(...args, '-o', 'json')
    // Commands beside each other on SQLite may find the file locked, and say to try again.
    for (let tries = 0; code !== 0 && err.includes('"retryable":true') && tries < 5; tries++)
      ({ code, out, err } = await release.tried(...args, '-o', 'json'))
    if (code !== 0) throw new Error(`${args.join(' ')} exited with ${code}:\n${out}${err}`)
    return out
  }
  const places = (found: Array<Record<string, unknown>>) =>
    found.map((one) => `${JSON.stringify(one.path)} ${one.state ?? ''} ${one.id ?? one.key}`).sort()
  const pages = rows(await read('content', 'find', '--take', '100'))
  const texts: string[] = []
  const left = pages.map(({ id }) => String(id))
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let id = left.pop(); id; id = left.pop()) {
        texts.push(`${id} ${shownValues(JSON.parse(await read('content', 'show', id)))}`)
      }
    }),
  )
  const media = async (under?: string): Promise<Array<Record<string, unknown>>> => {
    const here = rows(
      await read('media', 'list', '--take', '100', ...(under ? ['--under', under] : [])),
    )
    const below = here.filter(({ folder }) => folder).map(({ key }) => media(String(key)))
    return [...here, ...(await Promise.all(below)).flat()]
  }
  return {
    pages: places(pages),
    media: places(await media()),
    library: places(rows(await read('content', 'find', '--under', 'library:/', '--take', '100'))),
    bin: rows(await read('recycle-bin', 'list'))
      // Releases before 0.116.0 don't list the Library's.
      .filter(({ kind, name }) => kind !== 'library' && !isLeftInBin(name))
      .map(
        ({ key, name, from }) =>
          `${name} from ${(from as { path?: string } | null)?.path ?? ''} ${key}`,
      )
      .sort(),
    words: rows(await read('dictionary', 'list'))
      .map((one) => JSON.stringify(one))
      .sort(),
    texts: texts.sort(),
  }
}

/** Each field's text under the name it has at the end, in one order. */
const shownValues = (shown: { values?: Array<Record<string, unknown>> }): string =>
  (shown.values ?? [])
    .filter(({ property }) => property !== 'byline')
    .map((one) =>
      JSON.stringify(one.property === 'summary' ? { ...one, property: 'standfirst' } : one),
    )
    .sort()
    .join()

/** A command line as it is typed, with quotes around what has spaces. */
export const words = (line: string): string[] =>
  [...line.matchAll(/(?:[^\s"]|"[^"]*")+/g)].map(([word]) => word.replaceAll('"', ''))

type Call = Awaited<ReturnType<typeof administrator>>

const requests = `${DEFAULT_BACKOFFICE_PATH}/crombolo/api`

/** A workspace's request for approval, as its approvers see it. */
export async function requestOf(server: Node, name: string) {
  const call = await administrator(server.url, PASSWORD)
  const listed = await answered(await call(`${requests}/workspaces`), 200)
  const { items } = (await listed.json()) as { items: Array<{ key: string; name: string }> }
  const workspace = items.find((one) => one.name === name)?.key
  if (!workspace) throw new Error(`There is no workspace ${name}.`)
  const sent = await answered(await call(`${requests}/workspaces/${workspace}/request`), 200)
  const key = ((await sent.json()) as { request: { key: string } | null }).request?.key
  if (!key) throw new Error(`${name} waits for nobody.`)
  const shown = await answered(await call(`${requests}/approvals/workspace/${key}`), 200)
  return { call, key, says: await shown.text() }
}

/** An approver approves it whole; `hold` leaves it to be published. */
export async function approve(server: Node, name: string, hold = false): Promise<string> {
  const { call, key } = await requestOf(server, name)
  const done = await call(`${requests}/approvals/workspace/${key}/approve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ hold }),
  })
  return (await answered(done, 200)).text()
}

/** Pages live with a draft over each: two people's, and one's who then leaves (story 1121). */
export const UNFINISHED = [
  { page: '/Unfinished/First', who: 'Priya', leaves: false },
  { page: '/Unfinished/Second', who: 'Sam', leaves: false },
  { page: '/Unfinished/Third', who: 'Lee', leaves: true },
] as const

export const draftOf = (who: string) => `${who} goes on`

/** Each saves theirs in Main and publishes nothing. `server` runs no jobs, so nothing due goes live. */
export async function leaveDrafts(release: Release, server: Node): Promise<void> {
  const api = managementApiPath(DEFAULT_BACKOFFICE_PATH)
  for (const { page, who, leaves } of UNFINISHED) {
    const email = `${who.toLowerCase()}@example.com`
    await release.told(PASSWORD, ...words(`users new ${email} --name ${who} --group admin --stdin`))
    const { out } = await release.tried('content', 'show', page, '-o', 'json')
    const { key } = JSON.parse(out) as { key: string }
    const call = await administrator(server.url, PASSWORD, email)
    const read = await answered(await call(`${api}/document/${key}`), 200)
    const { values, variants, template } = (await read.json()) as {
      values: Array<{ alias: string }>
      variants: Array<{ culture: string | null; segment: string | null; name: string }>
      template: unknown
    }
    const saved = await call(`${api}/document/${key}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'if-match': read.headers.get('etag') ?? '' },
      body: JSON.stringify({
        template,
        values: values.map((one) =>
          one.alias === 'title' ? { ...one, value: draftOf(who) } : one,
        ),
        variants: variants.map(({ culture, segment, name }) => ({ culture, segment, name })),
      }),
    })
    await answered(saved, 200)
    if (leaves) await release.crombolo('users', 'disable', email)
  }
}

const [OPENS, CLOSES] = ['2099-03-01T09:00:00Z', '2099-04-01T09:00:00Z']

/** Pages with times of their own: to publish, to unpublish, and both (story 1122). */
export const TIMED: ReadonlyArray<{ page: string; live: boolean; at?: string; until?: string }> = [
  { page: '/Unfinished/Opens', live: false, at: OPENS },
  { page: '/Unfinished/Closes', live: true, until: CLOSES },
  { page: '/Unfinished/Both', live: false, at: OPENS, until: CLOSES },
]

/** Each page is given its times. */
export async function leaveTimes(release: Release): Promise<void> {
  for (const { page, at, until } of TIMED)
    await release.crombolo(
      ...(at
        ? ['content', 'publish', page, '--at', at, ...(until ? ['--until', until] : [])]
        : ['content', 'unpublish', page, '--at', until as string]),
    )
}

/** Lives in it. `log` is told each thing done. */
export async function liveIn(
  release: Release,
  server: Node,
  log: (what: string) => void,
): Promise<Lived> {
  const changes: Made[] = []
  const typed = async (args: string[]) => {
    const ran = await accepting(release, ...args)
    if (ran.code !== 0)
      throw new Error(`crombolo ${args.join(' ')} exited with ${ran.code}:\n${ran.out}${ran.err}`)
    return ran.out
  }
  const run = async (...lines: string[]) => {
    for (const line of lines) await typed(words(line))
  }
  const read = async <T>(line: string) =>
    JSON.parse(await typed([...words(line), '-o', 'json'])) as T
  const latest = async () =>
    (
      await read<{ items: Array<{ id: string; kind: string; name: string | null }> }>(
        'changes --take 10',
      )
    ).items

  let now: Held
  const change = async (what: string, does: () => Promise<unknown>, leaves?: RegExp) => {
    const were = new Set((await latest()).map(({ id }) => id))
    await does()
    const made = (await latest()).filter(({ id }) => !were.has(id))
    log(
      `${what}: ${made.map(({ kind, name }) => `${kind} ${name ?? ''}`.trim()).join(', ') || 'not in the history'}`,
    )
    for (const [nth, { id, kind }] of made.reverse().entries())
      changes.push({
        what,
        id,
        before: nth === 0 ? now : undefined,
        imported: kind === 'bundle',
        ...(leaves ? { leaves } : {}),
      })
    now = await held(release)
  }
  const keyOf = async (path: string) =>
    (
      await read<{ key: string }>(
        `${path.startsWith('/Photos') ? 'media' : 'content'} show "${path}"`,
      )
    ).key
  let people = 0
  /** Work in the back office, each by somebody else: one person's edits of ten minutes are one change. */
  const byHand = (
    what: string,
    does: (
      send: (method: string, path: string, body?: unknown) => Promise<Response>,
    ) => Promise<unknown>,
  ) =>
    change(what, async () => {
      people += 1
      const email = `editor${people}@example.com`
      await release.told(
        PASSWORD,
        ...words(`users new ${email} --name "Editor ${people}" --group admin --stdin`),
      )
      const call: Call = await administrator(server.url, PASSWORD, email)
      await does((method, path, body) =>
        call(`${managementApiPath(DEFAULT_BACKOFFICE_PATH)}${path}`, {
          method,
          headers: { 'content-type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }).then((response) => {
          if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}`)
          return response
        }),
      )
    })
  const work = async (name: string, ...lines: string[]) => {
    await run(`workspace open ${name}`)
    await run(...lines.map((line) => `${line} --workspace ${name}`))
    log(`the workspace ${name}`)
  }
  /** The site's types are changed as a developer does: in the files, with a version of their own. */
  let version = 1
  const raise = () => {
    version += 1
    const file = join(release.site, 'schema/schema.ts')
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(/version: '[^']*'/, `version: '${version}.0.0'`),
    )
  }
  const types = async (line: string) => {
    raise()
    await run(line)
  }

  // What stands before anybody changes it.
  await run('content new /News --type article --set title=News --publish')
  for (const name of ['One', 'Two', 'Three', 'Four', 'Five', 'Old', 'Older'])
    await run(
      `content new /News/${name} --type article --set "title=Story ${name}" --set "summary=As it was" --set byline=Ada --publish`,
    )
  for (const name of ['One', 'Two'])
    await run(
      `content update /News/${name} --culture da-DK --name "${name} paa dansk" --set "title=Historie ${name}" --publish`,
    )
  await run(
    'content new /News/Three/Below --type article --set "title=Below three" --publish',
    'content new /News/Older/Below --type article --set "title=Below older" --publish',
    'content new /Events --type article --set title=Events --publish',
    'content new /Archive --type article --set title=Archive --publish',
    'content new /Notices --type notice --set title=Notices --publish',
    'content new /Notices/Waits --type notice --set title=Waits --publish',
    'content new /Unfinished --type article --set title=Unfinished --publish',
    ...UNFINISHED.map(
      ({ page }) => `content new ${page} --type article --set "title=As it was" --publish`,
    ),
    ...TIMED.map(
      ({ page, live }) =>
        `content new ${page} --type article --set title=Timed${live ? ' --publish' : ''}`,
    ),
    'content new /Notices/Agreed --type notice --set title=Agreed --publish',
    'content new library:/Hours --type fact --set words=Hours --publish',
    'content new library:/Prices --type fact --set words=Prices --publish',
    'content new library:/Costs --type fact --set words=Costs --publish',
    'content new library:/Spare --type fact --set words=Spare --publish',
    'content block add /News/One facts --type fact --alias first --set "words=A fact" --set "source=A book" --publish',
    'media folder new /Photos',
    'media folder new /Later',
  )
  const photos = join(release.site, '..', 'photos')
  mkdirSync(photos, { recursive: true })
  const logo = readFileSync(join(release.site, 'content/media/crombolo-logo.png'))
  for (const name of ['harbour', 'bridge', 'pier', 'spare', 'late'])
    writeFileSync(join(photos, `${name}.png`), logo)
  now = await held(release)
  log('a site with pages, Library items and languages')

  await change('photos imported', () => run(`media import ${photos} --under /Photos`))
  await byHand('a photo deleted by hand', async (send) =>
    send('PUT', `/media/${await keyOf('/Photos/spare.png')}/move-to-recycle-bin`),
  )
  // Neither is in the history of 0.115.0, so they come before what is undone.
  await byHand('a Library item deleted by hand', async (send) =>
    send('PUT', `/element/${await keyOf('library:/Spare')}/move-to-recycle-bin`),
  )
  await byHand('a page moved by hand', async (send) =>
    send('PUT', `/document/${await keyOf('/News/Five')}/move`, {
      target: { id: await keyOf('/Archive') },
    }),
  )
  await byHand('pages sorted by hand', async (send) =>
    send('PUT', '/document/sort', {
      parent: { id: await keyOf('/News') },
      sorting: [
        { id: await keyOf('/News/Two'), sortOrder: 0 },
        { id: await keyOf('/News/One'), sortOrder: 1 },
      ],
    }),
  )
  await byHand('a page and what is below it deleted by hand', async (send) =>
    send('PUT', `/document/${await keyOf('/News/Older')}/move-to-recycle-bin`),
  )
  await byHand('a page deleted by hand', async (send) =>
    send('PUT', `/document/${await keyOf('/News/Old')}/move-to-recycle-bin`),
  )
  await byHand('a page taken down by hand', async (send) =>
    send('PUT', `/document/${await keyOf('/Archive/Five')}/unpublish`, { cultures: null }),
  )
  await byHand('several things by one person', async (send) => {
    await send('PUT', `/document/${await keyOf('/News/Four')}/move`, {
      target: { id: await keyOf('/Events') },
    })
    await send('PUT', `/document/${await keyOf('/Events/Four')}/move`, {
      target: { id: await keyOf('/News') },
    })
  })
  await change('a word of the dictionary', () =>
    run('dictionary set greeting Hello --culture en-US'),
  )
  writeFileSync(
    join(release.site, 'content/pages/leaflet.ts'),
    `import { page } from '@crombolo/crombolo/content'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, {
  key: '0b0f6f3a-27a5-4c63-9be1-6f6a45a1e001',
  name: 'Leaflet',
  order: 1,
  values: { title: 'From a file' },
})
`,
  )
  await change(
    'the site’s files imported',
    () => run('site apply --publish --resolve-all keep-local'),
    /^bin: new {2}Leaflet/,
  )

  await work(
    'Spring',
    'content update /News/Two --set "title=Story Two, in spring"',
    'content new "/Events/Spring fair" --type article --set "title=Spring fair"',
    'content move /News/Four --to /Archive',
    'content delete /News/Three',
    'media delete /Photos/late.png',
    'content update library:/Hours --set "words=Ten to four"',
  )
  await change(
    'the workspace Spring published',
    async () =>
      typed(['workspace', 'publish', 'Spring', '--yes', ...(await lossOf(release, 'Spring'))]),
    /^bin: new {2}Spring fair/,
  )

  await types('types property rename article summary standfirst')
  await types('types property remove article byline')
  await types('types property add fact checked --type textstring --name Checked')
  log('types changed since their pages were written')

  await types(
    'users groups new danish --name Danish --section site --permission pages:read --permission pages:update --permission pages:publish --language da-DK --start-at /News',
  )
  await release.told(
    PASSWORD,
    ...words('users new dagny@example.com --name Dagny --group danish --stdin'),
  )
  await run('users groups access set danish /News/Two --permission pages:read')
  log('people limited to a branch and a language')

  await work(
    'Edits',
    'content update /News/One --set "title=Story One, in the workspace"',
    'content update /News/One --culture da-DK --set "title=Historie Et"',
    'content new /News/Fresh --type article --set title=Fresh',
    'content new /News/Fresh/Under --type article --set "title=Under fresh"',
    'content new library:/Fresh --type fact --set words=New',
    'content update library:/Prices --set words=Lower',
    'media update /Photos/bridge.png --name "Bridge at dusk.png"',
  )
  await work(
    'Moves',
    'content move /Archive/Four --to /Events',
    'content sort /News /News/One /News/Two',
    'media move /Photos/harbour.png --to /Later',
  )
  await work(
    'Deletions',
    'content delete /Archive/Five',
    'content delete "/Events/Spring fair"',
    'media delete /Photos/pier.png',
    'content delete library:/Costs',
  )
  // An earlier release asks for a new version of Main's types here too.
  raise()
  await work(
    'Types',
    'types property add article place --type textstring --name Place',
    'content update /Events --set "title=Events and places"',
  )
  await work('Later', 'content update /Archive --set "title=Archive, later"')
  await run('workspace publish Later --at 2099-01-01T09:00:00Z --yes')
  await types('workflows new review --name Review --content-type notice --approver admin')
  await types('workflows update review --self-approval allowed')
  await work('Waits', 'content update /Notices/Waits --set "title=Waited for"')
  await work('Agreed', 'content update /Notices/Agreed --set "title=Agreed to"')
  await run('workspace send Waits --note "Please look"', 'workspace send Agreed --hold')
  await approve(server, 'Agreed', true)
  log('work waiting, approved and scheduled')

  await work('Due', 'content update /Events --set "title=Events, on time"')
  const at = Date.now() + 60_000
  await run(`workspace publish Due --at ${new Date(at).toISOString()} --yes`)
  await server.stop()

  return {
    changes,
    open: [
      { name: 'Edits', shows: ['/news/one', 'Story One, in the workspace'] },
      { name: 'Moves', shows: ['/events/four', 'Story Four'] },
      { name: 'Deletions' },
      { name: 'Types', types: true },
      { name: 'Waits', shows: ['/notices/waits', 'Waited for'] },
      { name: 'Agreed', shows: ['/notices/agreed', 'Agreed to'] },
      { name: 'Later', shows: ['/archive', 'Archive, later'] },
    ],
    scheduled: { workspace: 'Later' },
    waiting: 'Waits',
    approved: 'Agreed',
    due: { name: 'Due', at, shows: ['/events', 'Events, on time'] },
    held: await held(release),
    group: await typed(words('users groups show danish -o json')),
  }
}
