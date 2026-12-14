/**
 * The starter templates and what `crombolo init` writes.
 *
 * `tests/integration/new-site.integration.ts` boots a scaffolded site; this
 * holds the shipped templates to the rules a site is held to — valid schema, a
 * view for every template alias, a seed that builds into a bundle (story 164) —
 * so a template that would fail in somebody's terminal fails here first.
 *
 * The sites in `sites/` are checked as templates, staged exactly as packing the
 * CLI stages the distributed ones — every site, so the product site is held to
 * the same rules as the ones that ship.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import {
  findTemplate,
  listTemplates,
  packageNameFor,
  type SiteTemplate,
  scaffoldFiles,
} from '@crombolo/cli'
import { allFormFields, type SchemaForm } from '@crombolo/core'
import { SYSTEM_CONTENT_TYPES } from '@crombolo/data'
import { allProperties, loadSchemaDirectory, validateSchemaSet } from '@crombolo/schema'
import {
  type BundleBuildResult,
  buildBundleFromDirectory,
  listComponents,
  parseWebhookDefinition,
  readSeed,
  VERSION,
} from '@crombolo/server'
import type { BundleNode } from '@crombolo/transfer'
import { SITE_FOLDERS } from '../packages/cli/src/templates.ts'
import { ROOT } from '../scripts/packages.ts'
import { listSites, stageTemplates } from '../scripts/sites.ts'

mkdirSync(join(ROOT, 'output'), { recursive: true })
const STAGED = mkdtempSync(join(ROOT, 'output', 'templates-'))
stageTemplates(STAGED, listSites())
afterAll(() => rmSync(STAGED, { recursive: true, force: true }))

const templates = [...listTemplates(), ...listTemplates(STAGED)]
/** Those that ship files; `next` is the empty site with a front end. */
const withFiles = templates.filter((t) => existsSync(join(t.dir, 'files', 'schema')))
const byId = (id: string): SiteTemplate => {
  const found = findTemplate(id) ?? findTemplate(id, STAGED)
  if (!found) throw new Error(`no template "${id}"`)
  return found
}

/** A template built as `crombolo extension build --template` builds it, once per run. */
const built = new Map<string, Promise<BundleBuildResult>>()
const templateBundle = (template: SiteTemplate): Promise<BundleBuildResult> => {
  const cached = built.get(template.id)
  if (cached) return cached
  const build = buildBundleFromDirectory(join(template.dir, 'files'))
  built.set(template.id, build)
  return build
}

describe('the starter templates', () => {
  test('are basic and next in the CLI itself; the rest are sites staged at pack time', () => {
    expect(listTemplates().map((t) => t.id)).toEqual(['basic', 'next'])
  })

  test('are listed with what they contain, and an unknown one is not invented', () => {
    expect(templates.map((t) => t.id)).toEqual([
      'basic',
      'next',
      'demo/crombolo',
      'demo/harbourstone',
      'demo/harbourstone-next',
      'demo/harbourstone-spa',
      'demo/plain-signal',
      'product/crombolo',
      'starter',
    ])
    for (const template of templates) {
      expect(template.name).not.toBe('')
      expect(template.description).not.toBe('')
    }
    // A family is a directory of templates, so more demos need no code.
    expect(byId('demo/harbourstone').id).toContain('/')
    expect(findTemplate('demo', STAGED)).toBeUndefined()
    expect(findTemplate('nope')).toBeUndefined()
  })

  test.each(withFiles.map((t) => [t.id] as const))('%s has schema a site would accept', (id) => {
    const template = byId(id)
    const loaded = loadSchemaDirectory(join(template.dir, 'files', 'schema'))
    // Every component at any depth, keyed by the path that is its alias —
    // which is what the schema names and what the server scans for.
    const views = new Set(
      listComponents(join(template.dir, 'files', 'components')).map((c) => c.alias),
    )
    const problems = [
      ...loaded.problems,
      ...validateSchemaSet(loaded.set, { componentAliases: views }),
    ]
    expect(problems.map((p) => `${p.file}: ${p.message}`)).toEqual([])

    // No keys in the files: sync derives them from the aliases, the same on
    // every site, and the seed names types by alias (story 161).
    for (const type of [...loaded.set.contentTypes, ...(loaded.set.mediaTypes ?? [])]) {
      expect(type.key, type.alias).toBeUndefined()
      for (const property of allProperties(type))
        expect(property.key, property.alias).toBeUndefined()
    }
    for (const dataType of loaded.set.dataTypes)
      expect(dataType.key, dataType.alias).toBeUndefined()
  })

  test.each(withFiles.map((t) => [t.id] as const))(
    '%s ships a seed that builds into a bundle',
    async (id) => {
      const template = byId(id)
      expect(template.seed).toBe(true)
      const result = await templateBundle(template)
      expect(result.problems).toEqual([])
      const set = result.seed?.set
      expect(set?.nodes.length ?? 0).toBeGreaterThan(0)
      if (!set) return
      // Every type the seed needs is one this template's own files define.
      const aliases = new Set(
        loadSchemaDirectory(join(template.dir, 'files', 'schema')).set.contentTypes.map(
          (t) => t.alias,
        ),
      )
      // The media types every site has, and the content types Crombolo ships (menus among them).
      const seeded = new Set([
        'Image',
        'File',
        'Folder',
        ...SYSTEM_CONTENT_TYPES.map((t) => t.alias),
      ])
      for (const type of set.manifest.dependencies.schema.contentTypes)
        expect(aliases.has(type.alias) || seeded.has(type.alias), type.alias).toBe(true)
      // And nothing it expects to find at the destination, which a new site has not got.
      expect(set.manifest.dependencies.expected).toEqual([])
    },
    60_000,
  )

  test('the demo carries the bytes for every media file its seed names', async () => {
    const result = await templateBundle(byId('demo/harbourstone'))
    const blobs = result.seed?.set?.manifest.blobs ?? []
    expect(blobs.length).toBeGreaterThan(0)
    for (const blob of blobs) {
      // Carried, so a new site gets its images wherever its media lives — a
      // disk, a bucket, a container — rather than only on a local disk.
      expect(blob.included, blob.key).toBe(true)
      expect(result.seed?.blobs.get(blob.key)?.length, blob.key).toBe(blob.size as number)
    }
  }, 60_000)
})

