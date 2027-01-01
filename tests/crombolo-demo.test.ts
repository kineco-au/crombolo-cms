/**
 * Story 290: the Crombolo demo, booted from `sites/crombolo-demo` with its seed
 * and its `domains.ts`. A home page of blocks, features filtered by category,
 * people from the Library, a paged and tagged blog, search, a contact form, and
 * all of it again in Spanish at `/es`.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { ACTION_FORM_FIELD } from '@crombolo/common'
import { FormEntryRepository } from '@crombolo/data'
import {
  buildBundleFromDirectory,
  compileSeed,
  type EmailMessage,
  type EmailPort,
  formSigningSecret,
  installBundleContent,
  SETTINGS,
  signActionForm,
  syncDomainsFile,
} from '@crombolo/server'
import { buildManifest } from '../packages/cli/src/manifest.ts'
import { cliReferencePages, commandAnchor } from '../packages/cli/src/reference.ts'
import { writeSeedPackage } from '../packages/cli/src/support/seed.ts'
import { SITE_FOLDERS, scaffoldFiles } from '../packages/cli/src/templates.ts'
import { COMMON_SETTINGS, templateInfos } from '../scripts/docs-site.ts'
import { type Harness, ORIGIN, signedInServer } from './support/harness.ts'

const SITE = join(import.meta.dir, '..', 'sites', 'crombolo-demo')

let h: Harness
let root: string
/** The site's e-mail: none, as a site starts, until a test gives it a provider. */
const mail = { provider: 'none' as EmailPort['provider'], inbox: [] as EmailMessage[] }

beforeAll(async () => {
  root = mkdtempSync(join(process.cwd(), 'output', 'crombolo-demo-'))
  for (const part of ['schema', 'components', 'css', 'content', 'package.json', 'domains.ts'])
    cpSync(join(SITE, part), join(root, part), { recursive: true })
  h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.crombolo'),
      stylesheetsDir: join(root, 'css'),
      mediaDir: join(root, 'media'),
      deliveryApi: { enabled: true },
      // The tests run what is sent: a runner woken by the post could hold it past their look.
      runJobs: false,
      email: {
        description: 'the test’s',
        get provider() {
          return mail.provider
        },
        async send(message) {
          mail.inbox.push(message)
          return { ok: true, id: null }
        },
      },
    },
  })
  const build = await compileSeed(h.server.db, h.server.config)
  expect(build.findings).toEqual([])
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
  expect((await syncDomainsFile(h.server.db, root)).problems).toEqual([])
  h.server.cache.invalidate()
  await h.server.cache.fresh()
  await h.server.jobs.runSearchIndexing()
}, 120_000)

afterAll(async () => {
  await h?.server.close().catch(() => {})
  if (root) rmSync(root, { recursive: true, force: true })
})

const page = async (path: string) => {
  const response = await h.server.fetch(new Request(`${ORIGIN}${path}`))
  return { status: response.status, html: await response.text() }
}

/** Sends the contact form as a page drew it. */
async function sendContact(html: string, typed: Record<string, string>, headers: HeadersInit) {
  const body = new FormData()
  for (const name of ['__return', ACTION_FORM_FIELD])
    body.set(name, new RegExp(`name="${name}" value="([^"]+)"`).exec(html)?.[1] as string)
  for (const [name, value] of Object.entries(typed)) body.set(name, value)
  const action = /action="(\/crombolo\/actions\/[^"]+)"/.exec(html)?.[1] as string
  return h.server.fetch(
    new Request(`${ORIGIN}${action}`, {
      method: 'POST',
      body,
      headers: { 'sec-fetch-site': 'same-origin', ...headers },
      redirect: 'manual',
    }),
  )
}
const MESSAGE = { visitorName: 'Ana', visitorEmail: 'ana@example.com', message: 'Hola' }

const mainOf = (html: string) => html.slice(html.indexOf('<main'), html.indexOf('</main>'))
const headerOf = (html: string) =>
  html.slice(html.indexOf('<header class="relative'), html.indexOf('<main'))
const linksIn = (html: string) =>
  [...html.matchAll(/<a [^>]*href="([^"]*)"/g)].map((m) => m[1] as string)
const rel = (html: string, which: string) =>
  html.match(new RegExp(`rel="${which}" href="([^"]*)"`))?.[1]

