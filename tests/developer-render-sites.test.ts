/**
 * Story 799: each template of Harbourstone and the demo site, drawn as a developer render, is the
 * page without it byte for byte once its comments are out, and its report names every file it was
 * drawn from. Every page a visitor reaches by its links is drawn both ways.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { sampleCommerce } from '@crombolo/commerce-sample'
import { type DrawnReport, type ReportComponent, withoutMarkers } from '@crombolo/common'
import { Renderer } from '@crombolo/render'
import {
  type CromboloConfig,
  compileSeed,
  installBundleContent,
  syncDomainsFile,
} from '@crombolo/server'
import { writeSeedPackage } from '../packages/cli/src/support/seed.ts'
import catalogue from '../sites/harbourstone/catalogue.ts'
import { type Harness, ORIGIN, signedInServer } from './support/harness.ts'

interface Compared {
  page: string
  plain: string
  html: string
  drawn: DrawnReport
}

/** A form is signed with the time it is drawn at. */
const unsigned = (html: string) => html.replace(/(name="__form" value=")[^"]*/g, '$1')

const every = (components: readonly ReportComponent[]): ReportComponent[] =>
  components.flatMap((one) => [one, ...every(one.children)])

const SITES: Array<{
  name: string
  from: string[]
  config: () => Partial<CromboloConfig>
  /** Templates no page the site ships with draws. */
  undrawn: string[]
}> = [
  {
    name: 'harbourstone',
    from: ['/', '/cart', '/search?q=oak', '/account', '/shop/harbourstone-glass'],
    config: () => ({ commerce: sampleCommerce({ catalogue, carts: new Map() }) }),
    undrawn: [],
  },
  {
    name: 'crombolo-demo',
    from: ['/', '/es', '/search?q=page'],
    config: () => ({ runJobs: false }),
    undrawn: ['components/content-types/quoteBlock.tsx'],
  },
]

describe.each(SITES)('$name', ({ name, from, config, undrawn }) => {
  let h: Harness
  let root: string
  const compared: Compared[] = []
  const renderModel = Renderer.prototype.renderModel

  beforeAll(async () => {
    const site = join(import.meta.dir, '..', 'sites', name)
    root = mkdtempSync(join(process.cwd(), 'output', `developer-${name}-`))
    for (const part of ['schema', 'components', 'css', 'content', 'package.json', 'domains.ts'])
      if (existsSync(join(site, part)))
        cpSync(join(site, part), join(root, part), { recursive: true })
    h = await signedInServer({
      config: {
        siteDir: root,
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        componentsCacheDir: join(root, '.crombolo'),
        stylesheetsDir: join(root, 'css'),
        mediaDir: join(root, 'media'),
        ...config(),
      },
    })
    const build = await compileSeed(h.server.db, h.server.config)
    expect(build.findings).toEqual([])
    const dir = join(root, 'seed-package')
    writeSeedPackage(build, dir)
    await installBundleContent(h.server.db, h.server.config, {
      bundle: dir,
      withoutSchema: true,
      withoutFiles: true,
      backupTaken: true,
      publish: true,
    })
    await syncDomainsFile(h.server.db, root)
    h.server.cache.invalidate()
    await h.server.cache.fresh()
    await h.server.jobs.runSearchIndexing()

    // Each page is drawn as asked for, then again beside it as a developer render of the same request.
    Renderer.prototype.renderModel = async function (content, culture, request = {}) {
      const draw = (developer: boolean, preview: boolean) =>
        renderModel.call(this, content, culture, { ...request, developer, preview })
      for (const preview of [false, true]) {
        const [plain, asked] = await Promise.all([draw(false, preview), draw(true, preview)])
        if (plain.status !== 'ok' || asked.status !== 'ok' || !asked.drawn) {
          expect([content.url, asked.status]).toEqual([content.url, plain.status])
          continue
        }
        compared.push({
          page: `${content.url} (${content.contentType.alias}${preview ? ', preview' : ''})`,
          plain: unsigned(plain.html),
          html: unsigned(asked.html),
          drawn: asked.drawn,
        })
      }
      return renderModel.call(this, content, culture, request)
    }
    const waiting = [...from]
    const seen = new Set(waiting)
    for (let path = waiting.shift(); path; path = waiting.shift()) {
      const response = await h.server.fetch(new Request(`${ORIGIN}${path}`))
      const html = await response.text()
      if (!response.headers.get('content-type')?.startsWith('text/html')) continue
      for (const [, href] of html.matchAll(/<a [^>]*href="(\/[^"#?]*)/g))
        if (href && !seen.has(href) && !/\.[a-z0-9]+$/.test(href)) {
          seen.add(href)
          waiting.push(href)
        }
    }
  }, 240_000)

  afterAll(async () => {
    Renderer.prototype.renderModel = renderModel
    await h?.server.close().catch(() => {})
    if (root) rmSync(root, { recursive: true, force: true })
  })

  test('every page is the one without it, once the comments are out', () => {
    expect(compared.length).toBeGreaterThan(10)
    for (const { page, plain, html } of compared) {
      expect([page, plain.includes('<!--c:')]).toEqual([page, false])
      expect([page, html.includes('<!--c:1-->') || html.includes('<!--c:')]).toEqual([page, true])
      expect([page, withoutMarkers(html) === plain]).toEqual([page, true])
      expect([page, html.includes('c~')]).toEqual([page, false])
    }
  })

  test('no comment is where one is text', () => {
    for (const { page, html } of compared)
      for (const [inside, tag] of html.matchAll(
        /<(title|textarea|script|style|option|crombolo-island)[\s>].*?<\/\1>/gs,
      ))
        expect([page, tag, inside.includes('<!--c:')]).toEqual([page, tag, false])
  })

  test('each comment is balanced, and is a drawing the report has', () => {
    for (const { page, html, drawn } of compared) {
      const placed = every(drawn.components).flatMap((one) =>
        one.drawings.filter((d) => d.placed).map((d) => d.id),
      )
      const open: string[] = []
      for (const [, closing, id] of html.matchAll(/<!--(\/?)c:(\d+)-->/g)) {
        if (closing) expect([page, open.pop()]).toEqual([page, id])
        else {
          open.push(id as string)
          expect(placed).toContain(Number(id))
        }
      }
      expect([page, open]).toEqual([page, []])
    }
  })

  test('every component is found in its file, and every template is drawn', () => {
    const files = new Set<string>()
    for (const { page, drawn } of compared)
      for (const one of every(drawn.components)) {
        if (one.missing) continue
        expect([page, one.name, one.file]).toEqual([page, one.name, expect.any(String)])
        files.add(one.file as string)
      }
    const templates = (
      readdirSync(join(root, 'components', 'content-types'), { recursive: true }) as string[]
    )
      .filter((file) => file.endsWith('.tsx'))
      .map((file) => `components/content-types/${file}`)
    expect(templates.filter((file) => !files.has(file)).sort()).toEqual(undrawn)
  })
})