describe('the demo’s form', () => {
  const template = byId('demo/harbourstone')
  const forms = loadSchemaDirectory(join(template.dir, 'files', 'schema')).set.forms ?? []

  test('is a file in the schema directory, like the types beside it', () => {
    expect(forms.map((form) => form.alias)).toEqual(['contactEnquiry'])
    expect(forms[0]?.key).toBeTruthy()
  })

  test('is pointed at by the page that renders it', async () => {
    // A `formPicker` stores a UUID, so a key that matches no file renders
    // nothing at all — silently, and only on the page nobody checked.
    const set = (await templateBundle(template)).seed?.set
    const picked = (set?.nodes ?? []).flatMap((node) =>
      (node.values ?? [])
        .filter((value) => value.editor === 'Crombolo.FormPicker')
        .map((value) => String(value.value)),
    )
    expect(picked).not.toBeEmpty()
    for (const key of picked) expect(forms.map((form) => form.key)).toContain(key)
  })

  test('is reachable from a property the content type declares', () => {
    const types = loadSchemaDirectory(join(template.dir, 'files', 'schema')).set.contentTypes
    const property = types
      .flatMap((type) => allProperties(type))
      .find((candidate) => candidate.alias === 'enquiryForm')
    expect(property?.type).toBe('formPicker')
  })

  test('is rendered by the view, with the submission passed through', () => {
    // Without `submission` a refused submission comes back on a bare page
    // instead of inside the site's own layout, which is the whole point of the
    // prop being on PageProps.
    const view = readFileSync(
      join(template.dir, 'files', 'components', 'content-types', 'contactPage.tsx'),
      'utf8',
    )
    expect(view).toContain('<Form')
    expect(view).toContain('submission={submission}')
  })

  test('collects something, and asks before storing it', () => {
    const form = forms[0]
    expect(form?.storeEntries).toBe(true)
    const fields = allFormFields(form as SchemaForm)
    expect(fields.some((field) => field.type === 'dataConsent' && field.mandatory)).toBe(true)
    // The spam guards, which cost a visitor nothing and need no third party.
    expect(form?.honeypot).toBe(true)
    expect(form?.minimumSubmitSeconds).toBeGreaterThan(0)
  })
})

