/**
 * Harbourstone and the demo site, each page a visitor reaches by its links drawn both as asked
 * for and as a developer render of the same request (story 799).
 */
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { sampleCommerce } from '@crombolo/commerce-sample'
import type { DrawnReport, ReportComponent } from '@crombolo/common'
import { Renderer } from '@crombolo/render'
import {
  type CromboloConfig,
  compileSeed,
  installBundleContent,
  syncDomainsFile,
} from '@crombolo/server'
import { writeSeedPackage } from '../../packages/cli/src/support/seed.ts'
import catalogue from '../../sites/harbourstone/catalogue.ts'
import { type Harness, ORIGIN, signedInServer } from './harness.ts'

export interface Compared {
  page: string
  plain: string
  html: string
  drawn: DrawnReport
}

/** A form is signed with the time it is drawn at. */
const unsigned = (html: string) => html.replace(/(name="__form" value=")[^"]*/g, '$1')

export const every = (components: readonly ReportComponent[]): ReportComponent[] =>
  components.flatMap((one) => [one, ...every(one.children)])

export interface Site {
  name: string
  from: string[]
  config: () => Partial<CromboloConfig>
  /** Templates no page the site ships with draws. */
  undrawn: string[]
}

export const SITES: Site[] = [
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

/** Draws a site's pages both ways, `from` its own addresses and what they link to. */
export async function drawnBothWays({ name, from, config }: Site): Promise<{
  h: Harness
  root: string
  compared: Compared[]
  close(): Promise<void>
}> {
  const compared: Compared[] = []
  const renderModel = Renderer.prototype.renderModel
  const site = join(import.meta.dir, '..', '..', 'sites', name)
  const root = mkdtempSync(join(process.cwd(), 'output', `developer-${name}-`))
  for (const part of ['schema', 'components', 'css', 'content', 'package.json', 'domains.ts'])
    if (existsSync(join(site, part)))
      cpSync(join(site, part), join(root, part), { recursive: true })
  const h = await signedInServer({
    eachPublished: true,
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
  if (build.findings.length > 0) throw new Error(JSON.stringify(build.findings))
  const dir = join(root, 'seed-package')
  writeSeedPackage(build, dir)
  await installBundleContent(h.server.db, h.server.config, {
    firstContent: true,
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
        if (asked.status !== plain.status)
          throw new Error(
            `${content.url}: ${plain.status}, and ${asked.status} as a developer render`,
          )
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
  Renderer.prototype.renderModel = renderModel
  return {
    h,
    root,
    compared,
    async close() {
      await h.server.close().catch(() => {})
      rmSync(root, { recursive: true, force: true })
    },
  }
}
