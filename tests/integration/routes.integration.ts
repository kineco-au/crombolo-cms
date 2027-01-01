/**
 * Story 773: a site's own server code followed from making it to changing it, through the real
 * command line against a site run with `crombolo start`, and visitors of its own. A route made with
 * a command, changed and answering as changed; one changed with the island that calls it in a
 * workspace, tried there, approved and live; one taken away while a template still names it;
 * middleware made while the site runs, put in order, turned off and on; one made in a workspace,
 * tried there, merged and turned off, and one that throws there, the live site untouched; what
 * `after()` runs once the answer has gone, and what is lost of it; and a site whose config lists its
 * routes, as sites did before 0.110.0, refused, converted and answering at the same addresses.
 *
 * Named `*.integration.ts`, so `bun test` does not collect it: `bun run test:integration` runs
 * it, and CI on both databases.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { OUTCOMES } from '../../packages/cli/src/errors.ts'
import { API } from './support/back-office.ts'
import { dropSiteDatabases } from './support/database.ts'
import { ADMIN_LOGIN, StartedSite } from './support/started-site.ts'
import { until, type Visitor } from './support/visitor.ts'

const LEE = 'lee@example.com'
const SPACE = 'By the shelf'

const CONFIG = `import { defineConfig } from '@crombolo/crombolo'
import { componentMiddleware } from '@crombolo/crombolo/middleware'

export default defineConfig({
  siteName: 'Harbour',
  workspacesHost: '{workspace}.preview.test',
  middleware: {
    request: [componentMiddleware()],
    page: [componentMiddleware()],
  },
})
`

const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const VIEW = `import type { PageProps } from '@crombolo/crombolo'
import Stock from '../shared/stock.tsx'

export default function Page({ model }: PageProps) {
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        <Stock fallback={<em>looking</em>} />
        <a href="/api/price-list">Prices</a>
      </body>
    </html>
  )
}
`

/** Asks a route how many there are, by the address it is given here. */
const ISLAND = (address: string) => `/** @jsxImportSource react */
'use client'
import { useEffect, useState } from 'react'

export default function Stock() {
  const [left, setLeft] = useState('')
  useEffect(() => {
    fetch('${address}').then((r) => r.json()).then((said) => setLeft(String(said.left)))
  }, [])
  return <p>{left}</p>
}
`

const STOCK = (
  address: string,
  answer: string,
) => `import { ok, route } from '@crombolo/crombolo/routes'

export const stock = route('${address}', {
  GET: (_request, { params }) => ok({ bread: params.bread, ${answer} }),
})
`

const PRICES = `import { ok, route } from '@crombolo/crombolo/routes'

export const priceList = route('/api/price-list', { GET: () => ok({ rye: 4 }) })
`

/** Notes down what it does once it has answered, the first after longer than an answer takes. */
const ORDERS = (noted: string) => `import { appendFileSync } from 'node:fs'
import { ok, route } from '@crombolo/crombolo/routes'
import { after } from '@crombolo/crombolo/server'

const note = (what: string) => appendFileSync(${JSON.stringify(noted)}, what + '\\n')

export const order = route('/api/orders/:bread', {
  POST: (_request, { params }) => {
    after(async () => {
      await Bun.sleep(2_000)
      note('first ' + params.bread)
    })
    after(() => {
      if (params.bread === 'burnt') throw new Error('The oven is off.')
      note('then ' + params.bread)
    })
    return ok({ ordered: params.bread })
  },
})
`