describe('a Next.js front end (story 208)', () => {
  const at = (files: ReturnType<typeof scaffoldFiles>, path: string) =>
    files.find((f) => f.path === path)

  test('the next template is the empty site with an app in web/, wired to it', () => {
    const files = scaffoldFiles({ template: byId('next'), siteName: 'Acme' })
    const paths = files.map((f) => f.path)
    for (const path of [
      'web/package.json',
      'web/next.config.ts',
      'web/proxy.ts',
      'web/lib/crombolo.ts',
      'web/app/[[...slug]]/page.tsx',
      'web/app/crombolo/not-found/page.tsx',
      'web/app/api/crombolo/revalidate/route.ts',
      'web/app/media/[...path]/route.ts',
      'dev.ts',
      'schema/webhooks/nextRevalidate.ts',
    ])
      expect(paths).toContain(path)
    expect(paths.filter((p) => p.startsWith('content/') && !p.endsWith('/.gitkeep'))).toEqual([])

    const web = JSON.parse(at(files, 'web/package.json')?.text ?? '{}')
    expect(web.name).toBe('acme-web')
    expect(web.dependencies).toMatchObject({
      '@crombolo/next-integration': `^${VERSION}`,
      next: expect.stringMatching(/^\^16\./),
    })
    const site = JSON.parse(at(files, 'package.json')?.text ?? '{}')
    expect(site.workspaces).toEqual(['web'])
    expect(site.scripts.dev).toBe('bun dev.ts')

    const config = at(files, 'crombolo.config.ts')?.text ?? ''
    expect(config).toContain(
      `preview: { url: \`\${APP}/api/crombolo/preview?path={path}&token={token}\` }`,
    )
    expect(config).toContain(`loginRedirectUrls: [\`\${APP}/api/crombolo/callback\`]`)
    expect(config).toContain('seo: { publicUrl: APP }')
  })

  test('the CMS and the app share fresh secrets, and the webhook sends Crombolo’s payload', () => {
    const files = scaffoldFiles({ template: byId('next') })
    const env = at(files, '.env')?.text ?? ''
    const local = at(files, 'web/.env.local')?.text ?? ''
    const value = (text: string, name: string) => new RegExp(`${name}=(.+)`).exec(text)?.[1]
    for (const name of ['CROMBOLO_DELIVERY_API_KEY', 'CROMBOLO_REVALIDATE_SECRET'])
      expect(value(env, name)).toBe(value(local, name) as string)
    expect(value(local, 'CROMBOLO_NEXT_SECRET')?.length).toBeGreaterThanOrEqual(32)
    const again = at(scaffoldFiles({ template: byId('next') }), '.env')?.text ?? ''
    expect(value(again, 'CROMBOLO_REVALIDATE_SECRET')).not.toBe(
      value(env, 'CROMBOLO_REVALIDATE_SECRET'),
    )

    const parsed = parseWebhookDefinition(
      '/site/schema/webhooks/nextRevalidate.ts',
      'schema/webhooks/nextRevalidate.ts',
      at(files, 'schema/webhooks/nextRevalidate.ts')?.text ?? '',
    )
    expect(parsed.problems).toEqual([])
    expect(parsed.webhook).toMatchObject({
      payload: 'crombolo',
      headers: { 'X-Crombolo-Secret': 'env:CROMBOLO_REVALIDATE_SECRET' },
    })
  })

  test('--next adds the app to any template, and without it there is none', () => {
    const withApp = scaffoldFiles({ template: byId('basic'), next: true }).map((f) => f.path)
    expect(withApp).toContain('web/lib/crombolo.ts')
    expect(withApp.some((p) => p.startsWith('components/'))).toBe(true)
    expect(scaffoldFiles({ template: byId('basic') }).some((f) => f.path.startsWith('web/'))).toBe(
      false,
    )
    expect(
      scaffoldFiles({ template: byId('next'), next: false }).some((f) => f.path.startsWith('web/')),
    ).toBe(false)
  })

  test('Harbourstone on Next.js ships its own app, which wins over the skeleton', () => {
    const template = byId('demo/harbourstone-next')
    expect(template.next).toBe(true)
    const files = scaffoldFiles({ template })
    const page = at(files, 'web/app/[[...slug]]/page.tsx')
    expect(page?.copyFrom).toContain(template.dir)
    expect(files.some((f) => f.path.includes('node_modules') || f.path.includes('/.next/'))).toBe(
      false,
    )
  })
})

