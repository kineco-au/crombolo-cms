/**
 * Async components: a template, a layout or anything they render may await, and
 * the page is built once it has all resolved — within a deadline, with a signal
 * that tells the template when to stop.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { RawHtml } from '@crombolo/render'
import { type Child, element, Fragment, jsx, renderToString } from '@crombolo/render/jsx-runtime'
import { expectServerError } from './support/answers.ts'
import { type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const later = <T>(value: T, ms = 5): Promise<T> =>
  new Promise((resolve) => setTimeout(() => resolve(value), ms))

describe('the JSX runtime', () => {
  test('a tree with nothing async renders synchronously, as it always has', () => {
    const html = jsx('p', { children: ['a', jsx('b', { children: 'c' })] })
    expect(html).toBeInstanceOf(RawHtml)
    expect(renderToString(html)).toBe('<p>a<b>c</b></p>')
  })

  test('an async component is awaited, and its text escaped like any other', async () => {
    const Greeting = async ({ name }: { name: string }) =>
      jsx('em', { children: await later(name) })
    const html = jsx('p', {
      children: ['Hi ', jsx(Greeting as never, { name: '<Ann>' }), '!'],
    })
    expect(html).toBeInstanceOf(Promise)
    expect(await renderToString(html)).toBe('<p>Hi <em>&lt;Ann&gt;</em>!</p>')
  })

  test('nested async components and mixed arrays keep their order', async () => {
    const Slow = async ({ text, ms }: { text: string; ms: number }) => await later(text, ms)
    const children: Child = [
      jsx(Slow as never, { text: '1', ms: 15 }),
      '2',
      jsx(Fragment, { children: [jsx(Slow as never, { text: '3', ms: 1 }), '4'] }),
      later('5'),
    ]
    expect(await renderToString(jsx('div', { children }))).toBe('<div>12345</div>')
  })

  test('siblings start together rather than one after another', async () => {
    const order: string[] = []
    const Step = async ({ name }: { name: string }) => {
      order.push(`${name}:start`)
      await later(null, 10)
      order.push(`${name}:end`)
      return name
    }
    await renderToString(
      jsx('div', {
        children: [jsx(Step as never, { name: 'a' }), jsx(Step as never, { name: 'b' })],
      }),
    )
    expect(order.slice(0, 2)).toEqual(['a:start', 'b:start'])
  })

  test('a failure reaches whoever renders the page, and leaves no unhandled rejection', async () => {
    const unhandled: unknown[] = []
    const record = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', record)
    try {
      const Broken = async () => {
        throw new Error('upstream down')
      }
      const Fine = async () => await later('ok', 10)
      const html = jsx('div', {
        children: [jsx(Broken as never, {}), jsx(Fine as never, {}), jsx(Broken as never, {})],
      })
      await expect(renderToString(html)).rejects.toThrow('upstream down')
      await later(null, 20)
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', record)
    }
  })

  test('an attribute may not be a promise', () => {
    expect(() => jsx('a', { href: later('/x') })).toThrow(
      'The "href" attribute of <a> is a promise',
    )
  })

  test('setInnerHTML may be a promise, and is still escaped unless marked dangerous', async () => {
    expect(await renderToString(jsx('div', { setInnerHTML: { __html: later('<i>x</i>') } }))).toBe(
      '<div>&lt;i&gt;x&lt;/i&gt;</div>',
    )
    expect(
      await renderToString(
        jsx('div', { setInnerHTML: { __html: later('<i>x</i>'), dangerously: true } }),
      ),
    ).toBe('<div><i>x</i></div>')
  })

  test('element() is for markup that must be ready now, and refuses an async child', () => {
    expect(element('p', { children: 'x' }).value).toBe('<p>x</p>')
    expect(() => element('p', { children: later('x') })).toThrow('async child')
  })
})

const HOME = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const homePage = pageType({
  name: 'Home page',
  allowAtRoot: true,
  properties: { heading: { type: textstring, name: 'Heading' } },
})
`

/** Marks the signal's abort where the test can see it, then waits for ever. */
const HANGS = `export default async function Home({ signal }) {
  globalThis.__renderStarted = true
  signal.addEventListener('abort', () => {
    globalThis.__renderAborted = String(signal.reason?.message ?? signal.reason)
  })
  await new Promise(() => {})
}
`