const OLD_SHOP = `import { defineRequestMiddleware } from '@crombolo/crombolo/middleware'

export const oldShop = defineRequestMiddleware(
  { name: 'Old shop', matcher: '/shop/:path*', order: 20 },
  (_request, _next, { url }) =>
    Response.redirect(new URL(url.pathname.replace('/shop', '/bread'), url), 307),
)
`
/** Before the other in order, and answers for part of what it does. */
const CLOSED = (
  order: number,
) => `import { defineRequestMiddleware } from '@crombolo/crombolo/middleware'

export const closed = defineRequestMiddleware(
  { name: 'Closed', matcher: '/shop/cakes', order: ${order} },
  () => new Response('No more cakes.', { status: 410 }),
)
`
const STAMP = `import { definePageMiddleware } from '@crombolo/crombolo/middleware'

export const stamp = definePageMiddleware({ name: 'Stamp' }, async (_request, next, { page }) => {
  const answer = await next()
  const stamped = new Response(answer.body, answer)
  stamped.headers.set('x-page', page?.name ?? 'none')
  return stamped
})
`
const MOVED = `import { defineRequestMiddleware } from '@crombolo/crombolo/middleware'

export const moved = defineRequestMiddleware(
  { name: 'Moved', matcher: '/old/:path*' },
  (_request, _next, { url }) =>
    Response.redirect(new URL(url.pathname.replace('/old', ''), url), 307),
)
`
const BROKEN = `import { definePageMiddleware } from '@crombolo/crombolo/middleware'

export const broken = definePageMiddleware({ name: 'Broken', matcher: '/bread' }, () => {
  throw new Error('The scales are off.')
})
`

let site: StartedSite
const noted = () => join(site.dir, 'noted.txt')
const notes = () => (existsSync(noted()) ? readFileSync(noted(), 'utf8').split('\n') : [])
const mainFile = (path: string) => join(site.folder, 'components', path)

/** Makes a module as the back office's *New route* and *New middleware* do, in Main or a workspace. */
async function make(
  folder: string,
  name: string,
  content: string,
  workspace?: string,
): Promise<void> {
  if (!workspace) return site.inMain((own) => make(folder, name, content, own))
  const made = await site.call(
    'POST',
    `${API}/partial-view`,
    { name, parent: { path: `/${folder}` }, content },
    workspace,
  )
  expect(made.status, `${folder}/${name}: ${await made.clone().text()}`).toBe(201)
}

/** What an address answers a visitor: its status, and its JSON or text. */
async function answer(by: Visitor, path: string, init: RequestInit = {}) {
  const answered = await by.fetch(path, {
    ...init,
    headers: { accept: 'application/json', 'sec-fetch-site': 'same-origin' },
  })
  const said = await answered.text()
  return [
    answered.status,
    answered.headers.get('content-type')?.includes('json') ? JSON.parse(said) : said,
  ]
}

/** The browser code of an island, as the page a visitor is on loads it. */
async function islandCode(by: Visitor, page: string, island: string): Promise<string> {
  const html = await by.text(page)
  const manifest = /<meta name="crombolo-islands" content="([^"]+)"/.exec(html)?.[1]
  if (!manifest) throw new Error(`${by.host}${page} has no islands:\n${html}`)
  const { modules } = (await (await by.fetch(manifest)).json()) as {
    modules: Record<string, string>
  }
  return (await by.fetch(modules[island] as string)).text()
}

beforeAll(async () => {
  site = await StartedSite.make('routes')
  site.write({
    'crombolo.config.ts': CONFIG,
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx': VIEW,
    'components/shared/stock.tsx': ISLAND('/api/stock/rye'),
    'components/routes/prices.ts': PRICES,
  })
  site.ok('types', 'sync')
  const page = (path: string, title: string) =>
    site.ok(...['content', 'new', path, '--type', 'contentPage', '--set', `title=${title}`])
  page('/Home', 'Welcome')
  page('/Home/Bread', 'Bread')
  await site.start()
  await site.done(
    ...['users', 'groups', 'new', 'legal', '--name', 'Legal'],
    ...['site', 'pages'].flatMap((s) => ['--section', s]),
    ...['--permission', 'pages:read', '--language', 'all', '--start-at', 'root'],
  )
  await site.person(LEE, 'legal')
  site.as(ADMIN_LOGIN)
}, 300_000)