describe('a single-page app (story 347)', () => {
  const at = (files: ReturnType<typeof scaffoldFiles>, path: string) =>
    files.find((f) => f.path === path)
  const template = byId('demo/harbourstone-spa')

  test('is its own front end: an app in web/ that reads with the delivery client alone', () => {
    expect(template.spa).toBe(true)
    const files = scaffoldFiles({ template, siteName: 'Harbourstone' })
    const web = JSON.parse(at(files, 'web/package.json')?.text ?? '{}')
    expect(web.name).toBe('harbourstone-web')
    expect(web.dependencies).toEqual({
      '@crombolo/delivery-client': `^${VERSION}`,
      next: expect.stringMatching(/^\^16\./),
      react: expect.any(String),
      'react-dom': expect.any(String),
    })
    expect(web.scripts.build).toBe('next build')
    // The Next.js skeleton, its webhook and its secrets are the server-rendered app's.
    const paths = files.map((f) => f.path)
    expect(paths).not.toContain('web/lib/crombolo.ts')
    expect(paths).not.toContain('schema/webhooks/nextRevalidate.ts')
    expect(at(files, '.env')?.text).not.toContain('CROMBOLO_DELIVERY_API_KEY')
    expect(at(files, 'web/.env.local')).toBeUndefined()
    expect(paths).toContain('web/components/app.tsx')
  })

  test('sends preview and sign-in back to the app, and reads with no key', () => {
    const config = at(scaffoldFiles({ template }), 'crombolo.config.ts')?.text ?? ''
    expect(config).toContain("process.env.CROMBOLO_APP_URL ?? 'http://localhost:3001'")
    expect(config).toContain(`preview: { url: \`\${APP}/preview?path={path}&token={token}\` }`)
    expect(config).toContain(`loginRedirectUrls: [\`\${APP}/signed-in\`]`)
    expect(config).toContain(`logoutRedirectUrls: [\`\${APP}/\`]`)
    expect(config).toContain("loginPage: '/login'")
    expect(config).toContain('seo: { publicUrl: APP }')
    expect(config).not.toContain('apiKey')
    expect(config).not.toContain('cors')
  })

  test('starts the CMS and the app together, and ships the scripts the site in sites/ runs', () => {
    const files = scaffoldFiles({ template })
    const site = JSON.parse(at(files, 'package.json')?.text ?? '{}')
    expect(site.workspaces).toEqual(['web'])
    expect(site.scripts).toMatchObject({
      start: 'crombolo start --bundle . --publish',
      dev: 'bun dev.ts',
      members: 'bun members.ts',
      serve: 'bun serve.ts',
    })
    for (const script of ['dev.ts', 'serve.ts', 'members.ts'])
      expect(at(files, script)?.copyFrom).toContain(template.dir)
  })

  test('takes no Next.js skeleton from --next', () => {
    const files = scaffoldFiles({ template, next: true }).map((f) => f.path)
    expect(files).not.toContain('web/proxy.ts')
    expect(files).not.toContain('web/lib/crombolo.ts')
  })
})

describe('a template with islands (story 209)', () => {
  test('depends on React, which its islands run on', () => {
    const template = byId('demo/harbourstone')
    expect(template.dependencies).toMatchObject({ react: '^19.3.1', 'react-dom': '^19.3.1' })
    const manifest = JSON.parse(
      scaffoldFiles({ template }).find((f) => f.path === 'package.json')?.text ?? '{}',
    )
    expect(manifest.dependencies).toMatchObject({ react: '^19.3.1', 'react-dom': '^19.3.1' })
    expect(byId('basic').dependencies).toEqual({})
  })
})

describe('a template that wires a server bundle', () => {
  test('gives it a root of its own and grants it, with nothing in package.json (story 535)', () => {
    const files = scaffoldFiles({ template: byId('demo/harbourstone'), siteName: 'Harbourstone' })
    const manifest = JSON.parse(
      files.find((file) => file.path === 'package.json')?.text as string,
    ) as { dependencies?: Record<string, string>; peerDependencies: Record<string, string> }
    // Only the CMS is a peer: an extension in the site's packages is not started (story 326).
    expect(manifest.peerDependencies).toEqual({ '@crombolo/crombolo': `^${VERSION}` })
    // Its shop's packages are the site's own (story 576); no extension is.
    expect(
      Object.keys(manifest.dependencies ?? {}).filter((n) => n.startsWith('@crombolo/')),
    ).toEqual(['@crombolo/commerce-sample', '@crombolo/shopify'])
    const root = files.find((file) => file.path === 'extensions/redirects/package.json')
    expect(JSON.parse(root?.text as string)).toEqual({
      name: 'redirects-root',
      private: true,
      dependencies: { '@crombolo/simple-redirects': VERSION },
    })

    const config = files.find((file) => file.path === 'crombolo.config.ts')?.text as string
    // Granted by the site's code, with nothing imported (story 310).
    expect(config).not.toContain('@crombolo/simple-redirects')
    expect(config).toContain(
      "redirects: { grant: ['redirects.read', 'redirects.write', 'content.read'] }",
    )
    // The site is still named what was asked for, which a template shipping its
    // own config file would have thrown away.
    expect(config).toContain("siteName: 'Harbourstone'")
  })

  test('leaves the config alone for a template that wires none', () => {
    const config = scaffoldFiles({ template: byId('basic') }).find(
      (file) => file.path === 'crombolo.config.ts',
    )?.text as string
    expect(config).not.toContain('bundles:')
    expect(config).toContain("import { defineConfig } from '@crombolo/crombolo'")
  })

  test('ignores a malformed entry rather than scaffolding a broken import', () => {
    expect(byId('basic').serverBundles).toEqual([])
    expect(byId('demo/harbourstone').serverBundles).toEqual([
      {
        package: '@crombolo/simple-redirects',
        id: 'redirects',
        grant: ['redirects.read', 'redirects.write', 'content.read'],
      },
    ])
  })
})

