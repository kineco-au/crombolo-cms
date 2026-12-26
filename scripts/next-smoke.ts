/**
 * The Next.js front end, end to end on one Next.js major (story 208):
 *
 *   bun run scripts/next-smoke.ts --next 16 [--template next|demo/harbourstone-next]
 *
 * Packs `@crombolo/delivery-client` and `@crombolo/next-integration` as they
 * publish, scaffolds a site with `crombolo init` under `output/` (its CMS
 * runs on the working tree, as the integration suite's sites do), installs the
 * chosen Next.js and the packs into its `web/` alone, starts the CMS and the built app, and checks what they answer. On
 * Next.js 15 the app is moved to that major's caching adapter and middleware
 * file, as docs/delivery-api.md, "A Next.js front end", tells a site to.
 * On the Harbourstone, Chromium checks the visits a stand-in for Plausible is told
 * of (story 626): none before the visitor agrees, then one for the page and one
 * for each page moved to, with `--analytics` or `CROMBOLO_ANALYTICS_BROWSER_CHECKS=1`,
 * which CI sets only when the browser suite runs, and that the shop's filters, the search and the
 * contact form work in the browser (story 712), and the preview window shows the app (story 827). Any `DYNAMIC_SERVER_USAGE` the app logs, and any
 * 500 the browser is answered, fails the run. CI runs it for both majors.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { connect } from '@crombolo/data'
import { chromium } from '@playwright/test'
import {
  previewSigningSecret,
  previewUser,
  signPreviewToken,
} from '../packages/server/src/preview-tokens.ts'
import { previewInApp } from '../tests/browser/app-preview.ts'
import { type PlausibleEvent, servePlausible } from '../tests/browser/plausible.ts'
import { buildPackage, builtPackageManifest } from './built-package.ts'
import { buildDeliveryClient, builtManifest } from './delivery-client.ts'
import { type Manifest, ROOT } from './packages.ts'
import { listSites, stageTemplates } from './sites.ts'

const arg = (name: string, fallback: string) => {
  const at = process.argv.indexOf(name)
  return at > 0 ? (process.argv[at + 1] as string) : fallback
}
const major = arg('--next', '16')
const templateId = arg('--template', 'next')
const NEXT_VERSIONS: Record<string, string> = { '15': '15.5.28', '16': '16.4.6' }
if (!NEXT_VERSIONS[major]) throw new Error(`--next must be 15 or 16, not ${major}`)

mkdirSync(join(ROOT, 'output'), { recursive: true })
const work = mkdtempSync(join(ROOT, 'output', 'next-smoke-'))
const packs = join(work, 'packs')
const site = join(work, 'site')
const web = join(site, 'web')
const children: Array<{ kill(): void }> = []
const failures: string[] = []
const SMOKE_PASSWORD = 'harbour-smoke-admin-1'
/** What the app logged as a page that needs the request rendered as one built ahead. */
const dynamicUsage = { count: 0 }
/** Every address the browser was answered 500 or worse at. */
const serverErrors: string[] = []