afterAll(async () => {
  await site?.stop()
  await dropSiteDatabases()
})

describe('a site’s routes and middleware, end to end (story 773)', () => {
  test('a route made with a command is called, changed, and answers as changed with no restart', async () => {
    const visitor = site.visitor()
    expect((await answer(visitor, '/api/stock'))[0]).toBe(404)
    expect(await site.done('components', 'new', 'routes/stock')).toContain(
      'components/routes/stock.ts',
    )
    await until('it answers', async () => (await answer(visitor, '/api/stock'))[0] === 200)

    site.write({ 'components/routes/stock.ts': STOCK('/api/stock/:bread', 'left: 3') })
    await until(
      'it answers as changed',
      async () => (await answer(visitor, '/api/stock/rye'))[0] === 200,
    )
    expect(await answer(visitor, '/api/stock/rye')).toEqual([200, { bread: 'rye', left: 3 }])
    expect((await answer(visitor, '/api/stock'))[0]).toBe(404)

    // And from the back office's editor, where the next request is answered by it.
    await site.save('/routes/stock.ts', STOCK('/api/stock/:bread', 'left: 2'))
    expect(await answer(visitor, '/api/stock/rye')).toEqual([200, { bread: 'rye', left: 2 }])

    const listed = await site.done('components', 'list', '--routes')
    expect(listed).toMatch(/\/api\/stock\/:bread +GET +Anyone +stock\.ts/)
    expect(await site.done('components', 'check')).toContain('checked')
  }, 120_000)

  test('a route and the island that calls it: tried in a workspace, approved, and live', async () => {
    const { key } = await site.json<{ key: string }>('workspace', 'open', SPACE)
    await site.save(
      '/routes/stock.ts',
      STOCK('/api/shelves/:shelf/stock/:bread', 'left: 9, shelf: params.shelf'),
      key,
    )
    await site.save('/shared/stock.tsx', ISLAND('/api/shelves/top/stock/rye'), key)

    const tester = await site.onSite(SPACE)
    const visitor = site.visitor()
    const theirs = { bread: 'rye', left: 9, shelf: 'top' }
    const live = async () => [
      await answer(visitor, '/api/stock/rye'),
      (await answer(visitor, '/api/shelves/top/stock/rye'))[0],
      (await islandCode(visitor, '/', 'shared/stock.tsx')).includes('/api/shelves/'),
    ]
    const before = [[200, { bread: 'rye', left: 2 }], 404, false]
    expect(await answer(tester, '/api/shelves/top/stock/rye')).toEqual([200, theirs])
    expect((await answer(tester, '/api/stock/rye'))[0]).toBe(404)
    expect(await islandCode(tester, '/', 'shared/stock.tsx')).toContain('/api/shelves/top/')
    expect(await live()).toEqual(before)

    await site.done(
      ...['workflows', 'new', 'codeReview', '--name', 'Code review'],
      ...['--kind', 'types', '--approver', 'legal'],
    )
    const lossy = ['--accept-lossy', 'route-removed']
    const unsent = await site.run('workspace', 'publish', SPACE, '--yes', ...lossy)
    expect(unsent.code).not.toBe(0)
    expect(unsent.out + unsent.err).toContain(
      'A workflow covers this workspace: send it for approval.',
    )
    // The address it leaves is said as it is sent, and accepted by whoever approves it (story 842).
    const waiting = await site.json<{
      workflows: Array<{ workflow: { alias: string } }>
      toAccept: Array<{ id: string }>
    }>('workspace', 'send', SPACE)
    const [leaves] = waiting.toAccept.map(({ id }) => id)
    expect(leaves).toStartWith('route-removed')
    expect(waiting.workflows.map((w) => w.workflow.alias)).toEqual(['codeReview'])
    expect(await live()).toEqual(before)

    site.as(LEE)
    const shown = await site.done('approvals', 'show', SPACE)
    expect(shown).toMatch(/stock\.ts +Routes +Edited/)
    expect(shown).toContain('stock.tsx')
    expect(shown).toContain('Nothing will answer /api/stock/:bread')
    const unaccepted = await site.run('approvals', 'approve', SPACE)
    expect(unaccepted.code).not.toBe(0)
    expect(unaccepted.out + unaccepted.err).toContain('still to accept')
    expect(await live()).toEqual(before)
    const accepting = ['--accept', leaves as string]
    expect(await site.done('approvals', 'approve', SPACE, ...accepting)).toContain(
      'approved and published',
    )
    site.as(ADMIN_LOGIN)
    await until(
      'the live site answers it',
      async () => (await answer(visitor, '/api/shelves/top/stock/rye'))[0] === 200,
    )
    expect(await answer(visitor, '/api/shelves/top/stock/rye')).toEqual([200, theirs])
    expect((await answer(visitor, '/api/stock/rye'))[0]).toBe(404)
    expect(await islandCode(visitor, '/', 'shared/stock.tsx')).toContain('/api/shelves/top/')
    await site.done('workflows', 'remove', 'codeReview')
  }, 300_000)

  test('taken away while a template still names it: the merge stops, names it, and goes on when told', async () => {
    const { key } = await site.json<{ key: string }>('workspace', 'open', 'No prices')
    const gone = await site.call(
      'DELETE',
      `${API}/partial-view/${encodeURIComponent('/routes/prices.ts')}`,
      undefined,
      key,
    )
    expect(gone.status, await gone.clone().text()).toBe(200)
    const visitor = site.visitor()
    const tester = await site.onSite('No prices')
    expect((await answer(tester, '/api/price-list'))[0]).toBe(404)

    const lost = ['Nothing will answer /api/price-list.', 'contentPage.tsx may still call it.']
    const dry = await site.refused(
      OUTCOMES.lossy_unaccepted.code,
      ...['workspace', 'publish', 'No prices', '--dry-run'],
    )
    const stopped = await site.refused(
      OUTCOMES.lossy_unaccepted.code,
      ...['workspace', 'publish', 'No prices', '--yes'],
    )
    for (const words of lost) {
      expect(dry).toContain(words)
      expect(stopped).toContain(words)
    }
    expect(existsSync(mainFile('routes/prices.ts'))).toBe(true)
    expect(await answer(visitor, '/api/price-list')).toEqual([200, { rye: 4 }])

    const merge = ['workspace', 'publish', 'No prices', '--yes', '--accept-lossy', 'route-removed']
    expect(await site.done(...merge)).toContain('published')
    expect(existsSync(mainFile('routes/prices.ts'))).toBe(false)
    await until(
      'nothing answers it',
      async () => (await answer(visitor, '/api/price-list'))[0] === 404,
    )
  }, 180_000)

  test('middleware made while the site runs: in order, and turned off and on with no restart', async () => {
    const visitor = site.visitor()
    const asked = async (path: string) => {
      const answered = await visitor.fetch(path)
      return [answered.status, answered.headers.get('location')]
    }
    expect(await asked('/shop/rye')).toEqual([404, null])
    const made = await site.done(
      ...['components', 'new', 'middleware/oldShop', '--stage', 'request'],
    )
    expect(made).toContain('components/middleware/oldShop.ts')
    expect(made).not.toContain('it is not run')
    site.write({ 'components/middleware/oldShop.ts': OLD_SHOP })
    const sent = [307, `${site.origin}/bread/rye`]
    await until('it sends a visitor on', async () => (await asked('/shop/rye'))[0] === 307)
    expect(await asked('/shop/rye')).toEqual(sent)

    // The lower number runs first, whichever file was made first.
    await make('middleware', 'closed.ts', CLOSED(30))
    expect((await asked('/shop/cakes'))[0]).toBe(307)
    await site.save('/middleware/closed.ts', CLOSED(10))
    expect((await asked('/shop/cakes'))[0]).toBe(410)

    // A page the site has kept is drawn again under one made since.
    expect((await visitor.fetch('/bread')).headers.get('x-page')).toBeNull()
    await make('middleware', 'stamp.ts', STAMP)
    expect((await visitor.fetch('/bread')).headers.get('x-page')).toBe('Bread')

    const off = await site.done('components', 'middleware', 'disable', 'Old shop')
    expect(off).toMatch(/off +Old shop/)
    // The command is a process of its own, which the server hears from at its next look.
    await until('it is not run', async () => (await asked('/shop/rye'))[0] === 404)
    expect((await asked('/shop/cakes'))[0]).toBe(410)
    expect(await site.done('components', 'list', '--middleware')).toMatch(
      /request +Old shop +\/shop\/:path\* +oldShop\.ts +Off/,
    )
    await site.done('components', 'middleware', 'enable', 'Old shop')
    await until('it is run again', async () => (await asked('/shop/rye'))[0] === 307)
  }, 180_000)

  test('a middleware made in a workspace redirects there alone, then live, until it is turned off', async () => {
    const space = 'Old addresses'
    const { key } = await site.json<{ key: string }>('workspace', 'open', space)
    const made = await site.done(
      ...['components', 'new', 'middleware/moved', '--stage', 'request', '--workspace', space],
    )
    expect(made).toContain('components/middleware/moved.ts')
    await site.save('/middleware/moved.ts', MOVED, key)

    const tester = await site.onSite(space)
    const visitor = site.visitor()
    const sent = async (by: Visitor) => {
      const answered = await by.fetch('/old/bread')
      const to = answered.headers.get('location')
      return [answered.status, to && new URL(to).pathname]
    }
    expect(await sent(tester)).toEqual([307, '/bread'])
    expect(await tester.text('/bread')).toContain('<h1>Bread</h1>')
    expect(await sent(visitor)).toEqual([404, null])
    expect(existsSync(mainFile('middleware/moved.ts'))).toBe(false)

    const added = /middleware +added +Moved +Request, \/old\/:path\*/
    expect(await site.done('workspace', 'publish', space, '--dry-run')).toMatch(added)
    expect(await sent(visitor)).toEqual([404, null])
    const merged = await site.done('workspace', 'publish', space, '--yes')
    expect(merged).toMatch(added)
    expect(merged).toContain('published')
    await until('the live site sends a visitor on', async () => (await sent(visitor))[0] === 307)
    expect(await sent(visitor)).toEqual([307, '/bread'])

    await site.done('components', 'middleware', 'disable', 'Moved')
    await until('it is no longer run', async () => (await sent(visitor))[0] === 404)
    expect(existsSync(mainFile('middleware/moved.ts'))).toBe(true)
  }, 180_000)

  test('a middleware that throws on a workspace’s site leaves the live site as it was', async () => {
    const space = 'Broken scales'
    const { key } = await site.json<{ key: string }>('workspace', 'open', space)
    const tester = await site.onSite(space)
    expect(await tester.text('/bread')).toContain('<h1>Bread</h1>')
    await make('middleware', 'broken.ts', BROKEN, key)

    // Never the page without it.
    const failed = await tester.fetch('/bread')
    expect(failed.status).toBe(500)
    expect(await failed.text()).not.toContain('<h1>Bread</h1>')
    expect(await tester.text('/')).toContain('<h1>Welcome</h1>')

    const live = await site.visitor().fetch('/bread')
    expect([live.status, live.headers.get('x-page')]).toEqual([200, 'Bread'])
    expect(await live.text()).toContain('<h1>Bread</h1>')
    expect(await site.done('components', 'list', '--middleware')).not.toContain('Broken')
  }, 180_000)

  test('after(): run in order once the answer has gone, and one that fails counted', async () => {
    await make('routes', 'orders.ts', ORDERS(noted()))
    const visitor = site.visitor()
    const order = (bread: string) => answer(visitor, `/api/orders/${bread}`, { method: 'POST' })
    expect(await order('rye')).toEqual([200, { ordered: 'rye' }])
    expect(notes()).toEqual([])
    await until('both have run', () => notes().includes('then rye'))
    expect(notes()).toEqual(['first rye', 'then rye', ''])

    expect(await order('burnt')).toEqual([200, { ordered: 'burnt' }])
    const lost = async () => (await site.json<{ after: { lost: number } }>('status')).after.lost
    await until('the one that failed is counted', async () => (await lost()) === 1)
    expect(notes()).toEqual(['first rye', 'then rye', 'first burnt', ''])
    expect(await site.done('status')).toContain('1 lost since it started')
    expect(
      site
        .logged('crombolo.after')
        .map((line) => JSON.stringify(line))
        .join(),
    ).toContain('The oven is off.')
  }, 120_000)
})