describe('what init writes', () => {
  test('is a package, a config, a server and a schema directory', () => {
    const paths = scaffoldFiles().map((f) => f.path)
    expect(paths).toContain('package.json')
    expect(paths).toContain('crombolo.config.ts')
    expect(paths).toContain('server.ts')
    expect(paths).toContain('tsconfig.json')
    expect(paths).toContain('schema/schema.ts')
    expect(paths).toContain('.gitignore')
    // A secret key from the start, which seals the key that signs its bundles (story 316).
    expect(scaffoldFiles().find((f) => f.path === '.env')?.text).toMatch(
      /^CROMBOLO_SECRET_KEY=[\w-]{43}$/m,
    )
  })

  test('names the site, and the package after it', () => {
    const files = scaffoldFiles({ siteName: 'Harbourstone Distillery' })
    const manifest = JSON.parse(
      files.find((f) => f.path === 'package.json')?.text ?? '{}',
    ) as Record<string, unknown>
    expect(manifest.name).toBe('harbourstone-distillery')
    expect(files.find((f) => f.path === 'crombolo.config.ts')?.text).toContain(
      "siteName: 'Harbourstone Distillery'",
    )
    // A name npm will take, whatever was typed.
    expect(packageNameFor('  Ardbeg & Co. ')).toBe('ardbeg-co')
    expect(packageNameFor('***')).toBe('my-site')
    // An apostrophe joins its word rather than splitting it, straight or curly.
    expect(packageNameFor("Harbour's Edge")).toBe('harbours-edge')
    expect(packageNameFor('Mac\u2019s')).toBe('macs')
    // A quote in the name must not end the string it is written into.
    expect(
      scaffoldFiles({ siteName: "Mac's" }).find((f) => f.path === 'crombolo.config.ts')?.text,
    ).toContain("siteName: 'Mac\\'s'")
  })

  test('installs every type library its tsconfig names, so a new site type-checks', () => {
    const files = scaffoldFiles()
    const tsconfig = JSON.parse(files.find((f) => f.path === 'tsconfig.json')?.text ?? '{}') as {
      compilerOptions: { types: string[] }
    }
    const manifest = JSON.parse(files.find((f) => f.path === 'package.json')?.text ?? '{}') as {
      devDependencies: Record<string, string>
    }
    expect(manifest.devDependencies).toHaveProperty('typescript')
    for (const types of tsconfig.compilerOptions.types)
      expect(manifest.devDependencies).toHaveProperty([`@types/${types}`])
  })

  test('leaves an app in web/ to its own tsconfig', () => {
    const excluded = (options: Parameters<typeof scaffoldFiles>[0]) =>
      (
        JSON.parse(
          scaffoldFiles(options).find((f) => f.path === 'tsconfig.json')?.text ?? '{}',
        ) as { exclude?: string[] }
      ).exclude
    expect(excluded({ next: true })).toEqual(['node_modules', 'web'])
    expect(excluded({})).toBeUndefined()
  })

  test('a server that boots with the site’s own config, as every site here does', () => {
    const server = scaffoldFiles().find((f) => f.path === 'server.ts')?.text ?? ''
    expect(server).toContain("import config from './crombolo.config.ts'")
    expect(server).toContain('crombolo(config)')
    for (const site of listSites())
      expect(readFileSync(join(site.dir, 'server.ts'), 'utf8')).toBe(server)
  })

  test('adds the Postgres environment only when asked, and gitignores it', () => {
    const files = scaffoldFiles({ siteName: 'Site', postgres: true })
    const env = files.find((f) => f.path === '.env')?.text ?? ''
    expect(env).toContain('CROMBOLO_DB=postgres')
    expect(env).toContain('CROMBOLO_POSTGRES_URL=')
    expect(env).toContain('CROMBOLO_PG_DUMP')
    expect(files.find((f) => f.path === '.gitignore')?.text).toContain('.env')
  })

  test('puts a template’s files where a site keeps them, and wires the import into `start`', () => {
    const template = byId('demo/harbourstone')
    const files = scaffoldFiles({ siteName: 'Harbourstone', template })
    const paths = files.map((f) => f.path)

    expect(paths).toContain('components/content-types/homePage.tsx')
    expect(paths).toContain('components/content-types/homePage.type.ts')
    expect(paths).toContain('css/tailwind.css')
    // The content arrives as the seed, files the new site edits (story 164).
    expect(paths).toContain('content/pages/harbourstone.ts')
    expect(paths.some((p) => p.startsWith('content/library/'))).toBe(true)
    // The images are seed media, not a bundle and not the site's own media/.
    expect(paths.some((p) => p.startsWith('content/media/') && p.endsWith('.jpg'))).toBe(true)
    expect(paths.some((p) => p.startsWith('bundles/'))).toBe(false)
    expect(paths.some((p) => p.startsWith('media/'))).toBe(false)
    // Everything from the template is copied, not rewritten.
    for (const file of files.filter((f) => f.path.startsWith('content/')))
      expect(file.copyFrom).toBeTruthy()

    const manifest = JSON.parse(files.find((f) => f.path === 'package.json')?.text ?? '{}') as {
      scripts: Record<string, string>
    }
    expect(manifest.scripts.start).toBe('crombolo start --bundle . --publish')
  })

  test('lets a template win over the file it would otherwise scaffold', () => {
    const files = scaffoldFiles({ template: byId('basic') })
    const schemaFiles = files.filter((f) => f.path === 'schema/schema.ts')
    // One entry, and it is the template's — `init` skips a file that is already
    // on disk, so planning both would have let the scaffolded one win.
    expect(schemaFiles).toHaveLength(1)
    expect(schemaFiles[0]?.copyFrom).toBeTruthy()
  })
})