function run(command: string[], cwd: string, env: Record<string, string> = {}) {
  const result = Bun.spawnSync(command, {
    cwd,
    env: { ...process.env, ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  })
  if (result.exitCode !== 0)
    throw new Error(`${command.join(' ')} failed in ${cwd}:\n${result.stdout}\n${result.stderr}`)
  return result.stdout.toString()
}

/** Packs a package under the manifest it publishes with, and puts its source manifest back. */
async function pack(
  dir: string,
  build: (dir: string) => Promise<void>,
  manifestFor: (m: Manifest) => Manifest,
) {
  const file = join(dir, 'package.json')
  const source = readFileSync(file, 'utf8')
  try {
    await build(dir)
    writeFileSync(file, `${JSON.stringify(manifestFor(JSON.parse(source) as Manifest), null, 2)}\n`)
    for (const notice of ['NOTICE', 'LICENSE'])
      if (existsSync(join(ROOT, notice))) cpSync(join(ROOT, notice), join(dir, notice))
    run(['bun', 'pm', 'pack', '--destination', packs], dir)
  } finally {
    writeFileSync(file, source)
    rmSync(join(dir, 'dist'), { recursive: true, force: true })
    for (const notice of ['NOTICE', 'LICENSE']) rmSync(join(dir, notice), { force: true })
  }
}

/** The environment a site runs in: none of the test harness's own paths. */
function siteEnv(extra: Record<string, string>): Record<string, string> {
  const env = { ...(process.env as Record<string, string>) }
  for (const name of Object.keys(env)) if (name.startsWith('CROMBOLO_')) delete env[name]
  return { ...env, NEXT_TELEMETRY_DISABLED: '1', ...extra }
}

async function waitFor(url: string, seconds = 90): Promise<void> {
  for (let i = 0; i < seconds * 2; i++) {
    try {
      const response = await fetch(url)
      if (response.status < 500) return
    } catch {}
    await Bun.sleep(500)
  }
  throw new Error(`${url} did not answer within ${seconds}s`)
}

function check(label: string, ok: boolean, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
  if (!ok) failures.push(label)
}

/** Writes a child's output through, counting the times `DYNAMIC_SERVER_USAGE` appears in it. */
async function echoCounting(
  stream: ReadableStream<Uint8Array>,
  to: NodeJS.WriteStream,
  seen: { count: number },
): Promise<void> {
  const decoder = new TextDecoder()
  const marker = 'DYNAMIC_SERVER_USAGE'
  let tail = ''
  for await (const chunk of stream) {
    const text = decoder.decode(chunk, { stream: true })
    to.write(text)
    const searched = tail + text
    seen.count += searched.split(marker).length - 1
    // Kept so a marker split across chunks is found once, and one already counted is not again.
    const last = searched.lastIndexOf(marker)
    tail = searched.slice(Math.max(last + marker.length, searched.length - marker.length + 1))
  }
}

/** A preview token for the administrator, as the back office's Preview button issues one. */
async function previewToken(file: string): Promise<string> {
  const db = await connect({ dialect: 'sqlite', file })
  try {
    const admin = await db.q
      .selectFrom('user_account')
      .select(['id'])
      .where('login', '=', 'admin@crombolo.local')
      .executeTakeFirstOrThrow()
    const editor = await previewUser(db, { id: Number(admin.id) })
    if (!editor) throw new Error('the administrator cannot preview')
    return signPreviewToken(await previewSigningSecret(db), {
      user: editor.id,
      stamp: editor.stamp,
      expires: Date.now() + 10 * 60_000,
    })
  } finally {
    await db.close()
  }
}

/** Until the stand-in has been told of `count` pages; the addresses' paths it was told. */
async function countedPaths(events: PlausibleEvent[], count: number): Promise<string[]> {
  for (let i = 0; i < 40 && events.length < count; i++) await Bun.sleep(250)
  await Bun.sleep(500)
  return events.map((event) => new URL(event.u).pathname)
}

const freePort = () => {
  const server = Bun.serve({ port: 0, fetch: () => new Response() })
  const port = server.port as number
  server.stop(true)
  return port
}

try {
  console.log(`Next.js ${NEXT_VERSIONS[major]}, template ${templateId}, in ${work}`)
  await pack(join(ROOT, 'packages/delivery-client'), buildDeliveryClient, builtManifest)
  await pack(join(ROOT, 'packages/common'), buildPackage, builtPackageManifest)
  await pack(join(ROOT, 'packages/next-integration'), buildPackage, builtPackageManifest)
  const tarball = (prefix: string) =>
    join(packs, readdirSync(packs).find((f) => f.startsWith(prefix)) as string)

  // The CLI's own templates and the distributed sites, staged as packing does.
  const templates = join(work, 'templates')
  cpSync(join(ROOT, 'packages/cli/templates'), templates, { recursive: true })
  stageTemplates(
    templates,
    listSites().filter((s) => s.distribute),
  )
  const cli = join(ROOT, 'packages/cli/bin/crombolo.ts')
  Bun.spawnSync(['mkdir', '-p', site])
  run(
    ['bun', cli, 'init', '--template', templateId, '--name', 'Smoke'],
    site,
    siteEnv({ CROMBOLO_TEMPLATES_DIR: templates }),
  )

  // Installed in web/ alone, from the packs, so nothing comes from the workspace;
  // the site's own `workspaces` would have npm hoist it into the site instead.
  const siteManifest = JSON.parse(readFileSync(join(site, 'package.json'), 'utf8'))
  delete siteManifest.workspaces
  writeFileSync(join(site, 'package.json'), `${JSON.stringify(siteManifest, null, 2)}\n`)
  const manifest = JSON.parse(readFileSync(join(web, 'package.json'), 'utf8'))
  manifest.dependencies['@crombolo/next-integration'] =
    `file:${tarball('crombolo-next-integration')}`
  // Direct as well as overridden: npm satisfies the package's own range from these,
  // where an override alone is not applied to a version the registry lacks.
  manifest.dependencies['@crombolo/common'] = `file:${tarball('crombolo-common')}`
  manifest.dependencies['@crombolo/delivery-client'] = `file:${tarball('crombolo-delivery-client')}`
  manifest.dependencies.next = NEXT_VERSIONS[major]
  manifest.overrides = {
    '@crombolo/delivery-client': `file:${tarball('crombolo-delivery-client')}`,
  }
  writeFileSync(join(web, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  if (major === '15') {
    // Next.js 15 reads next.config.ts through TypeScript's JavaScript API, which TypeScript 7 has not got.
    manifest.devDependencies.typescript = '5.9.3'
    writeFileSync(join(web, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
    const lib = join(web, 'lib/crombolo.ts')
    writeFileSync(
      lib,
      readFileSync(lib, 'utf8').replaceAll('cache-16', 'cache-15').replaceAll('cache16', 'cache15'),
    )
    renameSync(join(web, 'proxy.ts'), join(web, 'middleware.ts'))
    const config = join(web, 'next.config.ts')
    writeFileSync(
      config,
      readFileSync(config, 'utf8')
        .split('\n')
        .filter((line) => !/cacheComponents|partialPrefetching|'use cache'/.test(line))
        .join('\n'),
    )
  }
  // Story 626's checks in Chromium, only when the browser suite runs.
  const harbourstone =
    templateId === 'demo/harbourstone-next' &&
    (process.argv.includes('--analytics') || process.env.CROMBOLO_ANALYTICS_BROWSER_CHECKS === '1')
  const counted: PlausibleEvent[] = []
  let stats = ''
  if (harbourstone) {
    // Visits counted by a stand-in for Plausible, connected as a developer would (story 626).
    const plausibleAt = servePlausible(freePort(), counted)
    children.push({ kill: () => plausibleAt.stop(true) })
    stats = `http://127.0.0.1:${plausibleAt.port}`
    const siteConfig = join(site, 'crombolo.config.ts')
    writeFileSync(
      siteConfig,
      readFileSync(siteConfig, 'utf8').replace(
        'plausible({ key: process.env.PLAUSIBLE_API_KEY })',
        `plausible({ address: ${JSON.stringify(stats)} })`,
      ),
    )
  }
  run(['npm', 'install', '--no-audit', '--no-fund'], web)

  const cmsPort = freePort()
  const appPort = freePort()
  const env = readFileSync(join(web, '.env.local'), 'utf8').replace(
    /CROMBOLO_URL=.*/,
    `CROMBOLO_URL=http://localhost:${cmsPort}`,
  )
  writeFileSync(
    join(web, '.env.local'),
    env.replace(/CROMBOLO_APP_URL=.*/, `CROMBOLO_APP_URL=http://localhost:${appPort}`),
  )
  const secret = /CROMBOLO_REVALIDATE_SECRET=(.*)/.exec(env)?.[1] as string

  const start = JSON.parse(readFileSync(join(site, 'package.json'), 'utf8'))
    .scripts.start.split(' ')
    .slice(1)
  children.push(
    Bun.spawn(['bun', cli, ...start], {
      cwd: site,
      env: siteEnv({
        PORT: String(cmsPort),
        // Another site than the back office's to a browser, as two ports of localhost are not (story 827).
        CROMBOLO_APP_URL: `http://127.0.0.1:${appPort}`,
        // An administrator, whose preview token opens Draft Mode (story 626's checks).
        ...(harbourstone ? { CROMBOLO_ADMIN_PASSWORD: SMOKE_PASSWORD } : {}),
      }),
      stdout: 'inherit',
      stderr: 'inherit',
    }),
  )
  await waitFor(`http://localhost:${cmsPort}/crombolo/delivery/api/v2/route?path=/`)
  if (harbourstone) {
    // Before the build: the app keeps the answer as it keeps the site's other reads.
    run(
      ['bun', cli, 'analytics', 'set', '--value', 'site=harbour.example'],
      site,
      siteEnv({ PORT: String(cmsPort) }),
    )
    let counting = false
    for (let i = 0; i < 120 && !counting; i++) {
      const answer = await fetch(
        `http://localhost:${cmsPort}/crombolo/delivery/api/v2/analytics`,
      ).catch(() => null)
      counting = Boolean(answer?.ok && ((await answer.json()) as { tool: string | null }).tool)
      if (!counting) await Bun.sleep(500)
    }
    check('the site counts visits with the stand-in', counting)
  }

  const next = join(web, 'node_modules/next/dist/bin/next')
  run(['node', next, 'build'], web, siteEnv({}))
  const appServer = Bun.spawn(['node', next, 'start', '--port', String(appPort)], {
    cwd: web,
    env: siteEnv({}),
    stdout: 'pipe',
    stderr: 'pipe',
  })
  children.push(appServer)
  void echoCounting(appServer.stdout, process.stdout, dynamicUsage)
  void echoCounting(appServer.stderr, process.stderr, dynamicUsage)
  const app = `http://localhost:${appPort}`
  await waitFor(`${app}/api/crombolo/preview`)

  const home = await fetch(app)
  const html = await home.text()
  if (templateId === 'next') {
    check('an empty site answers not found at /', home.status === 404, String(home.status))
  } else {
    check(
      'the home page renders',
      home.status === 200 && html.includes('Harbourstone'),
      String(home.status),
    )
    const compare = await fetch(`${app}/compare`)
    check('the comparison page renders', compare.status === 200, String(compare.status))
    // The pages that read the request, and what they ask for in the browser (story 712).
    for (const path of [
      '/shop',
      '/shop?sort=price-ascending',
      '/search?q=haar',
      '/contact',
      '/api/shop?sort=price-ascending',
      '/api/search?q=haar',
      '/api/enquiry-form?path=%2Fcontact',
    ]) {
      const answer = await fetch(`${app}${path}`)
      check(`${path} answers`, answer.status === 200, String(answer.status))
    }
  }
  const missing = await fetch(`${app}/no-such-page-at-all`)
  check('a missing page is a 404', missing.status === 404, String(missing.status))
  check(
    'preview without a token is refused',
    (await fetch(`${app}/api/crombolo/preview?path=/`)).status === 401,
  )
  const revalidate = (header: string) =>
    fetch(`${app}/api/crombolo/revalidate`, {
      method: 'POST',
      headers: { 'x-crombolo-secret': header, 'content-type': 'application/json' },
      body: JSON.stringify({ Id: crypto.randomUUID(), Ancestors: [] }),
    })
  check('revalidation refuses the wrong secret', (await revalidate('wrong')).status === 401)
  check('revalidation takes the right one', (await revalidate(secret)).status === 200)

  if (harbourstone) {
    const browser = await chromium.launch({
      // A container's shared memory is too small for the preview window.
      args: ['--disable-dev-shm-usage'],
    })
    try {
      const page = await browser.newPage()
      const watchErrors = (on: typeof page) =>
        on.on('response', (response) => {
          if (response.status() >= 500) serverErrors.push(`${response.status()} ${response.url()}`)
        })
      watchErrors(page)
      const toTool: string[] = []
      page.on('request', (request) => {
        if (request.url().startsWith(stats)) toTool.push(request.url())
      })
      const heading = (name: string) =>
        page.getByRole('heading', { level: 1, name, exact: true }).waitFor({ timeout: 15_000 })
      // Not networkidle: a prefetch of a page that reads a cookie can stay open, in Draft Mode
      // and on Next.js 15.
      const settled = async (on: typeof page) => {
        await on.waitForLoadState('load')
        await Bun.sleep(1_500)
      }
      const step = async (label: string, body: () => Promise<boolean>) => {
        try {
          check(label, await body())
        } catch (error) {
          const said = error instanceof Error ? error.message : String(error)
          const locator = said.split('\n').find((line) => line.startsWith('Locator:'))
          check(label, false, [said.split('\n')[0], locator].filter(Boolean).join(', '))
        }
      }
      await step('analytics: nothing is fetched or sent before the visitor agrees', async () => {
        await page.goto(app)
        await page.waitForFunction(() => 'crombolo' in window, null, { timeout: 15_000 })
        await page
          .getByRole('navigation', { name: 'Primary' })
          .getByRole('link', { name: 'Bottlings' })
          .click()
        await heading('Bottlings on offer.')
        await settled(page)
        return toTool.length === 0 && counted.length === 0
      })
      await step('analytics: once they agree, the page is counted once', async () => {
        await page.evaluate(() =>
          (
            window as unknown as { crombolo: { analytics: { allow(): void } } }
          ).crombolo.analytics.allow(),
        )
        const paths = await countedPaths(counted, 1)
        return paths.join(' ') === '/bottlings' && counted[0]?.d === 'harbour.example'
      })
      await step('analytics: each page moved to is counted once', async () => {
        await page.getByRole('link', { name: 'Haar', exact: true }).first().click()
        await heading('Haar')
        await countedPaths(counted, 2)
        await page.goBack()
        await heading('Bottlings on offer.')
        const paths = await countedPaths(counted, 3)
        return paths.join(' ') === '/bottlings /bottlings/haar /bottlings'
      })
      await step('analytics: Draft Mode places nothing', async () => {
        const editor = await browser.newPage()
        watchErrors(editor)
        editor.on('request', (request) => {
          if (request.url().startsWith(stats)) toTool.push(request.url())
        })
        const before = toTool.length
        const token = await previewToken(join(site, 'crombolo.sqlite'))
        await editor.goto(
          `${app}/api/crombolo/preview?path=${encodeURIComponent('/about')}&token=${token}`,
        )
        await settled(editor)
        return (
          new URL(editor.url()).pathname === '/about' &&
          (await editor.locator('script[src*="/crombolo/analytics/"]').count()) === 0 &&
          (await editor.evaluate(() => 'crombolo' in window)) === false &&
          toTool.length === before
        )
      })
      await step('a click in the app’s preview opens its field, and a save is drawn', async () => {
        const context = await browser.newContext()
        try {
          const editor = await context.newPage()
          watchErrors(editor)
          await previewInApp(editor, {
            cms: `http://localhost:${cmsPort}`,
            app: `http://127.0.0.1:${appPort}`,
            login: 'admin@crombolo.local',
            password: SMOKE_PASSWORD,
          })
          return true
        } finally {
          await context.close()
        }
      })
      await step('the shop sorts as asked, and the address says so', async () => {
        await page.goto(`${app}/shop`)
        await page
          .getByRole('heading', { level: 2, name: 'Single malts' })
          .waitFor({ timeout: 15_000 })
        await page.getByLabel('Sort').selectOption('price-ascending')
        await page.getByRole('button', { name: 'Show' }).click()
        await page.waitForURL(/[?&]sort=price-ascending/, { timeout: 15_000 })
        await page
          .getByRole('heading', { level: 2, name: 'Single malts' })
          .waitFor({ timeout: 15_000 })
        return (
          (await page.getByLabel('Sort').inputValue()) === 'price-ascending' &&
          (await page.getByRole('main').getByRole('listitem').count()) > 0
        )
      })
      await step('the search finds pages for the words asked', async () => {
        await page.goto(`${app}/search?q=haar`)
        await page.getByText(/match(es)? “haar”/).waitFor({ timeout: 15_000 })
        return (await page.getByRole('link', { name: 'Haar', exact: true }).count()) > 0
      })
      await step('the contact form sends', async () => {
        await page.goto(`${app}/contact`)
        await page.getByLabel('Name', { exact: true }).fill('Smoke Test')
        await page.getByLabel('Email', { exact: true }).fill('visitor@example.com')
        await page.getByLabel('Subject', { exact: true }).selectOption('Something else')
        await page.getByLabel('Message', { exact: true }).fill('A bottle of Haar, please.')
        await page.getByLabel(/happy for Harbourstone/).check()
        // The form refuses an answer quicker than a person could give one.
        await Bun.sleep(3_500)
        await page.getByRole('button', { name: 'Send message' }).click()
        await page.getByText('Received.').waitFor({ timeout: 15_000 })
        return true
      })
    } finally {
      await browser.close()
    }
  }
  await Bun.sleep(500)
  check(
    'no page needing the request was rendered as one built ahead',
    dynamicUsage.count === 0,
    dynamicUsage.count ? `DYNAMIC_SERVER_USAGE ${dynamicUsage.count} time(s)` : '',
  )
  check('the browser was answered no 500', serverErrors.length === 0, serverErrors.join(', '))
} finally {
  for (const child of children) child.kill()
  if (!process.argv.includes('--keep')) rmSync(work, { recursive: true, force: true })
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed on Next.js ${major}.`)
  process.exit(1)
}
console.log(`\nNext.js ${major}: every check passed.`)