/** A site's config as 0.109.0 had it: a route of its own file, and one written in the list. */
const CONFIG_BEFORE = `import { defineConfig } from '@crombolo/crombolo'
import { ok, route } from '@crombolo/crombolo/routes'
import { bySpecies } from './src/records.ts'

export default defineConfig({
  siteName: 'Harbour',
  routes: [
    bySpecies,
    // The bakery's till posts here.
    route('/hooks/till', { POST: async (request) => ok({ got: await request.text() }) }, { csrf: false }),
  ],
})
`
const RECORDS_BEFORE = `import { ok, route } from '@crombolo/crombolo/routes'
import { birds } from './birds.ts'

export const bySpecies = route('/api/records/:species', {
  GET: (_request, { params }) => ok({ bird: birds[Number(params.species)] }),
})
`

describe('a site as 0.109.0 left it, its routes in its config (stories 768 and 773)', () => {
  let old: StartedSite
  afterAll(async () => {
    await old?.stop()
  })

  test('is refused at start, converted, and answers at the same addresses', async () => {
    old = await StartedSite.make('routes-before')
    old.write({
      'crombolo.config.ts': CONFIG_BEFORE,
      'src/records.ts': RECORDS_BEFORE,
      'src/birds.ts': "export const birds = ['wren', 'robin']\n",
    })
    const refused = await old.refusedStart()
    expect(refused).toContain('crombolo.config.ts')
    expect(refused).toContain('crombolo upgrade check --fix')

    const checked = await old.done('upgrade', 'check')
    expect(checked).toContain('/api/records/:species: components/routes/records.ts')
    expect(checked).toContain('/hooks/till: components/routes/hooks/till.ts')
    expect(readFileSync(join(old.folder, 'crombolo.config.ts'), 'utf8')).toBe(CONFIG_BEFORE)

    expect(await old.done('upgrade', 'check', '--fix')).toContain('/api/records/:species moved')
    expect(existsSync(join(old.folder, 'src'))).toBe(false)
    expect(readFileSync(join(old.folder, 'crombolo.config.ts'), 'utf8')).not.toContain('routes')
    await old.done('upgrade')
    await old.start()

    const visitor = old.visitor()
    expect(await answer(visitor, '/api/records/1')).toEqual([200, { bird: 'robin' }])
    // Its option came with it: a till is no browser of this site's.
    const till = await fetch(`${old.origin}/hooks/till`, {
      method: 'POST',
      body: 'rye',
      headers: { cookie: 'a=b', origin: 'https://till.example' },
    })
    expect([till.status, await till.json()]).toEqual([200, { got: 'rye' }])

    // And from here on they change as any other's.
    writeFileSync(
      join(old.folder, 'components/shared/birds.ts'),
      "export const birds = ['wren', 'dunnock']\n",
    )
    await until('it answers as changed', async () => {
      const [, said] = await answer(visitor, '/api/records/1')
      return (said as { bird?: string }).bird === 'dunnock'
    })
  }, 240_000)
})