describe('the welcome page a plain init gives (story 341)', () => {
  const template = byId('basic')

  test('a Content Page with a title, an image and a description', () => {
    const { set } = loadSchemaDirectory(join(template.dir, 'files', 'schema'))
    const page = set.contentTypes.find((type) => type.alias === 'contentPage')
    expect(page ? allProperties(page).map((p) => p.alias) : []).toEqual([
      'title',
      'image',
      'description',
    ])
    expect(page?.allowAtRoot).toBe(true)
  })

  test('builds into a welcome home page whose image is the Crombolo logo', async () => {
    const seed = (await templateBundle(template)).seed
    expect(seed?.findings ?? []).toEqual([])
    expect(seed?.counts).toMatchObject({ content: 1, media: 1 })
    const nodes = seed?.set?.nodes ?? []
    const home = nodes.find((node) => node.contentType.alias === 'contentPage')
    const logo = nodes.find((node) => node.kind === 'media')
    const value = (alias: string) => home?.values.find((v) => v.property === alias)?.value
    expect(home?.variants[0]?.name).toBe('Home')
    expect(value('title')).toBe('Welcome to Crombolo')
    expect(String(value('description'))).toContain('Content Page')
    expect(logo?.variants[0]?.name).toBe('Crombolo logo')
    expect(JSON.stringify(value('image'))).toContain(logo?.key ?? 'no logo')
  }, 60_000)
})

describe('the demo’s element types, reused across page types', () => {
  const template = byId('demo/harbourstone')
  const set = loadSchemaDirectory(join(template.dir, 'files', 'schema')).set

  test('one highlight type answers for the figures and the decisions alike', () => {
    // The home page's figures and the About page's four decisions are the same
    // shape, so they are blocks of the same element type in two places (story
    // 184). If this ever becomes two types, it is a decision somebody should have
    // to make deliberately rather than by adding a file.
    const highlight = set.contentTypes.find((type) => type.alias === 'highlight')
    expect(highlight?.isElement).toBe(true)

    const blocks = (set.dataTypes ?? []).find((type) => type.alias === 'highlightBlocks')
    expect(blocks?.editor).toBe('Umbraco.BlockList')
    expect(blocks?.blocks?.map((block) => block.element)).toEqual(['highlight'])

    const pickedBy = set.contentTypes
      .filter((type) => allProperties(type).some((property) => property.type === 'highlightBlocks'))
      .map((type) => type.alias)
      .sort()
    expect(pickedBy).toEqual(['contentPage', 'homePage'])
  })

  test('every picker names a type that is in this template', () => {
    // A picker narrowed to a type that no longer exists offers nothing at all,
    // silently, and only in the dialog nobody opened.
    const aliases = new Set(set.contentTypes.map((type) => type.alias))
    for (const dataType of set.dataTypes ?? []) {
      const allowed = dataType.config?.allowedContentTypes
      if (!Array.isArray(allowed)) continue
      for (const alias of allowed)
        expect([dataType.alias, aliases.has(alias)]).toEqual([dataType.alias, true])
    }
  })
})