describe('an async page', () => {
  const open: Harness[] = []
  const dirs: string[] = []
  afterEach(async () => {
    while (open.length > 0)
      await open
        .pop()
        ?.db.close()
        .catch(() => {})
    while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
    delete (globalThis as { __renderAborted?: string }).__renderAborted
  })

  async function site(components: Record<string, string>, renderTimeoutMs?: number) {
    const root = mkdtempSync(join(process.cwd(), 'output', 'async-rendering-'))
    dirs.push(root)
    for (const dir of ['schema', 'components/content-types'])
      mkdirSync(join(root, dir), { recursive: true })
    writeFileSync(join(root, 'schema', 'schema.ts'), SCHEMA_TS)
    writeFileSync(join(root, 'components', 'content-types', 'homePage.type.ts'), HOME)
    for (const [name, source] of Object.entries(components))
      writeFileSync(join(root, 'components', name), source)
    const h = await signedInServer({
      eachPublished: true,
      config: {
        siteDir: root,
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        componentsCacheDir: join(root, '.crombolo', 'components'),
        development: true,
        schemaWritable: true,
        ...(renderTimeoutMs === undefined ? {} : { renderTimeoutMs }),
      },
    })
    open.push(h)
    const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('homePage'))
      ?.key as string
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: null,
      values: [{ alias: 'heading', culture: null, segment: null, value: 'Hello' }],
      variants: [{ culture: null, segment: null, name: 'Home' }],
    })
    const key = created.headers.get('umb-generated-resource') as string
    expect((await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })).status).toBe(
      200,
    )
    return h
  }

  test('an async template and an async layout render the page', async () => {
    const h = await site({
      'content-types/homePage.tsx': `export const layout = 'layout'
const later = (value) => new Promise((resolve) => setTimeout(() => resolve(value), 5))
async function Aside() {
  return <aside>{await later('aside')}</aside>
}
export default async function Home({ model }) {
  const heading = await later(model.value('heading'))
  return <><h1>{heading}</h1><Aside /></>
}
`,
      'layout.tsx': `export default async function Layout({ children }) {
  const title = await Promise.resolve('Site')
  return <html><head><title>{title}</title></head><body>{children}</body></html>
}
`,
    })
    const response = await h.server.fetch(new Request(`${ORIGIN}/`))
    expect(response.status).toBe(200)
    // Story 452: every page with a head links the Tailwind stylesheet.
    expect(await response.text()).toMatch(
      /^<!DOCTYPE html><html><head><title>Site<\/title><link rel="stylesheet" href="\/css\/tailwind\.[0-9a-f]{8}\.css"><\/head><body><h1>Hello<\/h1><aside>aside<\/aside><\/body><\/html>$/,
    )
  })

  test('a page past the time limit fails as a template error naming it, and its signal aborts', async () => {
    const h = await site({ 'content-types/homePage.tsx': HANGS }, 100)
    expectServerError('took longer than 100ms')
    const response = await h.server.fetch(new Request(`${ORIGIN}/`))
    expect(response.status).toBe(500)
    expect(await response.text()).toContain(
      'Rendering &#39;content-types/homePage&#39; took longer than 100ms.',
    )
    expect((globalThis as { __renderAborted?: string }).__renderAborted).toContain(
      'took longer than 100ms',
    )
  })

  test('a finished render lets go of its signal, so nothing listening keeps the page alive', async () => {
    const h = await site({
      'content-types/homePage.tsx': `export default function Home({ signal }) {
  globalThis.__renderSignal = signal
  signal.addEventListener('abort', () => {})
  return <p>done</p>
}
`,
    })
    const response = await h.server.fetch(new Request(`${ORIGIN}/`))
    expect(await response.text()).toContain('<p>done</p>')
    const signal = (globalThis as { __renderSignal?: AbortSignal }).__renderSignal
    expect(signal?.aborted).toBe(true)
    expect(String(signal?.reason?.message)).toBe('The page has rendered.')
  })

  test('a visitor who leaves stops the render, and it is not reported as a template error', async () => {
    const h = await site({ 'content-types/homePage.tsx': HANGS }, 0)
    const state = globalThis as { __renderStarted?: boolean }
    state.__renderStarted = false
    const visitor = new AbortController()
    const pending = h.server.fetch(new Request(`${ORIGIN}/`, { signal: visitor.signal }))
    // Leaves once the render is under way: a fixed wait could leave before it began.
    for (let waited = 0; !state.__renderStarted && waited < 10_000; waited += 10)
      await Bun.sleep(10)
    visitor.abort()
    const response = await pending
    expect(response.status).toBe(499)
    expect((globalThis as { __renderAborted?: string }).__renderAborted).toBeDefined()
  })
})