describe('the Crombolo demo, in English', () => {
  test('its home page is blocks: a hero, a panel for each role, three points and a call to action', async () => {
    const { status, html } = await page('/')
    expect(status).toBe(200)
    expect(html).toContain('<html lang="en-US"')
    for (const part of [
      'Crombolo: the open source CMS for the agentic era',
      'Editors keep the tools they know</h2>',
      'Yours to run</h2>',
      'Start a site in a minute</h2>',
    ])
      expect(html).toContain(part)
    expect(html).toContain('href="/for-editors"')
    expect(html).toContain('href="/for-developers"')
    expect(linksIn(mainOf(html))).toContain('/getting-started')
    for (const path of ['/', '/es']) {
      const home = (await page(path)).html
      expect(home).toContain('Apache 2.0')
      expect(home).not.toMatch(/\bMIT\b/)
    }
  })

  test('its page for editors is blocks too, about the back office, with no dialog in its pictures', async () => {
    const { status, html } = await page('/for-editors')
    expect(status).toBe(200)
    expect(html).toContain('>Work together</h2>')
    expect(linksIn(mainOf(html))).toContain('/features/comments')
    expect(linksIn(mainOf(html))).toContain('/contact')
    for (const dialog of [
      'workspace-share',
      'workspace-merge',
      'workspace-changes',
      'block-editor',
    ])
      expect(html).not.toContain(`/${dialog}.jpg`)
  })

  test('its page for developers is blocks too, about the command line', async () => {
    const { status, html } = await page('/for-developers')
    expect(status).toBe(200)
    expect(html).toContain('Crombolo: a CMS for agent-assisted development')
    // The logo is artwork, shown as it is, beside or below the text rather than faded behind it.
    const logo = html.match(/<img class="([^"]*)" src="[^"]*crombolo-logo/)?.[1]
    expect(logo).toContain('row-start-2')
    expect(logo).not.toContain('opacity')
    const links = linksIn(mainOf(html))
    for (const link of ['/getting-started', '/documentation', '/features/webhooks'])
      expect(links).toContain(link)
    expect(links).not.toContain('/contact')
  })

  test('its page for developers shows a view’s code, in both languages', async () => {
    for (const path of ['/for-developers', '/es/para-desarrolladores']) {
      const { status, html } = await page(path)
      expect([path, status]).toEqual([path, 200])
      expect(mainOf(html)).toContain('PageProps&lt;typeof article&gt;')
    }
  })

  test('its blocks have aliases, so a view can pick one out', async () => {
    const rows = await h.server.db.q
      .selectFrom('property_value')
      .select('text_value')
      .where('text_value', 'like', '%call-to-action%')
      .where('is_current', '=', h.server.db.dialect.boolValue(true))
      .execute()
    // The home page and the pages for editors, developers and Shopify, each in two languages.
    expect(rows.length).toBe(8)
    for (const row of rows)
      for (const alias of ['hero', 'call-to-action'])
        expect(row.text_value).toContain(`"alias":"${alias}"`)
    const having = (alias: string) =>
      rows.filter((row) => row.text_value?.includes(`"alias":"${alias}"`)).length
    for (const alias of ['roles', 'points', 'reach', 'run']) expect(having(alias), alias).toBe(2)
  })

  test('its header has a menu for each role, then the main menu, and leaves out what the menu does', async () => {
    const header = headerOf((await page('/')).html)
    for (const role of ['For editors', 'For developers'])
      expect(header.split(`${role}</summary>`)).toHaveLength(3)
    for (const link of ['Features', 'Blog', 'Documentation', 'Get started'])
      expect(header).toContain(`>${link}</a>`)
    const links = linksIn(header)
    for (const link of [
      '/for-editors',
      '/for-developers',
      '/getting-started/use-a-template',
      '/documentation/command-line',
      'https://github.com/kineco-au/crombolo-cms',
    ])
      expect(links).toContain(link)
    expect(header).not.toContain('>Contact</a>')
    expect(header).not.toContain('>Shopify</a>')
    expect(header).not.toContain('<script')
    expect(header).not.toContain('>Site Settings<')
    expect(header).not.toContain('>People</a>')
  })

  test('its Shopify page, with a screenshot of each step, is linked from the feature', async () => {
    for (const [path, feature] of [
      ['/shopify', '/features/selling-with-shopify'],
      ['/es/shopify', '/es/funciones/vender-con-shopify'],
    ] as const) {
      const { status, html } = await page(path)
      expect(status, path).toBe(200)
      for (const shot of ['hero', 'product-search', 'collection', 'cart'])
        expect(html).toContain(`shop-${shot}.jpg`)
      expect((await page(feature)).html, feature).toContain(`href="${path}"`)
    }
  })

  test('its footer comes from the site settings', async () => {
    const { html } = await page('/documentation')
    expect(html).toContain('Come say Hi')
    expect(linksIn(html.slice(html.indexOf('</main>')))).toContain('/contact')
    expect(html).toContain('href="https://github.com/kineco-au/crombolo-cms" aria-label="GitHub"')
    // No address yet, so no link.
    for (const label of ['Instagram', 'X'])
      expect(html).toMatch(new RegExp(`<span class="[^"]*" role="img" aria-label="${label}"`))
  })

  test('it has a page for each way to get started, linked from Getting Started', async () => {
    for (const [from, links] of [
      ['/getting-started', ['/getting-started/a-fresh-site', '/getting-started/use-a-template']],
      [
        '/es/primeros-pasos',
        ['/es/primeros-pasos/un-sitio-nuevo', '/es/primeros-pasos/usar-una-plantilla'],
      ],
    ] as const) {
      const { status, html } = await page(from)
      expect(status).toBe(200)
      for (const link of links) {
        expect(html).toContain(`href="${link}"`)
        const below = await page(link)
        expect(below.status, link).toBe(200)
        expect(below.html).toContain('bun install')
      }
    }
  })

  test('its pages about building and deploying go from a new site or workspace to another site', async () => {
    for (const [from, building, deploying] of [
      [
        '/getting-started/use-a-template',
        '/getting-started/building-your-changes',
        '/getting-started/deploying-your-changes',
      ],
      [
        '/es/primeros-pasos/usar-una-plantilla',
        '/es/primeros-pasos/crear-tus-cambios',
        '/es/primeros-pasos/desplegar-tus-cambios',
      ],
    ] as const) {
      const before = await page(from)
      expect(before.html).toContain(`href="${building}"`)
      expect(before.html).not.toContain('components check')
      const build = await page(building)
      expect(build.status).toBe(200)
      for (const step of ['components check', 'workspace open', 'workspace publish', 'conflicts'])
        expect(build.html).toContain(step)
      for (const step of ['site deploy', 'workspace push']) {
        expect(build.html).not.toContain(step)
        expect((await page(deploying)).html).toContain(step)
      }
    }
  })

  test('its getting started pages lead to one way in, then on, and no other page does', async () => {
    const start = '/getting-started'
    const [template, fresh, source, building, deploying] = [
      'use-a-template',
      'a-fresh-site',
      'start-from-source',
      'building-your-changes',
      'deploying-your-changes',
    ].map((name) => `${start}/${name}`) as [string, string, string, string, string]
    const guide: Array<[string, string | undefined, string | undefined]> = [
      [start, undefined, undefined],
      [template, start, building],
      [fresh, start, building],
      [source, start, building],
      [building, start, deploying],
      [deploying, building, undefined],
    ]
    for (const [path, previous, next] of guide) {
      const { html } = await page(path)
      expect(rel(html, 'prev'), path).toBe(previous)
      expect(rel(html, 'next'), path).toBe(next)
      const menu = html.match(/<nav aria-label="Steps">.*?<\/nav>/s)?.[0] ?? ''
      expect(linksIn(menu)).toEqual(guide.map(([step]) => step))
      expect(menu.match(/href="([^"]*)" aria-current="page"/)?.[1]).toBe(path)
      expect(menu.match(/aria-current/g)).toHaveLength(1)
      expect(menu.split('Choose a way in')).toHaveLength(2)
    }
    const last = linksIn(mainOf((await page(deploying)).html))
    for (const path of [
      '/features/next-js-front-ends',
      '/features/from-staging-to-live',
      '/documentation',
    ])
      expect(last).toContain(path)
    const other = (await page('/documentation/configuration')).html
    expect(other).not.toContain('aria-label="Steps"')
    expect(other).not.toMatch(/rel="(prev|next)"/)
    expect((await page('/es/primeros-pasos/un-sitio-nuevo')).html).toContain('Paso siguiente')
  })

  test('its page about the source links to it, and to every command the repository has', async () => {
    const scripts = JSON.parse(readFileSync(join(SITE, '..', '..', 'package.json'), 'utf8'))
      .scripts as Record<string, string>
    for (const [from, path] of [
      ['/getting-started', '/getting-started/start-from-source'],
      ['/es/primeros-pasos', '/es/primeros-pasos/empezar-desde-el-codigo-fuente'],
    ] as const) {
      expect((await page(from)).html).toContain(`href="${path}"`)
      const { status, html } = await page(path)
      expect(status).toBe(200)
      expect(html).toContain('href="https://github.com/kineco-au/crombolo-cms"')
      expect(html).not.toContain('git clone')
      const named = [...html.matchAll(/bun run ([a-z:]+)/g)].map((m) => m[1] as string)
      expect(named.length).toBeGreaterThan(4)
      for (const name of named) expect(scripts[name], name).toBeDefined()
      // Each in Docker, by a service the repository has.
      const compose = readFileSync(join(SITE, '..', '..', 'compose.yaml'), 'utf8')
      for (const [, service] of html.matchAll(/(?<=docker compose [^<]*)\b(cms[a-z-]*)/g))
        expect(compose).toContain(`\n  ${service}:`)
      for (const [command] of html.matchAll(/<code>[^<]*bun run [^<]*/g))
        for (const line of command.replace('<code>', '').split('\n'))
          expect(line).toStartWith('docker compose run')
    }
  })

  test('it hides how to connect to Postgres in a section after the Bun command', async () => {
    for (const [path, title] of [
      ['/getting-started', 'Optional: configure Postgres connection'],
      ['/es/primeros-pasos', 'Opcional: configura la conexión con Postgres'],
    ] as const) {
      const { html } = await page(path)
      const at = html.indexOf(`>${title}</summary>`)
      expect(at).toBeGreaterThan(html.indexOf('https://bun.sh/install'))
      expect(at).toBeLessThan(html.indexOf('WSL'))
      expect(html.indexOf('CROMBOLO_POSTGRES_URL')).toBeGreaterThan(at)
    }
  })

  test('its getting started page lists the folders every new site has', async () => {
    for (const path of ['/getting-started', '/es/primeros-pasos']) {
      const { html } = await page(path)
      const listed: string[] = []
      let under = ''
      for (const [, indent, name] of html.matchAll(/^(│ {3})?[├└]── (\S+)/gm)) {
        if (!indent) under = name as string
        listed.push(indent ? `${under}${name}` : (name as string))
      }
      // What is in its sections is not in its body too.
      expect(html.split('Windows')).toHaveLength(2)
      expect(listed).toEqual(expect.arrayContaining(SITE_FOLDERS.map((folder) => `${folder}/`)))
      const made = [...scaffoldFiles().map((file) => file.path), 'AGENTS.md']
      for (const entry of listed)
        expect(
          made.some((m) => (entry.endsWith('/') ? m.startsWith(entry) : m === entry)),
          entry,
        ).toBe(true)
    }
  })

  test('its page about templates lists them in an expandable section', async () => {
    const { html } = await page('/getting-started/use-a-template')
    expect(html).toContain('>Available templates</summary>')
    expect(html).toContain('<code>demo/harbourstone</code>')
    const spanish = await page('/es/primeros-pasos/usar-una-plantilla')
    expect(spanish.html).toContain('>Plantillas disponibles</summary>')
    expect(mainOf((await page('/getting-started/a-fresh-site')).html)).not.toContain('<details')
  })

  test('its banner, from the site settings, is on every page in its language', async () => {
    for (const path of ['/', '/documentation', '/contact'])
      expect((await page(path)).html).toContain('This is a demonstration site built with Crombolo')
    expect((await page('/es')).html).toContain('Este es un sitio de demostración creado')
  })

  test('its documentation lists every command, each linked to its entry', async () => {
    const pages = cliReferencePages(await buildManifest())
    const root = await page('/documentation')
    expect(root.html).toContain('href="/documentation/command-line"')
    expect(root.html).toContain('href="/documentation/configuration"')
    for (const [path, html] of [
      ['/documentation', root.html],
      ['/es/documentacion', (await page('/es/documentacion')).html],
    ] as const)
      for (const link of linksIn(mainOf(html)).filter((href) => href.startsWith('/'))) {
        const [target, anchor] = link.split('#') as [string, string?]
        const there = await page(target)
        expect(there.status, `${path}: ${link}`).toBe(200)
        if (anchor) expect(there.html, link).toContain(`id="${anchor}"`)
      }
    const { status, html } = await page('/documentation/command-line')
    expect(status).toBe(200)
    for (const { slug, commands } of pages) {
      const area = await page(`/documentation/command-line/${slug}`)
      expect(area.status, slug).toBe(200)
      for (const name of commands) {
        const anchor = commandAnchor(name)
        expect(html).toContain(`href="/documentation/command-line/${slug}#${anchor}"`)
        expect(area.html).toContain(`id="${anchor}"`)
      }
    }
    expect(html).toContain('id="codes"')
    expect((await page('/about')).status).toBe(404)
    const spanish = await page('/es/documentacion')
    expect(spanish.html).toContain('href="/es/documentacion/linea-de-comandos"')
    expect(spanish.html).toContain('href="/es/documentacion/configuracion"')
    const line = await page('/es/documentacion/linea-de-comandos')
    expect(line.html).toContain('Todos los comandos de Crombolo')
    expect(line.html).toContain(
      'href="/es/documentacion/linea-de-comandos/content#content-publish"',
    )
    expect((await page('/es/documentacion/linea-de-comandos/content')).status).toBe(200)
  })

  test('its documentation lists the guides and the templates, and every link in them arrives', async () => {
    for (const [base, guides, templates, walkthroughs] of [
      ['/documentation', 'guides', 'templates', '/walkthroughs'],
      ['/es/documentacion', 'guias', 'plantillas', '/es/tutoriales'],
    ] as const) {
      const index = mainOf((await page(base)).html)
      const heads = [...index.matchAll(/<h2[^>]*><a href="([^"]*)"/g)].map((m) => m[1])
      expect(heads.slice(1, 4)).toEqual([walkthroughs, `${base}/${guides}`, `${base}/${templates}`])
      expect(heads).toHaveLength(6)
      for (const [section, pages] of [
        [guides, 14],
        [templates, templateInfos().length],
      ] as const) {
        const below = linksIn(index).filter((href) => href.startsWith(`${base}/${section}/`))
        expect([section, below.length]).toEqual([section, pages])
        for (const path of [`${base}/${section}`, ...below]) {
          const { status, html } = await page(path)
          expect([path, status]).toEqual([path, 200])
          for (const href of linksIn(mainOf(html)).filter((h) => h.startsWith('/'))) {
            const [target, id] = href.split('#')
            const found = await page(target as string)
            expect([path, href, found.status]).toEqual([path, href, 200])
            if (id)
              expect([path, href, found.html.includes(`id="${id}"`)]).toEqual([path, href, true])
          }
        }
      }
    }
  }, 60_000)

  test('a guide lists its headings, where to suggest a change, and the guides either side', async () => {
    const { html } = await page('/documentation/guides/forms')
    expect(html).toContain('aria-label="On this page"')
    expect(linksIn(html)).toContain('#conditions')
    expect(html).toContain('/edit/main/sites/crombolo-demo/docs/guides/forms.md')
    expect(rel(html, 'prev')).toBe('/documentation/guides/content-files')
    expect(rel(html, 'next')).toBe('/documentation/guides/server-code')
    const spanish = (await page('/es/documentacion/guias/forms')).html
    for (const words of ['Formularios', 'En esta página', 'Sugerir un cambio en esta página'])
      expect(spanish).toContain(words)
    // Story 753: it has Spanish of its own; a guide that has none is in English there.
    expect(linksIn(spanish)).toContain('#condiciones')
    expect(spanish).toContain('bunx crombolo forms new tableBookings')
    expect((await page('/es/documentacion/guias/remotes')).html).toContain('Sitios remotos')
    const list = mainOf((await page('/es/documentacion/guias')).html)
    expect(list).toContain('Describe los datos de un formulario')
    expect((await page('/documentation/configuration')).html).not.toContain('On this page')
  })

  test('its walkthroughs are listed for developers, and each opens with the site it needs', async () => {
    const SETUPS = ['your-first-site', 'harbourstone', 'harbourstone-with-nextjs']
    for (const [list, first, words] of [
      ['/walkthroughs', 'Your first site', 'Set this site up first:'],
      ['/es/tutoriales', 'Tu primer sitio', 'Antes, prepara este sitio:'],
    ] as const) {
      const { status, html } = await page(list)
      expect([list, status]).toEqual([list, 200])
      const topics = linksIn(mainOf(html)).filter((href) => href.startsWith(`${list}/`))
      expect(topics).toHaveLength(50)
      for (const path of topics) {
        const topic = await page(path)
        expect([path, topic.status]).toEqual([path, 200])
        const setsUp = SETUPS.some((slug) => path.endsWith(`/${slug}`))
        expect([path, topic.html.includes(words)]).toEqual([path, !setsUp])
        // Without scripts, every step is on the page.
        expect([path, /<h3 id="/.test(topic.html)]).toEqual([path, true])
        for (const href of linksIn(mainOf(topic.html)).filter((h) => h.startsWith('/')))
          expect([path, href, (await page(href.split('#')[0] as string)).status]).toEqual([
            path,
            href,
            200,
          ])
      }
      expect(mainOf((await page(`${list}/webhooks`)).html)).toContain(first)
    }
    for (const path of ['/', '/documentation', '/getting-started'])
      expect(linksIn((await page(path)).html)).toContain('/walkthroughs')
  }, 60_000)

  test('its walkthroughs are in two groups, by the way each is done (story 737)', async () => {
    for (const [list, developers, office] of [
      ['/walkthroughs', 'For developers', 'In the back office'],
      ['/es/tutoriales', 'Para desarrolladores', 'En el panel'],
    ] as const) {
      const main = mainOf((await page(list)).html)
      expect([...main.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1])).toEqual([
        developers,
        office,
      ])
      const under = (part = '') => linksIn(part).filter((href) => href.startsWith(`${list}/`))
      const [byCommand, byHand] = main.slice(main.indexOf(`>${developers}<`)).split(`>${office}<`)
      expect(under(byCommand)).toHaveLength(34)
      expect(under(byCommand).filter((href) => href.endsWith('-in-the-back-office'))).toEqual([])
      expect(under(byHand)).toHaveLength(16)
      expect(under(byHand).every((href) => href.endsWith('-in-the-back-office'))).toBe(true)
    }
  })

  test('each of a pair of walkthroughs links to the other (story 737)', async () => {
    for (const [list, toOffice, toCommand] of [
      ['/walkthroughs', 'Prefer the back office?', 'Prefer the command line?'],
      ['/es/tutoriales', '¿Prefieres el panel?', '¿Prefieres la línea de comandos?'],
    ] as const) {
      const halves = linksIn(mainOf((await page(list)).html)).filter(
        // A page's history and its times, and asking for a publish, are for the back office alone.
        (href) =>
          href.endsWith('-in-the-back-office') &&
          href !== `${list}/go-back-and-plan-ahead-in-the-back-office` &&
          href !== `${list}/request-to-publish-in-the-back-office`,
      )
      expect(halves).toHaveLength(14)
      for (const office of halves) {
        const command = office.replace('-in-the-back-office', '')
        const there = mainOf((await page(command)).html)
        expect([command, there.includes(toOffice), linksIn(there).includes(office)]).toEqual([
          command,
          true,
          true,
        ])
        const back = mainOf((await page(office)).html)
        expect([office, back.includes(toCommand), linksIn(back).includes(command)]).toEqual([
          office,
          true,
          true,
        ])
      }
      expect(mainOf((await page(`${list}/ship-the-site`)).html)).not.toContain(toOffice)
    }
  }, 60_000)

  test('a Spanish walkthrough is in Spanish, its commands as they are (story 737)', async () => {
    const { html } = await page('/es/tutoriales/work-in-a-workspace')
    const main = mainOf(html)
    for (const words of ['Mantente al día con Main', 'Verás']) expect(main).toContain(words)
    // The words the steps are shown with once the view mounts.
    for (const words of ['paso {n} de {of}', 'Copiar']) expect(html).toContain(words)
    for (const words of ["You'll see", 'You&#39;ll see', 'Keep up with Main', 'step {n} of'])
      expect(main).not.toContain(words)
    expect(main).toContain('workspace open &quot;Visit us&quot;')
  })

  test('its walkthroughs are grouped by the site they start from (story 613)', async () => {
    for (const [list, headings] of [
      ['/walkthroughs', ['Set up a site', 'Building on Riverside Bakery']],
      ['/es/tutoriales', ['Prepara un sitio', 'A partir de Riverside Bakery']],
    ] as const) {
      const main = mainOf((await page(list)).html)
      const found = [...main.matchAll(/<h3[^>]*>([^<]*)<\/h3>/g)].map((m) => m[1])
      expect(found.slice(0, 2)).toEqual([...headings])
      const [setups, rest] = main.split(headings[1])
      expect(linksIn(setups ?? '')).toContain(`${list}/your-first-site`)
      expect(linksIn(rest ?? '')).not.toContain(`${list}/your-first-site`)
      // Story 688: one that starts from another is listed under the site that one builds on.
      expect(linksIn(rest ?? '')).toContain(`${list}/review-and-approve`)
    }
  })

  test('a walkthrough that builds on another opens with that one (story 688)', async () => {
    const walk = mainOf((await page('/walkthroughs/review-and-approve')).html)
    expect(walk).toContain('Set this site up first:')
    expect(linksIn(walk)).toContain('/walkthroughs/send-for-approval')
    expect(linksIn(walk)).not.toContain('/walkthroughs/your-first-site')
    expect((await page('/walkthroughs/editors-and-approvals')).status).toBe(404)
  })

  test('a feature links to the walkthroughs that set it up, both ways, and back (story 613)', async () => {
    const feature = mainOf((await page('/features/webhooks')).html)
    expect(linksIn(feature)).toContain('/walkthroughs/webhooks')
    expect(linksIn(feature)).toContain('/walkthroughs/webhooks-in-the-back-office')
    const walk = mainOf((await page('/walkthroughs/webhooks')).html)
    expect(walk).toContain('What this sets up:')
    expect(linksIn(walk)).toContain('/features/webhooks')
    expect(linksIn(mainOf((await page('/features/history')).html))).not.toContain(
      '/walkthroughs/webhooks',
    )
  })

  test('every address the product site had still opens a page (story 614)', async () => {
    const guides = readdirSync(join(SITE, 'docs', 'guides'))
      .filter((f) => f.endsWith('.md'))
      .map((f) => f.replace('.md', ''))
    const manifest = await buildManifest()
    const old = [
      '/developers/',
      '/developers/command-line/',
      '/docs/',
      '/docs/search/',
      '/docs/getting-started/',
      '/docs/getting-started/from-the-command-line/',
      '/docs/getting-started/templates/',
      ...templateInfos().map(
        (t) => `/docs/getting-started/templates/${t.id.replaceAll('/', '-')}/`,
      ),
      '/docs/guides/',
      ...guides.map((guide) => `/docs/guides/${guide}/`),
      '/docs/reference/',
      '/docs/reference/configuration/',
      '/docs/reference/exit-codes/',
      '/docs/reference/command-line/',
      ...cliReferencePages(manifest).map((p) => `/docs/reference/command-line/${p.slug}/`),
    ]
    expect(old).toHaveLength(42)
    for (const path of old) {
      const response = await h.server.fetch(new Request(`${ORIGIN}${path}`))
      expect([path, response.status]).toEqual([path, 200])
    }
  }, 60_000)

  test('its search can keep to the documentation', async () => {
    const found = async (path: string) =>
      [...mainOf((await page(path)).html).matchAll(/<h2[^>]*>\s*<a [^>]*href="([^"]*)"/g)].map(
        (m) => m[1] as string,
      )
    const all = await found('/search?q=workspace')
    const docs = await found('/search?q=workspace&in=docs')
    expect(all.some((href) => href.startsWith('/features/'))).toBe(true)
    expect(docs.length).toBeGreaterThan(0)
    expect(docs.filter((h) => !/^\/(documentation|getting-started|walkthroughs)/.test(h))).toEqual(
      [],
    )
  })

  test('its configuration page lists every setting once, the common ones first', async () => {
    for (const path of ['/documentation/configuration', '/es/documentacion/configuracion']) {
      const { status, html } = await page(path)
      expect(status).toBe(200)
      const others = html.indexOf('id="others"')
      const common = new Set(COMMON_SETTINGS.flatMap((group) => group.settings))
      for (const { env } of SETTINGS) {
        const at = html.split(`<tr><td><code>${env}</code>`)
        expect(at.length, env).toBe(2)
        expect((at[0] as string).length < others, env).toBe(common.has(env))
      }
    }
  })

  test('its features filter by role and are grouped by stage, with a page for each', async () => {
    const editing = '/features/workspaces'
    const running = '/features/from-staging-to-live'
    const listed = async (query: string) => mainOf((await page(`/features${query}`)).html)
    const all = await listed('')
    for (const part of [editing, running, 'Work together</h3>', 'Run</h3>'])
      expect(all).toContain(part)
    const editors = await listed('?role=editors')
    expect(linksIn(editors)).toContain(editing)
    expect(linksIn(editors)).not.toContain(running)
    const developers = await listed('?role=developers')
    expect(linksIn(developers)).toContain(running)
    expect(linksIn(developers)).not.toContain(editing)
    expect(linksIn(await listed('?role=nonsense'))).toEqual(
      expect.arrayContaining([editing, running]),
    )
    const one = await page('/features/search')
    expect(one.status).toBe(200)
    expect(one.html).toContain('Site search works over published pages')
  })

  test('it sells approvals per workspace, with a picture of each, in both languages (story 694)', async () => {
    const home = mainOf((await page('/')).html)
    expect(home).toContain('the right people approve each change before it goes live')
    for (const [path, words, picture] of [
      [
        '/features/publishing-and-approvals',
        'send them for approval as one piece of work',
        'approvals-inbox',
      ],
      [
        '/features/approval-workflows',
        'Managers see every piece of work in progress',
        'workflow-stages',
      ],
      ['/es/funciones/publicacion-y-aprobaciones', 'como un solo trabajo', 'approvals-inbox'],
      [
        '/es/funciones/flujos-de-aprobacion',
        'Los responsables ven cada trabajo en curso',
        'workflow-stages',
      ],
      [
        '/features/forms-and-workflows',
        'give each change the right reviewers',
        'workflow-in-progress',
      ],
      ['/features/history', 'Roll it back in your workspace', 'covered-prompt'],
      ['/features/the-inbox', 'work to approve, form entries to check', 'inbox'],
      ['/for-editors', 'Sign-off that works the way your team does', 'workflow-stages'],
      ['/for-editors', 'Review a whole piece of work at once', 'approvals-inbox'],
      ['/for-editors', 'Always know where things stand', 'workflow-in-progress'],
      ['/for-editors', 'Once the last person approves', 'publish-options'],
      ['/es/para-editores', 'Ten siempre claro en qué punto está todo', 'workflow-in-progress'],
    ] as const) {
      const { status, html } = await page(path)
      expect(status, path).toBe(200)
      expect(mainOf(html), path).toContain(words)
      expect(mainOf(html), path).toMatch(new RegExp(`<img[^>]*src="[^"]*${picture}`))
    }
    const listed = linksIn(mainOf((await page('/features?role=editors')).html))
    const at = (path: string) => listed.indexOf(path)
    expect(at('/features/approval-workflows')).toBe(at('/features/publishing-and-approvals') + 1)
  })

  test('Next leads from the first feature of each path to its end, in both languages', async () => {
    for (const [first, length, end, start, language] of [
      ['/features/blocks', 16, '/contact', '/for-editors', 'en'],
      ['/features/next-js-front-ends', 8, '/documentation', '/for-developers', 'en'],
      ['/es/funciones/bloques', 16, '/es/contacto', '/es/para-editores', 'es'],
      [
        '/es/funciones/sitios-con-next-js',
        8,
        '/es/documentacion',
        '/es/para-desarrolladores',
        'es',
      ],
    ] as const) {
      const path: string[] = []
      let before: string = start
      let at: string | undefined = first
      while (at && at !== end && path.length < 30) {
        path.push(at)
        const { status, html } = await page(at)
        const main = mainOf(html)
        expect(status, at).toBe(200)
        expect(rel(main, 'prev'), at).toBe(before)
        expect(main.match(/aria-current="page"/g), at).toHaveLength(1)
        expect(main, at).toContain(`href="${at}" aria-current="page"`)
        if (language === 'es')
          for (const link of [...linksIn(main), ...linksIn(html.slice(html.indexOf('</main>')))])
            expect(link, at).toMatch(/^(\/es(\/|$|#)|https:)/)
        before = at
        at = rel(main, 'next')
      }
      expect(at).toBe(end)
      expect(new Set(path).size).toBe(length)
    }
  })

  test('no page it leads readers through is a dead end', async () => {
    const below = async (list: string) =>
      linksIn(mainOf((await page(list)).html)).filter((href) => href.startsWith(`${list}/`))
    const lists = {
      '/features': await below('/features'),
      '/blog': await below('/blog'),
      '/getting-started': await below('/getting-started'),
    }
    lists['/blog'].push(
      ...linksIn(mainOf((await page('/blog?page=2')).html)).filter((href) =>
        href.startsWith('/blog/'),
      ),
    )
    expect(new Set(lists['/blog']).size).toBe(8)
    for (const [list, paths] of [
      ...Object.entries(lists),
      ['', ['/', '/for-editors', '/for-developers']],
    ] as Array<[string, string[]]>)
      for (const path of new Set(paths)) {
        const onward = linksIn(mainOf((await page(path)).html)).filter(
          (href) => href.startsWith('/') && href !== path && href.split('?')[0] !== list,
        )
        expect(onward.length, path).toBeGreaterThan(0)
      }
  })

  test('every picture on its pages is described, and none by its file name', async () => {
    const features = linksIn(mainOf((await page('/features')).html)).filter((href) =>
      href.startsWith('/features/'),
    )
    expect(new Set(features).size).toBe(24)
    for (const path of ['/', '/for-editors', '/for-developers', '/shopify', ...new Set(features)]) {
      const main = mainOf((await page(path)).html)
      const alts = [...main.matchAll(/<img [^>]*alt="([^"]*)"/g)].map((m) => m[1] as string)
      // Server code has none (story 773).
      if (path !== '/features/server-code') expect(alts.length, path).toBeGreaterThan(0)
      for (const alt of alts) expect(alt, path).not.toMatch(/\.(jpg|png|svg)$|^[a-z]+(-[a-z]+)+$/)
    }
  })

  test('its blog pages four at a time, newest first', async () => {
    const first = await page('/blog')
    expect(first.html.indexOf('When two people change the same page')).toBeGreaterThan(-1)
    expect(first.html.indexOf('When two people change the same page')).toBeLessThan(
      first.html.indexOf('From staging to live, one change at a time'),
    )
    expect(first.html).not.toContain('A workspace for every piece of work')
    expect(first.html).toContain('href="/blog?page=2"')
    const second = await page('/blog?page=2')
    expect(second.html).toContain('A workspace for every piece of work')
    expect(second.html).not.toContain('When two people change the same page')
  })

  test('its blog filters by tag, and each post names its author and tags', async () => {
    const tagged = await page('/blog?tag=forms')
    expect(tagged.html).toContain('Forms, and the answers they collect')
    expect(tagged.html).not.toContain('Rehearse your upgrades')
    const post = await page('/blog/rehearse-your-upgrades')
    expect(post.status).toBe(200)
    expect(post.html).toContain('Tomás Vidal')
    expect(post.html).toContain('August 5, 2026')
    expect(post.html).toContain('href="/blog?tag=operations"')
  })

  test('its search finds pages', async () => {
    const { html } = await page('/search?q=staging')
    expect(html).toContain('href="/features/from-staging-to-live"')
  })

  test('its contact page draws the form an editor picked, with their words and no address', async () => {
    const { status, html } = await page('/contact')
    expect(status).toBe(200)
    const main = mainOf(html)
    expect(main).toContain('>How can we help?</h2>')
    expect(main).not.toContain('Come say Hi')
    expect(main).toContain('data-form="contact"')
    expect(main).toContain('>Send message</button>')
    // Handed to the form for its action, and not for a visitor to read.
    expect(html).not.toContain('enquiries@example.com')
  })

  test('its thank-you is the dictionary’s, where an editor left it empty', async () => {
    const { html } = await page('/contact')
    // The form takes what is sent back within three seconds of being drawn for spam, and says the same.
    const response = await sendContact(html, MESSAGE, {})
    expect([response.status, response.headers.get('location')]).toEqual([303, '/contact'])
    const cookie = response.headers.get('set-cookie')?.split(';')[0] ?? ''
    const sent = await h.server.fetch(new Request(`${ORIGIN}/contact`, { headers: { cookie } }))
    expect(mainOf(await sent.text())).toContain(
      'Thanks. Your message is in the back office, in the Inbox.',
    )
  })
})

describe('the Crombolo demo, in Spanish at /es', () => {
  test('its home page is the same page, translated, with links that stay in Spanish', async () => {
    const { status, html } = await page('/es')
    expect(status).toBe(200)
    expect(html).toContain('<html lang="es-ES"')
    expect(html).toContain('Crombolo: el CMS de código abierto para la era de los agentes')
    expect(html).not.toContain('the open source CMS for the agentic era')
    expect(html).toContain('href="/es/para-editores"')
  })

  test('its menu, dictionary and site settings are translated', async () => {
    const { html } = await page('/es/documentacion')
    expect(html).toContain('>Funciones</a>')
    expect(html).toContain('>Contacto</a>')
    expect(html).toContain('placeholder="Buscar"')
    expect(html).toContain('aria-label="GitHub"')
    expect(html).toContain('Ven a saludarnos')
  })

  test('its roles, stages, people and dates are translated', async () => {
    const features = mainOf((await page('/es/funciones?role=developers')).html)
    expect(features).toContain('>Para desarrolladores</a>')
    expect(features).toContain('Mantener en marcha</h3>')
    expect(features).toContain('Búsqueda')
    expect(features).not.toContain('Bloques')
    const post = await page('/es/blog/ensaya-tus-actualizaciones')
    expect(post.status).toBe(200)
    expect(post.html).toContain('5 de agosto de 2026')
  })

  test('its search stays in Spanish', async () => {
    const { html } = await page('/es/buscar?q=pruebas')
    expect(html).toContain('/es/funciones/de-pruebas-a-produccion')
    expect(html).not.toContain('href="/features/from-staging-to-live"')
  })

  test('its contact page draws the Spanish form, its button the dictionary’s', async () => {
    const { html } = await page('/es/contacto')
    expect(mainOf(html)).toContain('>¿En qué podemos ayudarte?</h2>')
    expect(html).toContain('>Enviar mensaje</button>')
    expect(html).toContain('Correo electrónico')
    expect(html).not.toContain('Send message')
    expect(html).not.toContain('#contact')
  })

  test('a refused message says why in Spanish', async () => {
    const { html } = await page('/es/contacto')
    const response = await sendContact(html, {}, { accept: 'application/json' })
    expect(response.status).toBe(422)
    expect(await response.text()).toContain('Necesitamos un nombre para responder')
  })

  test('one contact form takes a message in Spanish, and saves its language and page', async () => {
    const { html } = await page('/es/contacto')
    // The form takes what is sent back within three seconds of being drawn for spam.
    await Bun.sleep(3_100)
    const response = await sendContact(html, MESSAGE, {})
    expect(response.status).toBe(303)
    const cookie = response.headers.get('set-cookie')?.split(';')[0] ?? ''
    const sent = await h.server.fetch(new Request(`${ORIGIN}/es/contacto`, { headers: { cookie } }))
    expect(mainOf(await sent.text())).toContain(
      'Gracias. Tu mensaje está en el panel, en la bandeja de entrada.',
    )
    const { items } = await new FormEntryRepository(h.server.db).list({})
    expect(items.map((entry) => [entry.formKey, entry.culture])).toEqual([
      ['5e2c7a10-3f4b-4c6d-9a18-6b7d0e1f2a31', 'es-ES'],
    ])
    expect(items[0]?.pageKey).toBeTruthy()
  })
})

describe('its one contact form', () => {
  const KEY = '5e2c7a10-3f4b-4c6d-9a18-6b7d0e1f2a31'

  test('reaches an app in the language it asks for, and none of the words handed to it', async () => {
    const response = await h.server.fetch(
      new Request(`${ORIGIN}/umbraco/delivery/api/v2/forms/${KEY}`, {
        headers: { 'accept-language': 'es-ES' },
      }),
    )
    const text = await response.text()
    expect(text).toContain('Correo electrónico')
    expect(text).not.toContain('#contact')
    expect(text).not.toContain('enquiries@example.com')
  })

  test('exports its columns as words', async () => {
    const response = await h.call(`/crombolo/crombolo/api/form-entries/forms/${KEY}/csv`)
    const header = (await response.text()).split('\r\n')[0]
    expect(header).toContain('Name')
    expect(header).not.toContain('#contact')
  })

  test('says which languages its entries came in', async () => {
    const list = await h.json<{ languages: string[]; items: Array<{ culture: string }> }>(
      `/crombolo/crombolo/api/form-entries/forms/${KEY}?language=es-ES`,
    )
    expect(list.languages).toEqual(['en-US', 'es-ES'])
    expect(list.items.map((entry) => entry.culture)).toEqual(['es-ES'])
  })

  test('shows what was wrong beside each question and above them, and keeps nothing', async () => {
    const entries = new FormEntryRepository(h.server.db)
    const before = (await entries.list({ includeSpam: true })).items.length
    const { html } = await page('/contact')
    const response = await sendContact(html, { visitorName: 'Ana' }, {})
    const cookie = response.headers.get('set-cookie')?.split(';')[0] ?? ''
    const refused = await h.server.fetch(new Request(`${ORIGIN}/contact`, { headers: { cookie } }))
    const main = mainOf(await refused.text())
    expect(main).toMatch(/<input[^>]*name="visitorName"[^>]*value="Ana"/)
    expect(main).toMatch(
      /<input[^>]*name="visitorEmail"[^>]*aria-invalid="true"[^>]*aria-describedby="form-contact-visitorEmail-error"/,
    )
    expect(main).toMatch(/<p[^>]*id="form-contact-visitorEmail-error"[^>]*role="alert"/)
    const summary = main.slice(main.indexOf('crombolo-form__summary'), main.indexOf('</ul>'))
    expect(summary.match(/<li>/g)).toHaveLength(2)
    expect((await entries.list({ includeSpam: true })).items).toHaveLength(before)
  })

  describe('is e-mailed to the addresses an editor wrote', () => {
    const THANKS = 'Thanks. Your message is in the back office, in the Inbox.'
    /** Sends the page's form, as if drawn with these words, and answers what the visitor sees. */
    const send = async (visitorName: string, recipients: string) => {
      const { html } = await page('/contact')
      const signed = signActionForm(await formSigningSecret(h.server.db), {
        form: 'contact',
        instance: 1,
        at: 1,
        culture: 'en-US',
        values: { recipients },
      })
      const response = await sendContact(
        html.replace(
          new RegExp(`(name="${ACTION_FORM_FIELD}" value=")[^"]+`),
          (_, start) => start + signed,
        ),
        { ...MESSAGE, visitorName },
        {},
      )
      expect(response.status).toBe(303)
      const cookie = response.headers.get('set-cookie')?.split(';')[0] ?? ''
      const sent = await h.server.fetch(new Request(`${ORIGIN}/contact`, { headers: { cookie } }))
      expect(mainOf(await sent.text())).toContain(THANKS)
      await h.server.sends.runDue()
      const { items } = await new FormEntryRepository(h.server.db).list({})
      const names = items.map(
        ({ values }) => values.find(({ fieldAlias }) => fieldAlias === 'visitorName')?.values[0],
      )
      expect(names).toContain(visitorName)
      return mail.inbox.splice(0)
    }

    test('with the visitor to reply to', async () => {
      mail.provider = 'custom'
      try {
        const [message, ...more] = await send('Bea', 'team@example.com, sales@example.com')
        expect(more).toEqual([])
        expect(message).toMatchObject({
          to: [{ email: 'team@example.com' }, { email: 'sales@example.com' }],
          replyTo: { email: 'ana@example.com' },
          subject: 'A message from Bea',
        })
        expect(message?.text).toContain('Message: Hola')
      } finally {
        mail.provider = 'none'
      }
    })

    test('and kept, its sender thanked, where they wrote none', async () => {
      mail.provider = 'custom'
      try {
        expect(await send('Cat', '')).toEqual([])
      } finally {
        mail.provider = 'none'
      }
    })

    test('and kept, its sender thanked, on a site with no e-mail provider', async () => {
      expect(await send('Dee', 'team@example.com')).toEqual([])
    })
  })

  test('a name the dictionary does not have is reported when the bundle is built', async () => {
    const copy = mkdtempSync(join(process.cwd(), 'output', 'crombolo-demo-words-'))
    try {
      for (const part of ['schema', 'components', 'css', 'content', 'package.json', 'site.json'])
        cpSync(join(SITE, part), join(copy, part), { recursive: true })
      const file = join(copy, 'components', 'content-types', 'contactMessage.type.ts')
      writeFileSync(file, readFileSync(file, 'utf8').replace('{#contact.name}', '{#contact.nme}'))
      const built = await buildBundleFromDirectory(copy, { media: false })
      expect(built.problems.join('\n')).toContain('{#contact.nme}')
    } finally {
      rmSync(copy, { recursive: true, force: true })
    }
  }, 60_000)
})

describe('the Crombolo demo, to search engines', () => {
  test('a page names both its languages', async () => {
    const { html } = await page('/features/search')
    expect(html).toContain('hreflang="en-US"')
    expect(html).toContain('hreflang="es-ES"')
    expect(html).toContain('hreflang="x-default"')
    expect(html).toContain('content="Visitors search your pages, with nothing else to run."')
  })

  test('a page describes itself in its own language', async () => {
    const { html } = await page('/es/funciones/busqueda')
    expect(html).toContain(
      'content="Los visitantes buscan en tus páginas, sin nada más que instalar."',
    )
  })

  test('the language switch goes to the same page in the other language', async () => {
    const { html } = await page('/features/search')
    expect(html).toContain('href="/es/funciones/busqueda"')
  })

  test('the sitemap lists both languages', async () => {
    const { html } = await page('/sitemap.xml')
    expect(html).toContain(`${ORIGIN}/features/search`)
    expect(html).toContain(`${ORIGIN}/es/funciones/busqueda`)
    expect(html).not.toContain('settings')
  })
})

describe('the Crombolo demo, as a template', () => {
  const textFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : textFiles(path)
      return /\.(tsx?|css|md|json)$/.test(name) ? [path] : []
    })

  test('names nothing of Umbraco’s events or community', () => {
    // Saying where Crombolo comes from is the one mention the home page makes.
    const banned =
      /codegarden|(?<!inspirado en )umbraco(?!-inspired|UrlName\b|UrlAlias\b)|our\.umbraco|hq\b/i
    // Media types are generated, and their aliases, as umbracoUrlName, are the CMS's own.
    const found = textFiles(SITE)
      .filter((file) => !file.includes('media-types'))
      // Generated: the command line's words, which name the file formats it reads.
      .filter((file) => !file.includes(join('home', 'documentation')))
      // The guides' sources, which the template does not carry.
      .filter((file) => !file.startsWith(join(SITE, 'docs')))
      .filter((file) => banned.test(readFileSync(file, 'utf8')))
      .filter((file) => !file.includes(join('components', 'data-types')))
    expect(found).toEqual([])
  })
})