describe('the demo’s photographs', () => {
  test('travel in its bundle byte for byte, as the seed holds them', async () => {
    // The bytes are passed through rather than re-encoded: re-encoding an
    // already-compressed JPEG would lose a little more of the image each build.
    const template = byId('demo/harbourstone')
    const media = join(template.dir, 'files', 'content', 'media')
    const shipped = readdirSync(media).filter((file) => file.endsWith('.jpg'))
    expect(shipped.length).toBeGreaterThan(0)
    const blobs = (await templateBundle(template)).seed?.blobs ?? new Map()
    for (const file of shipped) {
      const blob = [...blobs].find(([key]) => basename(key) === file)
      expect([file, Boolean(blob)]).toEqual([file, true])
      expect(Buffer.from(blob?.[1] as Uint8Array)).toEqual(readFileSync(join(media, file)))
    }
  }, 60_000)
})

describe('the demo’s typography', () => {
  const template = byId('demo/harbourstone')
  const css = readFileSync(join(template.dir, 'files', 'css', 'tailwind.css'), 'utf8')
  const layout = readFileSync(
    join(template.dir, 'files', 'components', 'shared', 'layout.tsx'),
    'utf8',
  )

  test('links every family the stylesheet asks for first', () => {
    // The two are a pair: a family renamed in the stylesheet and not in the
    // link falls back silently, and looks merely a bit wrong rather than
    // broken. Reading the first-named family out of each custom property is
    // enough to catch that.
    const families = [...css.matchAll(/--font-(?:display|sans):\s*"([^"]+)"/g)].map(
      (m) => m[1] ?? '',
    )
    expect(families.length).toBe(2)
    for (const family of families) expect([family, layout.includes(family)]).toEqual([family, true])
  })

  test('names a fallback for each, so a blocked request still reads', () => {
    // The fonts come off a third party. A site behind a filter that cannot
    // reach it should land on a system serif and sans, not on a default.
    for (const property of ['--font-display', '--font-sans']) {
      const declaration = new RegExp(`${property}:([^;]+);`).exec(css)?.[1] ?? ''
      expect([property, declaration.split(',').length > 2]).toEqual([property, true])
      expect([property, /serif/.test(declaration)]).toEqual([property, true])
    }
  })
})

describe('the Crombolo product site', () => {
  const template = byId('product/crombolo')
  const components = join(template.dir, 'files', 'components')
  let nodes: BundleNode[] = []
  beforeAll(async () => {
    nodes = (await templateBundle(template)).seed?.set?.nodes ?? []
  }, 60_000)
  // Across every node of the type: the developer guide and the command line
  // reference are both developer pages.
  const storedValue = (type: string, alias: string) =>
    nodes
      .filter((node) => node.contentType.alias === type)
      .flatMap((node) => node.values)
      .find((value) => value.property === alias)?.value

  test('points its GitHub links at the project’s repository', () => {
    const repository = 'https://github.com/kineco-au/crombolo-cms'
    expect(storedValue('homePage', 'repositoryUrl')).toBe(repository)
    // The fallback for a home page that leaves the setting empty.
    expect(readFileSync(join(components, 'shared', 'site.tsx'), 'utf8')).toContain(
      `'${repository}'`,
    )
  })

  test('ships a TSX sample that is complete, and renders it as text', () => {
    const sample = String(storedValue('developerPage', 'codeSample'))
    expect(sample).toContain("import type { PageProps } from '@crombolo/crombolo'")
    expect(sample).toContain("import { Layout } from '../shared/layout.tsx'")
    // Every tag it opens, it closes.
    expect(sample.match(/<Layout\b/g)?.length).toBe(sample.match(/<\/Layout>/g)?.length)
    const view = readFileSync(join(components, 'content-types', 'developerPage.tsx'), 'utf8')
    expect(view).toContain("<code>{model.text('codeSample')}</code>")
  })

  test('keeps the developer detail off the home page', () => {
    const types = loadSchemaDirectory(join(template.dir, 'files', 'schema')).set.contentTypes
    const home = types.find((type) => type.alias === 'homePage')
    const developer = types.find((type) => type.alias === 'developerPage')
    expect(home?.allowChildren).toEqual(['developerPage', 'docsSection'])
    const homeAliases = home ? allProperties(home).map((p) => p.alias) : []
    for (const alias of ['codeSample', 'steps', 'toolkit'])
      expect([alias, homeAliases.includes(alias)]).toEqual([alias, false])
    const developerAliases = developer ? allProperties(developer).map((p) => p.alias) : []
    expect(developerAliases).toContain('steps')
  })
})

