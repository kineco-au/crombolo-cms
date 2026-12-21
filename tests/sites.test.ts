/**
 * The sites in `sites/`: each a private workspace run in place, shipped with the
 * CLI only when it opts in, and staged for that in the layout `init` reads.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { findTemplate, listTemplates, scaffoldFiles } from '@crombolo/cli'
import { siteMediaTypeFiles } from '@crombolo/schema'
import { buildBundleFromDirectory, listComponents, VERSION } from '@crombolo/server'
import { ROOT } from '../scripts/packages.ts'
import {
  findSite,
  listSites,
  runState,
  SITES_DIR,
  SPA_SCRIPTS,
  stageTemplates,
  unstage,
} from '../scripts/sites.ts'

mkdirSync(join(ROOT, 'output'), { recursive: true })
const scratch: string[] = []
const tempDir = () => {
  const dir = mkdtempSync(join(ROOT, 'output', 'sites-'))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const json = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>

describe('the sites', () => {
  const sites = listSites()

  test('are found by their site.json, by id or by directory', () => {
    expect(sites.map((site) => site.id)).toEqual([
      'demo/crombolo',
      'demo/harbourstone',
      'demo/harbourstone-next',
      'demo/harbourstone-spa',
      'demo/plain-signal',
      'starter',
    ])
    expect(findSite('demo/harbourstone')?.dir).toBe(join(SITES_DIR, 'harbourstone'))
    expect(findSite('harbourstone')?.id).toBe('demo/harbourstone')
    expect(findSite('nope')).toBeUndefined()
  })

  test('are workspaces, so running one runs the working tree', () => {
    const root = json(join(ROOT, 'package.json')) as { workspaces: string[] }
    expect(root.workspaces).toContain('sites/*')
  })

  test.each(sites.map((site) => [site.id, site] as const))(
    '%s is a private package that depends on the workspace, and starts from its content files',
    (_, site) => {
      const manifest = json(join(site.dir, 'package.json')) as {
        private?: boolean
        scripts: Record<string, string>
        dependencies: Record<string, string>
      }
      expect(manifest.private).toBe(true)
      for (const [name, range] of Object.entries(manifest.dependencies))
        if (name.startsWith('@crombolo/')) expect(range).toBe('workspace:*')
      // Its content is its files (stories 164, 167), applied once for each change to them.
      expect(manifest.scripts.start).toBe('crombolo start --bundle . --publish')
      expect(existsSync(join(site.dir, 'content', 'pages'))).toBe(true)
    },
  )

  test.each(sites.map((site) => [site.id, site] as const))(
    '%s runs the server bundles its scaffold would wire',
    (_, site) => {
      // The site's own files and the ones `init` would write from its site.json
      // are two copies of one decision; this keeps them the same decision.
      const manifest = json(join(site.dir, 'package.json')) as {
        dependencies: Record<string, string>
      }
      const config = readFileSync(join(site.dir, 'crombolo.config.ts'), 'utf8')
      // Granted by the site's code under `extensions`, with nothing imported (story 310).
      for (const bundle of site.bundles as { package: string; id: string }[]) {
        expect(Object.keys(manifest.dependencies)).toContain(bundle.package)
        expect(config).toContain(`${bundle.id}: { grant: [`)
        expect(config).not.toContain(`from '${bundle.package}'`)
      }
    },
  )

  test('ship only when they opt in', () => {
    expect(sites.filter((site) => site.distribute).map((site) => site.id)).toEqual([
      'demo/crombolo',
      'demo/harbourstone',
      'demo/harbourstone-next',
      'demo/harbourstone-spa',
      'demo/plain-signal',
      'starter',
    ])
  })
})

describe('staging a site as a template', () => {
  test('stages the distributed sites by default, and nothing else', () => {
    const into = tempDir()
    stageTemplates(into)
    expect(listTemplates(into).map((template) => template.id)).toEqual([
      'demo/crombolo',
      'demo/harbourstone',
      'demo/harbourstone-next',
      'demo/harbourstone-spa',
      'demo/plain-signal',
      'starter',
    ])
  }, 20_000)

  test('writes the layout init reads, and leaves the site’s own files behind', () => {
    const into = tempDir()
    const site = findSite('demo/harbourstone')
    if (!site) throw new Error('no harbourstone')
    stageTemplates(into, [site])
    const template = findTemplate('demo/harbourstone', into)
    expect(template?.serverBundles).toEqual([
      {
        package: '@crombolo/simple-redirects',
        id: 'redirects',
        grant: ['redirects.read', 'redirects.write', 'content.read'],
      },
    ])
    const dir = join(into, 'demo', 'harbourstone')
    // The content is its files, content/ among them; there is no bundle (stories 164, 167).
    expect(readdirSync(dir).sort()).toEqual(['CREDITS.md', 'files', 'template.json'])
    expect(readdirSync(join(dir, 'files')).sort()).toEqual([
      'README.md',
      'catalogue.ts',
      'components',
      'content',
      'css',
      'schema',
      'shop.ts',
    ])
  })

  test('the Harbourstone templates sell from their shop; demo/crombolo and the starter have none', () => {
    const into = tempDir()
    const ids = [
      'demo/harbourstone',
      'demo/harbourstone-next',
      'demo/harbourstone-spa',
      'demo/crombolo',
      'starter',
    ] as const
    stageTemplates(
      into,
      ids.map((id) => findSite(id)).filter((site) => site !== undefined),
    )
    for (const id of ids) {
      const template = findTemplate(id, into)
      const files = scaffoldFiles({ template, siteName: 'Shop' })
      const config = files.find((f) => f.path === 'crombolo.config.ts')?.text ?? ''
      const dependencies = (JSON.parse(files.find((f) => f.path === 'package.json')?.text ?? '{}')
        .dependencies ?? {}) as Record<string, string>
      const sells = id.startsWith('demo/harbourstone')
      expect([id, template?.shop, config.includes('commerce: shop()')]).toEqual([id, sells, sells])
      expect([id, config.includes("import { shop } from './shop.ts'")]).toEqual([id, sells])
      expect([id, dependencies['@crombolo/commerce-sample']]).toEqual([
        id,
        sells ? `^${VERSION}` : undefined,
      ])
      expect([id, dependencies['@crombolo/shopify']]).toEqual([
        id,
        sells ? `^${VERSION}` : undefined,
      ])
    }
    // Story 644: the template demo's actions travel with its components; its config lists none.
    const plain = findTemplate('demo/harbourstone', into)
    const actions = join(plain?.dir as string, 'files', 'components', 'actions')
    expect(existsSync(join(actions, 'cart.ts'))).toBe(true)
    expect(existsSync(join(actions, 'bottlings.ts'))).toBe(true)
  })

  test('the Harbourstone front-end templates count visits with Plausible; the others name no tool', () => {
    const into = tempDir()
    const ids = [
      'demo/harbourstone',
      'demo/harbourstone-next',
      'demo/harbourstone-spa',
      'demo/crombolo',
      'starter',
    ] as const
    stageTemplates(
      into,
      ids.map((id) => findSite(id)).filter((site) => site !== undefined),
    )
    for (const id of ids) {
      const template = findTemplate(id, into)
      const config =
        scaffoldFiles({ template, siteName: 'Counted' }).find(
          (f) => f.path === 'crombolo.config.ts',
        )?.text ?? ''
      const counts = id === 'demo/harbourstone-next' || id === 'demo/harbourstone-spa'
      expect([id, template?.plausible]).toEqual([id, counts])
      expect([
        id,
        config.includes("import { plausible } from '@crombolo/plausible'"),
        config.includes(
          'analytics: { tools: [plausible({ key: process.env.PLAUSIBLE_API_KEY })] },',
        ),
      ]).toEqual([id, counts, counts])
    }
  })

  test('a site with a Next.js front end ships its web/, less what is installed, built or secret', () => {
    const into = tempDir()
    const site = findSite('demo/harbourstone-next')
    if (!site) throw new Error('no harbourstone-next')
    stageTemplates(into, [site])
    const template = findTemplate('demo/harbourstone-next', into)
    expect(template?.next).toBe(true)
    const web = join(into, 'demo', 'harbourstone-next', 'files', 'web')
    expect(existsSync(join(web, 'components', 'compare.tsx'))).toBe(true)
    expect(existsSync(join(web, 'app', '[[...slug]]', 'page.tsx'))).toBe(true)
    for (const left of ['node_modules', '.next', '.env.local', 'package.json'])
      expect([left, existsSync(join(web, left))]).toEqual([left, false])
  })

  test("a front end's own dev packages travel in its template, into the web/package.json init writes", () => {
    const into = tempDir()
    for (const id of ['demo/harbourstone-next', 'demo/harbourstone-spa'] as const) {
      const site = findSite(id)
      if (!site) throw new Error(`no ${id}`)
      const own = JSON.parse(readFileSync(join(site.dir, 'web', 'package.json'), 'utf8'))
        .devDependencies as Record<string, string>
      stageTemplates(into, [site])
      const template = findTemplate(id, into)
      // Tailwind's PostCSS plugin and the rest the app builds with, beyond what init writes.
      expect(template?.webDevDependencies['@tailwindcss/postcss']).toBe(own['@tailwindcss/postcss'])
      expect(template?.webDevDependencies.typescript).toBeUndefined()
      const written = scaffoldFiles({ template, siteName: 'Smoke' }).find(
        (file) => file.path === 'web/package.json',
      )
      const dev = JSON.parse(written?.text ?? '{}').devDependencies as Record<string, string>
      for (const [name, range] of Object.entries(template?.webDevDependencies ?? {}))
        expect([name, dev[name]]).toEqual([name, range])
      expect(dev.typescript).toBeDefined()
    }
  })

  test('a single-page app ships its web/ and the scripts beside it, less what is installed or built', () => {
    const into = tempDir()
    const site = findSite('demo/harbourstone-spa')
    if (!site) throw new Error('no harbourstone-spa')
    expect(site.spa).toBe(true)
    expect(site.next).toBe(false)
    stageTemplates(into, [site])
    const template = findTemplate('demo/harbourstone-spa', into)
    expect(template?.spa).toBe(true)
    expect(template?.next).toBe(false)
    const files = join(into, 'demo', 'harbourstone-spa', 'files')
    expect(existsSync(join(files, 'web', 'components', 'app.tsx'))).toBe(true)
    expect(existsSync(join(files, 'web', 'lib', 'cms-types.gen.ts'))).toBe(true)
    for (const script of SPA_SCRIPTS)
      expect([script, existsSync(join(files, script))]).toEqual([script, true])
    for (const left of ['node_modules', '.next', 'out', '.env.local', 'package.json'])
      expect([left, existsSync(join(files, 'web', left))]).toEqual([left, false])
  })

  test('leaves out the media types init writes for itself', () => {
    const into = tempDir()
    const site = findSite('demo/harbourstone')
    if (!site) throw new Error('no harbourstone')
    for (const path of Object.keys(siteMediaTypeFiles()))
      expect([path, existsSync(join(site.dir, path))]).toEqual([path, true])
    stageTemplates(into, [site])
    expect(existsSync(join(into, 'demo', 'harbourstone', 'files', 'schema', 'media-types'))).toBe(
      false,
    )
    // So a scaffold from it still has them, from the CLI rather than the template.
    const paths = scaffoldFiles({ template: findTemplate('demo/harbourstone', into) }).map(
      (file) => file.path,
    )
    for (const path of Object.keys(siteMediaTypeFiles())) expect(paths).toContain(path)
  })

  test('leaves out the live site’s own documentation, and any link to it (story 612)', () => {
    const into = tempDir()
    const site = findSite('demo/crombolo')
    if (!site) throw new Error('no demo/crombolo')
    stageTemplates(into, [site])
    const files = join(into, 'demo', 'crombolo', 'files')
    expect(site.leaveOut.length).toBeGreaterThan(0)
    for (const path of site.leaveOut)
      expect([path, existsSync(join(files, path))]).toEqual([path, false])
    expect(existsSync(join(files, 'content/pages/home/documentation/configuration.ts'))).toBe(true)
    const linked = (readdirSync(join(files, 'content'), { recursive: true }) as string[])
      .filter((name) => name.endsWith('.ts'))
      .filter((name) =>
        /\/(documentation|documentacion)\/(guides|guias|templates|plantillas)\b|\/(walkthroughs|tutoriales)\b/.test(
          readFileSync(join(files, 'content', name), 'utf8'),
        ),
      )
    expect(linked).toEqual([])
    expect(() =>
      stageTemplates(tempDir(), [{ ...site, leaveOut: ['content/pages/gone.ts'] }]),
    ).toThrow(/which is not there/)
  })

  test('refuses to overwrite a template that is already there', () => {
    const into = tempDir()
    mkdirSync(join(into, 'demo', 'harbourstone'), { recursive: true })
    expect(() => stageTemplates(into)).toThrow(/already exists/)
  })

  test('is taken away again, family directory and all, leaving the rest', () => {
    const into = tempDir()
    mkdirSync(join(into, 'basic'))
    const staged = stageTemplates(into, listSites())
    expect(staged).toHaveLength(6)
    unstage(staged, into)
    expect(readdirSync(into)).toEqual(['basic'])
  }, 20_000)
})

describe('the single-page Harbourstone (story 347)', () => {
  const site = findSite('demo/harbourstone-spa')
  const dir = site?.dir as string
  const page = (path: string) => {
    const text = readFileSync(join(dir, 'content', 'pages', path), 'utf8')
    return {
      type: /export default page\((\w+),/.exec(text)?.[1],
      key: /^ {2}key: '([^']+)'/m.exec(text)?.[1],
    }
  }

  test('makes members-only the page its content calls Members, signed in on its Login page', () => {
    const script = readFileSync(join(dir, 'members.ts'), 'utf8')
    const members = page('harbourstone/members.ts')
    const login = page('harbourstone/login.ts')
    expect(login.type).toBe('loginPage')
    expect(script).toContain(`MEMBERS_PAGE = '${members.key}'`)
    expect(script).toContain(`LOGIN_PAGE = '${login.key}'`)
    // The page the CMS sends a member to sign in on, by its address.
    expect(readFileSync(join(dir, 'crombolo.config.ts'), 'utf8')).toContain("loginPage: '/login'")
  })

  test('draws only the login page itself: every other page is sent to the app', () => {
    const aliases = listComponents(join(dir, 'components')).map((c) => c.alias)
    expect(aliases).toContain('shared/appPage')
    expect(aliases).toContain('content-types/loginPage')
    // A type's template is the file of its name, so each other type's hands on to the app's.
    for (const alias of aliases.filter(
      (a) => a.startsWith('content-types/') && a !== 'content-types/loginPage',
    ))
      expect([alias, readFileSync(join(dir, 'components', `${alias}.tsx`), 'utf8')]).toEqual([
        alias,
        expect.stringContaining("export { default } from '../shared/appPage.tsx'"),
      ])
  })

  test('keeps no key in the app, and reads with the delivery client alone', () => {
    const manifest = json(join(dir, 'web', 'package.json')) as {
      dependencies: Record<string, string>
    }
    expect(Object.keys(manifest.dependencies).sort()).toEqual([
      '@crombolo/delivery-client',
      'next',
      'react',
      'react-dom',
    ])
    const sources = readdirSync(join(dir, 'web'), { recursive: true, encoding: 'utf8' }).filter(
      (file) => /\.tsx?$/.test(file) && !/^(node_modules|\.next|out)\//.test(file),
    )
    for (const file of sources) {
      const text = readFileSync(join(dir, 'web', file), 'utf8')
      expect([file, /apiKey|CROMBOLO_DELIVERY_API_KEY/.test(text)]).toEqual([file, false])
    }
  })
})

describe('a site built into a bundle', () => {
  test('carries the plain modules its views import', async () => {
    const site = findSite('demo/crombolo')
    const built = await buildBundleFromDirectory(site?.dir as string, { media: false })
    expect(built.problems).toEqual([])
    const paths = built.files?.map((file) => file.path) ?? []
    expect(paths).toContain('components/shared/paths.ts')
    expect(paths).toContain('components/shared/dates.ts')
  }, 60_000)
})

describe('what a site writes as it runs', () => {
  test('is the database, its backups, media, logs and the view cache', () => {
    const dir = tempDir()
    const names = [
      'crombolo.sqlite',
      'crombolo.sqlite-wal',
      'backups',
      'media',
      'logs',
      '.crombolo',
    ]
    const committed = ['site.json', 'package.json', 'components', 'schema', 'bundles']
    for (const name of [...names, ...committed]) mkdirSync(join(dir, name))
    expect(
      runState(dir)
        .map((path) => path.slice(dir.length + 1))
        .sort(),
    ).toEqual([...names].sort())
  })

  test('is all gitignored, along with the templates staged from it', () => {
    // Read from the file rather than asked of git, which the test image has not got.
    const rules = readFileSync(join(ROOT, '.gitignore'), 'utf8').split('\n')
    for (const rule of [
      '*.sqlite',
      '*.sqlite-*',
      'backups/',
      'sites/*/media/',
      'logs/',
      '.crombolo/',
      'packages/cli/templates/*',
      '!packages/cli/templates/basic/',
    ])
      expect([rule, rules.includes(rule)]).toEqual([rule, true])
  })
})