/** The fenced block in `docs/adding-a-page.md` that starts with `// components/<file>`. */
function guideComponent(file: string): string {
  const guide = readFileSync(join(import.meta.dir, '..', 'docs', 'adding-a-page.md'), 'utf8')
  const block = guide
    .split('```tsx\n')
    .slice(1)
    .map((part) => part.slice(0, part.indexOf('```')))
    .find((part) => part.startsWith(`// components/${file}\n`))
  if (!block) throw new Error(`docs/adding-a-page.md has no block for components/${file}`)
  return block
}

describe('the events page in docs/adding-a-page.md', () => {
  const open: Harness[] = []
  const dirs: string[] = []
  afterEach(async () => {
    while (open.length > 0)
      await open
        .pop()
        ?.db.close()
        .catch(() => {})
    while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
  })

  async function eventsSite(feedUrl: string) {
    const root = mkdtempSync(join(process.cwd(), 'output', 'adding-a-page-'))
    dirs.push(root)
    for (const dir of ['schema', 'components/content-types', 'components/shared'])
      mkdirSync(join(root, dir), { recursive: true })
    writeFileSync(join(root, 'schema', 'schema.ts'), SCHEMA_TS)
    writeFileSync(
      join(root, 'components', 'content-types', 'eventsPage.type.ts'),
      `import { pageType, richtext, textstring } from '@crombolo/crombolo/schema'

export const eventsPage = pageType({
  name: 'Events Page',
  allowAtRoot: true,
  tabs: [
    {
      name: 'Content',
      properties: {
        title: { type: textstring, name: 'Title', mandatory: true },
        intro: { type: richtext, name: 'Introduction' },
        feedUrl: { type: textstring, name: 'Events feed URL', mandatory: true },
      },
    },
  ],
})
`,
    )
    writeFileSync(
      join(root, 'components', 'content-types', 'eventsPage.tsx'),
      guideComponent('content-types/eventsPage.tsx'),
    )
    writeFileSync(
      join(root, 'components', 'shared', 'layout.tsx'),
      guideComponent('shared/layout.tsx'),
    )
    const h = await signedInServer({
      eachPublished: true,
      config: {
        siteDir: root,
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        componentsCacheDir: join(root, '.crombolo', 'components'),
        development: true,
        schemaWritable: true,
      },
    })
    open.push(h)
    const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('eventsPage'))
      ?.key as string
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: null,
      values: [
        { alias: 'title', culture: null, segment: null, value: 'Events' },
        { alias: 'feedUrl', culture: null, segment: null, value: feedUrl },
      ],
      variants: [{ culture: null, segment: null, name: 'Events' }],
    })
    const key = created.headers.get('umb-generated-resource') as string
    expect((await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })).status).toBe(
      200,
    )
    return h
  }

  test('renders the events the feed returns, inside the layout', async () => {
    const feed = Bun.serve({
      port: 0,
      fetch: () =>
        Response.json([
          { id: '1', title: 'Open day', startsAt: '2026-11-02T09:00:00Z', venue: 'Main hall' },
        ]),
    })
    try {
      const h = await eventsSite(`http://localhost:${feed.port}/events`)
      const response = await h.server.fetch(new Request(`${ORIGIN}/`))
      expect(response.status).toBe(200)
      const html = await response.text()
      expect(html).toContain('<title>Events</title>')
      expect(html).toContain('<h1>Events</h1>')
      expect(html).toContain(
        '<time datetime="2026-11-02T09:00:00Z">2 Nov 2026</time> Open day, Main hall',
      )
    } finally {
      feed.stop(true)
    }
  })

  test('renders the page without the list when the feed is down', async () => {
    const feed = Bun.serve({ port: 0, fetch: () => new Response('down', { status: 503 }) })
    try {
      const h = await eventsSite(`http://localhost:${feed.port}/events`)
      const response = await h.server.fetch(new Request(`${ORIGIN}/`))
      expect(response.status).toBe(200)
      expect(await response.text()).toContain('Upcoming events can&#39;t be shown right now.')
    } finally {
      feed.stop(true)
    }
  })
})