describe('the starter', () => {
  const template = byId('starter')
  const components = join(template.dir, 'files', 'components')
  const read = (path: string) => readFileSync(join(components, path), 'utf8')
  let nodes: BundleNode[] = []
  beforeAll(async () => {
    nodes = (await templateBundle(template)).seed?.set?.nodes ?? []
  }, 60_000)

  test('is a header, a footer and a layout every page shares', () => {
    const layout = read('shared/layout.tsx')
    expect(layout).toContain('<SiteHeader')
    expect(layout).toContain('<SiteFooter')
    expect(layout).toContain('<SeoHead')
    // Named by the site's config, so `init --name` is what the header says.
    expect(layout).toContain('seo.siteName')
  })

  test('builds its nav from the pages, so a new page needs no code', () => {
    expect(read('shared/site-header.tsx')).toContain('nav.children(home')
  })

  test('has two columns only when there is something for the second', () => {
    const page = read('content-types/contentPage.tsx')
    expect(page).toContain("model.hasValue('sidebarText')")
    expect(page).toContain('<aside')
  })

  test('ships placeholder pages that show both layouts, and a search page', () => {
    const documents = nodes.filter((node) => node.kind === 'document')
    expect(documents.map((node) => node.variants[0]?.name).sort()).toEqual([
      'About',
      'Contact',
      'Home',
      'Search',
    ])
    const pages = documents.filter((node) => node.variants[0]?.name !== 'Search')
    const withSidebar = pages.filter((node) =>
      node.values.some((value) => value.property === 'sidebarText'),
    )
    expect(withSidebar.length).toBeGreaterThan(0)
    expect(withSidebar.length).toBeLessThan(pages.length)
  })
})

describe('a template’s README', () => {
  // The product site is not offered by `init`.
  const offered = templates.filter((t) => t.id !== 'product/crombolo')

  test.each(offered.map((t) => [t.id] as const))(
    '%s says what it is for, and its folders as made',
    (id) => {
      const files = scaffoldFiles({ template: byId(id) })
      const readme = files.find((file) => file.path === 'README.md')
      const text = readFileSync(readme?.copyFrom as string, 'utf8')
      expect(text).toContain('## What it is for')
      // Each line of the tree as a path: the folder it is under, then its name.
      const listed: string[] = []
      let under = ''
      for (const [, indent, name] of text.matchAll(/^((?:│| ) {3})?[├└]── (\S+)/gm)) {
        if (!indent) under = name as string
        listed.push(indent ? `${under}${name}` : (name as string))
      }
      const paths = [...files.map((file) => file.path), 'AGENTS.md']
      for (const path of listed)
        expect(
          paths.some((p) => (path.endsWith('/') ? p.startsWith(path) : p === path)),
          path,
        ).toBe(true)
      for (const path of paths) {
        const [first, second, third] = path.split('/')
        expect(listed, path).toContain(second ? `${first}/` : path)
        if (third && ['components', 'content', 'schema', 'web'].includes(first as string))
          expect(listed, path).toContain(`${first}/${second}/`)
      }
    },
  )
})

describe('a new site’s folders', () => {
  const folders = (template?: SiteTemplate) => {
    const paths = scaffoldFiles({ template }).map((file) => file.path)
    return SITE_FOLDERS.filter((folder) => !paths.some((path) => path.startsWith(`${folder}/`)))
  }

  test('are all made, empty or from any template', () => {
    expect(folders()).toEqual([])
    for (const { id } of listTemplates()) expect(folders(findTemplate(id)), id).toEqual([])
  })

  test('hold nothing that is read as content, a type or a view, and still build', async () => {
    const dir = mkdtempSync(join(ROOT, 'output', 'new-site-'))
    try {
      for (const file of scaffoldFiles({ siteName: 'New' })) {
        mkdirSync(join(dir, file.path, '..'), { recursive: true })
        await Bun.write(join(dir, file.path), file.text ?? Bun.file(file.copyFrom as string))
      }
      const { items, findings } = readSeed(dir)
      expect(items).toEqual([])
      expect(findings).toEqual([])
      expect(listComponents(join(dir, 'components'))).toEqual([])
      expect((await buildBundleFromDirectory(dir, { name: 'new-site' })).problems).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
