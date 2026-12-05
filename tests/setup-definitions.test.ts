/**
 * Story 502: a site's set-up written in TypeScript, read and never run, gives the
 * set-up the same files in TOML give.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { LocalizationPort } from '@crombolo/api-management/domain'
import { WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import {
  followingSetup,
  hashSchemaSet,
  loadSchemaDirectory,
  parseDefinitionModule,
  setupText,
} from '@crombolo/schema'
import {
  parseDomainsFile,
  readDomainsFile,
  readWebhookFile,
  resolvePlaceholders,
} from '@crombolo/server'
import { workspaceLocalizationPort } from '../packages/server/src/adapters/workspace-languages.ts'
import { migratedDb } from './support/db.ts'
import { cli, localSite } from './support/local-site.ts'

const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

function site(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'crombolo-setup-'))
  made.push(root)
  mkdirSync(join(root, 'schema'), { recursive: true })
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return join(root, 'schema')
}

const load = (files: Record<string, string>) => loadSchemaDirectory(site(files))
const said = (files: Record<string, string>) =>
  load(files).problems.map(
    (p) => `${p.file}:${p.line ?? '-'} ${p.path ? `${p.path}: ` : ''}${p.message}`,
  )

export const SETUP_TOML: Record<string, string> = {
  'schema/schema.toml': `[schema]
version = "1.2.0"

[urls]
hide-top-level = false

[environments]
names = ["staging", "production"]
`,
  'schema/languages.toml': `[[language]]
iso = "en-US"
name = "English (United States)"
default = true
mandatory = true

[[language]]
iso = "en-GB"
name = "English (United Kingdom)"
fallback = "en-US"
`,
  'schema/user-groups/sub-editors.toml': `[user-group]
alias = "subEditors"
name = "Sub-editors"
icon = "icon-edit"
sections = ["content", "pages", "media"]
permissions = ["Umb.Document.Read", "Umb.Document.Update"]
languages = ["en-GB"]
owners = ["subEditors", "editor", "chiefs"]
`,
  'schema/user-groups/chiefs.toml': `[user-group]
alias = "chiefs"
name = "Chiefs"
sections = ["content", "pages"]
permissions = ["Umb.Document.Read"]
languages = "all"
`,
}

export const SETUP_TS: Record<string, string> = {
  'schema/schema.ts': `import { siteSettings } from '@crombolo/crombolo/schema'

// Bumped with every change to the types.
export const settings = siteSettings({
  version: '1.2.0',
  urls: { hideTopLevel: false },
  environments: ['staging', 'production'],
})
`,
  'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({
  iso: 'en-US',
  name: 'English (United States)',
  default: true,
  mandatory: true,
})

// Falls back to American English.
export const enGB = language({ iso: 'en-GB', name: 'English (United Kingdom)', fallback: enUS })
`,
  'schema/user-groups/subEditors.ts': `import { editor, userGroup } from '@crombolo/crombolo/schema'
import { enGB } from '../languages.ts'
import { chiefs } from './chiefs.ts'

export const subEditors = userGroup({
  name: 'Sub-editors',
  icon: 'icon-edit',
  sections: ['content', 'pages', 'media'],
  permissions: ['Umb.Document.Read', 'Umb.Document.Update'],
  languages: [enGB],
  get owners() {
    return [subEditors, editor, chiefs]
  },
})
`,
  'schema/user-groups/chiefs.ts': `import { userGroup } from '@crombolo/crombolo/schema'

export const chiefs = userGroup({
  name: 'Chiefs',
  sections: ['content', 'pages'],
  permissions: ['Umb.Document.Read'],
  languages: 'all',
})
`,
}

describe('set-up written in TypeScript is the set-up written in TOML', () => {
  test('schema, languages and user groups give one set and one hash', () => {
    const toml = load(SETUP_TOML)
    const ts = load(SETUP_TS)
    expect(toml.problems).toEqual([])
    expect(ts.problems).toEqual([])
    expect(ts.set.version).toBe('1.2.0')
    expect(ts.set.urls).toEqual(toml.set.urls)
    expect(ts.set.environments).toEqual(['staging', 'production'])
    expect(ts.set.languages).toEqual(toml.set.languages)
    const byAlias = (list = toml.set.userGroups ?? []) =>
      [...list].sort((a, b) => a.alias.localeCompare(b.alias))
    expect(byAlias(ts.set.userGroups)).toEqual(byAlias(toml.set.userGroups))
    expect(hashSchemaSet(ts.set)).toBe(hashSchemaSet(toml.set))
    expect(ts.files.get('user-group:subEditors')).toEndWith('schema/user-groups/subEditors.ts')
  })

  test('a file may be in either form beside the other', () => {
    const mixed = load({
      'schema/schema.toml': SETUP_TOML['schema/schema.toml'] as string,
      'schema/languages.ts': SETUP_TS['schema/languages.ts'] as string,
      'schema/user-groups/sub-editors.toml': SETUP_TOML[
        'schema/user-groups/sub-editors.toml'
      ] as string,
      'schema/user-groups/chiefs.ts': SETUP_TS['schema/user-groups/chiefs.ts'] as string,
    })
    expect(mixed.problems).toEqual([])
    expect(hashSchemaSet(mixed.set)).toBe(hashSchemaSet(load(SETUP_TOML).set))
  })
})

describe('what is refused, said where it is', () => {
  test('a language not imported, and one the languages file does not export', () => {
    expect(
      said({
        ...SETUP_TS,
        'schema/user-groups/chiefs.ts': (
          SETUP_TS['schema/user-groups/chiefs.ts'] as string
        ).replace("languages: 'all'", 'languages: [frFR]'),
      }),
    ).toEqual(['schema/user-groups/chiefs.ts:7 languages[0]: `frFR` is not imported'])
    expect(
      said({
        ...SETUP_TS,
        'schema/user-groups/subEditors.ts': (SETUP_TS['schema/user-groups/subEditors.ts'] as string)
          .replace('import { enGB }', 'import { frFR }')
          .replace('[enGB]', '[frFR]'),
      }),
    ).toEqual([
      'schema/user-groups/subEditors.ts:10 languages[0]: `frFR` is not a language ../languages.ts exports',
    ])
  })

  test('an owner that is not a group, and a group named for another file', () => {
    expect(
      said({
        ...SETUP_TS,
        'schema/user-groups/subEditors.ts': (
          SETUP_TS['schema/user-groups/subEditors.ts'] as string
        ).replace('import { editor, userGroup }', 'import { textstring as editor, userGroup }'),
      })[0],
    ).toContain('an import keeps its name')
    expect(
      said({
        ...SETUP_TS,
        'schema/user-groups/subEditors.ts': (SETUP_TS['schema/user-groups/subEditors.ts'] as string)
          .replace('import { editor, userGroup }', 'import { textstring, userGroup }')
          .replace('editor, chiefs]', 'textstring, chiefs]'),
      }),
    ).toEqual(['schema/user-groups/subEditors.ts:12 owners[1]: `textstring` is not a user group'])
    expect(
      said({ 'schema/user-groups/other.ts': SETUP_TS['schema/user-groups/chiefs.ts'] as string }),
    ).toEqual([
      'schema/user-groups/other.ts:3 exports `chiefs` from a file named other.ts: the file is named for it',
    ])
  })

  test('owners is a getter, so a group may own itself', () => {
    expect(
      said({
        ...SETUP_TS,
        'schema/user-groups/chiefs.ts': (
          SETUP_TS['schema/user-groups/chiefs.ts'] as string
        ).replace("languages: 'all',", "languages: 'all',\n  owners: [chiefs],"),
      }),
    ).toEqual([
      'schema/user-groups/chiefs.ts:8 owners: `owners` is written as a getter, so that a definition may name itself: `get owners() { return [ … ] }`',
    ])
  })

  test("the model's own rules, at the line", () => {
    expect(
      said({
        ...SETUP_TS,
        'schema/user-groups/chiefs.ts': (
          SETUP_TS['schema/user-groups/chiefs.ts'] as string
        ).replace("'Umb.Document.Read'", "'Umb.Document.Fly'"),
      }),
    ).toEqual([
      'schema/user-groups/chiefs.ts:6 permissions: "Umb.Document.Fly" is not a permission verb; `crombolo users groups permissions --verbs` lists them',
    ])
    expect(
      said({
        'schema/schema.ts': (SETUP_TS['schema/schema.ts'] as string).replace(
          "'staging'",
          "'Staging'",
        ),
      }),
    ).toEqual([
      'schema/schema.ts:7 environments: "Staging" is not an environment\'s name: lower-case letters, digits and hyphens.',
    ])
  })

  test('both forms of one file, and a helper of the wrong kind', () => {
    expect(
      said({ ...SETUP_TS, 'schema/languages.toml': SETUP_TOML['schema/languages.toml'] as string }),
    ).toEqual(['schema/languages.ts:- schema/languages.toml says the same: keep one of the two'])
    expect(
      said({
        'schema/schema.ts': (SETUP_TS['schema/schema.ts'] as string).replaceAll(
          'siteSettings',
          'language',
        ),
      }),
    ).toEqual([
      "schema/schema.ts:4 `language` is not how the site's settings is written here: use `siteSettings`",
    ])
  })
})

describe('a file of several exports', () => {
  test('reads each, and refuses one exported twice', () => {
    const read = parseDefinitionModule(SETUP_TS['schema/languages.ts'] as string)
    expect(read.definitions.map((d) => d.name)).toEqual(['enUS', 'enGB'])
    expect(() =>
      parseDefinitionModule(
        "export const a = language({ iso: 'a' })\nexport const a = language({ iso: 'b' })\n",
      ),
    ).toThrow('`a` is exported twice')
  })
})

describe('the compiler checks what a set-up file names', () => {
  const TSCONFIG = JSON.stringify({
    compilerOptions: {
      lib: ['ESNext', 'DOM'],
      target: 'ESNext',
      module: 'Preserve',
      moduleResolution: 'bundler',
      strict: true,
      allowImportingTsExtensions: true,
      noEmit: true,
      types: ['bun'],
    },
    include: ['components', 'schema'],
  })
  const typedSite = (files: Record<string, string>) => {
    const local = localSite('setup-definitions')
    made.push(local.dir)
    rmSync(join(local.dir, 'schema', 'schema.toml'), { force: true })
    for (const [path, text] of Object.entries({ 'tsconfig.json': TSCONFIG, ...files })) {
      mkdirSync(dirname(join(local.dir, path)), { recursive: true })
      writeFileSync(join(local.dir, path), text)
    }
    return local
  }

  test('passes the set-up as written', () => {
    const run = cli(typedSite(SETUP_TS), ['types', 'check', '--static'])
    expect(run.code, run.out + run.err).toBe(0)
  }, 120_000)

  test('fails a group naming a language the site has not got', () => {
    const run = cli(
      typedSite({
        ...SETUP_TS,
        'schema/user-groups/subEditors.ts': (SETUP_TS['schema/user-groups/subEditors.ts'] as string)
          .replace('import { enGB }', 'import { frFR }')
          .replace('[enGB]', '[frFR]'),
      }),
      ['types', 'check', '--static'],
    )
    expect(run.code, run.out + run.err).not.toBe(0)
    expect(run.out).toContain('`frFR` is not a language ../languages.ts exports')
  }, 120_000)
})

const PAGE = `import { pageType } from '@crombolo/crombolo/schema'

export const blogPost = pageType({ name: 'Blog post' })
`
const WEBHOOK_TOML = `[webhook]
alias = "nextRevalidate"
name = "Next.js front end"
url = "https://example.com/api/revalidate"
events = ["Crombolo.ContentPublish", "Crombolo.ContentUnpublish"]
content-types = ["blogPost", "seoFields"]
payload = "crombolo"

[webhook.headers]
X-Crombolo-Secret = "env:CROMBOLO_REVALIDATE_SECRET"
`
const WEBHOOK_TS = `import { seoFields, webhook } from '@crombolo/crombolo/schema'
import { blogPost } from '../../components/pages/blogPost.type.ts'

// Clears the front end's cache.
export const nextRevalidate = webhook({
  name: 'Next.js front end',
  url: 'https://example.com/api/revalidate',
  events: ['Crombolo.ContentPublish', 'Crombolo.ContentUnpublish'],
  contentTypes: [blogPost, seoFields],
  payload: 'crombolo',
  headers: { 'X-Crombolo-Secret': 'env:CROMBOLO_REVALIDATE_SECRET' },
})
`

describe('a webhook written in TypeScript', () => {
  const root = (files: Record<string, string>) => dirname(site(files))
  const read = (dir: string, name: string) => readWebhookFile(join(dir, 'schema', 'webhooks'), name)

  test('is the webhook written in TOML, its types imported', () => {
    const dir = root({
      'components/pages/blogPost.type.ts': PAGE,
      'schema/webhooks/nextRevalidate.ts': WEBHOOK_TS,
      'schema/webhooks/nextRevalidate.toml': WEBHOOK_TOML,
    })
    const ts = read(dir, 'nextRevalidate.ts')
    expect(ts.problems).toEqual([])
    expect(ts.webhook).toEqual(read(dir, 'nextRevalidate.toml').webhook as never)
    expect(ts.webhook?.headers).toEqual({ 'X-Crombolo-Secret': 'env:CROMBOLO_REVALIDATE_SECRET' })
  })

  test('refuses a type it does not import from a type’s file', () => {
    const dir = root({
      'schema/webhooks/nextRevalidate.ts': WEBHOOK_TS,
    })
    expect(read(dir, 'nextRevalidate.ts').problems).toEqual([
      'schema/webhooks/nextRevalidate.ts:9: contentTypes[0]: `blogPost` is not a page type, block type or composition ../../components/pages/blogPost.type.ts exports',
    ])
  })
})

describe('domains written in TypeScript', () => {
  const DOMAINS_TS = `import { siteDomains } from '@crombolo/crombolo/schema'
import { enUS, esES } from './schema/languages.ts'

export const domains = siteDomains([
  // Spanish lives at /es.
  { node: '/', host: '/es', culture: esES },
  { node: '/', host: '\${SITE_HOST}', defaultCulture: enUS },
])
`
  const LANGUAGES = `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })
export const esES = language({ iso: 'es-ES', name: 'Spanish' })
`
  test('are the domains written in TOML, a host still read from the environment', () => {
    const dir = dirname(site({ 'schema/languages.ts': LANGUAGES, 'domains.ts': DOMAINS_TS }))
    const ts = readDomainsFile(dir)
    expect(ts?.problems).toEqual([])
    expect(ts?.declarations).toEqual(
      parseDomainsFile(`[[domain]]
node = "/"
host = "/es"
culture = "es-ES"

[[domain]]
node = "/"
host = "\${SITE_HOST}"
default-culture = "en-US"
`).declarations,
    )
    expect(resolvePlaceholders(`\${SITE_HOST}`, { SITE_HOST: 'example.com' }).value).toBe(
      'example.com',
    )
  })

  test('with none left, as `domains clear` writes them, are no domains and no problem', () => {
    const dir = dirname(
      site({
        'schema/languages.ts': LANGUAGES,
        'domains.ts':
          "import { siteDomains } from '@crombolo/crombolo/schema'\n\nexport const domains = siteDomains([])\n",
      }),
    )
    expect(readDomainsFile(dir)).toMatchObject({ declarations: [], problems: [] })
  })

  test('refuse a culture the site has not got, and say both files are there', () => {
    const dir = dirname(
      site({
        'schema/languages.ts': LANGUAGES,
        'domains.ts': DOMAINS_TS.replaceAll('esES', 'frFR'),
        'domains.toml': '',
      }),
    )
    expect(readDomainsFile(dir)?.problems).toEqual([
      'domains.toml is there too, and is not read: keep one of the two',
      'line 6: [0].culture: `frFR` is not a language ./schema/languages.ts exports',
    ])
  })
})

describe('the compiler checks a webhook’s types', () => {
  test('fails one that names a type the site has not got', () => {
    const local = localSite('setup-definitions')
    made.push(local.dir)
    rmSync(join(local.dir, 'schema', 'schema.toml'), { force: true })
    for (const [path, text] of Object.entries({
      'tsconfig.json': JSON.stringify({
        compilerOptions: {
          strict: true,
          module: 'Preserve',
          moduleResolution: 'bundler',
          allowImportingTsExtensions: true,
          noEmit: true,
          target: 'ESNext',
          types: ['bun'],
        },
        include: ['components', 'schema'],
      }),
      'schema/schema.ts': SETUP_TS['schema/schema.ts'] as string,
      'schema/webhooks/nextRevalidate.ts': WEBHOOK_TS,
    })) {
      mkdirSync(dirname(join(local.dir, path)), { recursive: true })
      writeFileSync(join(local.dir, path), text)
    }
    const run = cli(local, ['types', 'check', '--static'])
    expect(run.code, run.out + run.err).toBe(20)
    expect(run.out).toMatch(/schema\/webhooks\/nextRevalidate\.ts\(2,\d+\)/)
  }, 120_000)
})

describe('a save keeps what the file says beside the change', () => {
  const placed = (files: Record<string, string>) => {
    const schemaDir = site(files)
    return { schemaDir, root: dirname(schemaDir) }
  }
  const settings = {
    version: '1.2.0',
    urls: { hideTopLevel: false },
    environments: ['staging', 'production'],
  }

  test("the site's settings: the version changed, the comment kept", () => {
    const { schemaDir } = placed(SETUP_TS)
    const file = join(schemaDir, 'schema.ts')
    const text = setupText(
      file,
      SETUP_TS['schema/schema.ts'],
      {
        kind: 'site',
        settings: { ...settings, version: '1.3.0' },
      },
      { schemaDir },
    )
    expect(text).toBe((SETUP_TS['schema/schema.ts'] as string).replace("'1.2.0'", "'1.3.0'"))
  })

  test('languages: one changed, one added, one taken out, the comments kept', () => {
    const { schemaDir } = placed(SETUP_TS)
    const file = join(schemaDir, 'languages.ts')
    const text = setupText(
      file,
      SETUP_TS['schema/languages.ts'],
      {
        kind: 'languages',
        languages: [
          { iso: 'en-GB', name: 'British English', default: true, mandatory: false },
          { iso: 'es-ES', name: 'Spanish', default: false, mandatory: false, fallback: 'en-GB' },
        ],
      },
      { schemaDir },
    )
    expect(text).toBe(`import { language } from '@crombolo/crombolo/schema'

// Falls back to American English.
export const enGB = language({ iso: 'en-GB', name: 'British English', default: true })

export const esES = language({ iso: 'es-ES', name: 'Spanish', fallback: enGB })
`)
  })

  test('a group: a language and an owner added, imported, its own lines kept', () => {
    const { schemaDir } = placed({
      ...SETUP_TS,
      'schema/languages.ts': `${SETUP_TS['schema/languages.ts']}\nexport const esES = language({ iso: 'es-ES', name: 'Spanish' })\n`,
    })
    const file = join(schemaDir, 'user-groups', 'chiefs.ts')
    const text = setupText(
      file,
      SETUP_TS['schema/user-groups/chiefs.ts'],
      {
        kind: 'userGroup',
        group: {
          alias: 'chiefs',
          name: 'Chiefs',
          sections: ['content', 'pages'],
          permissions: ['Umb.Document.Read'],
          languages: ['es-ES', 'en-GB'],
          owners: ['subEditors', 'chiefs', 'admin'],
        },
      },
      { schemaDir },
    )
    expect(text).toBe(`import { admin, userGroup } from '@crombolo/crombolo/schema'
import { enGB, esES } from '../languages.ts'
import { subEditors } from './subEditors.ts'

export const chiefs = userGroup({
  name: 'Chiefs',
  sections: ['content', 'pages'],
  permissions: ['Umb.Document.Read'],
  languages: [esES, enGB],
  get owners() {
    return [subEditors, chiefs, admin]
  },
})
`)
  })

  test('a new webhook imports its types; one in TOML cannot be named', () => {
    const { schemaDir, root } = placed({ 'components/pages/blogPost.type.ts': PAGE })
    const typeFile = (alias: string) =>
      alias === 'blogPost' ? join(root, 'components/pages/blogPost.type.ts') : undefined
    const hook = {
      alias: 'nextRevalidate',
      name: 'Next.js front end',
      description: null,
      url: 'https://example.com/api/revalidate',
      enabled: true,
      events: ['Crombolo.ContentPublish', 'Crombolo.ContentUnpublish'],
      contentTypes: ['blogPost', 'seoFields'],
      headers: { 'X-Crombolo-Secret': 'env:CROMBOLO_REVALIDATE_SECRET' },
      payload: 'crombolo' as const,
    }
    const file = join(schemaDir, 'webhooks', 'nextRevalidate.ts')
    const text = setupText(
      file,
      undefined,
      { kind: 'webhook', webhook: hook },
      { schemaDir, typeFile },
    )
    expect(text).toBe(WEBHOOK_TS.replace("// Clears the front end's cache.\n", ''))
    expect(() =>
      setupText(
        file,
        undefined,
        { kind: 'webhook', webhook: { ...hook, contentTypes: ['legacy'] } },
        {
          schemaDir,
          typeFile,
        },
      ),
    ).toThrow('"nextRevalidate" cannot name "legacy"')
  })

  test("domains: one page's hosts changed, the others and their comments kept", () => {
    const { schemaDir, root } = placed({
      'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })
export const esES = language({ iso: 'es-ES', name: 'Spanish' })
`,
    })
    const before = `import { siteDomains } from '@crombolo/crombolo/schema'
import { enUS, esES } from './schema/languages.ts'

export const domains = siteDomains([
  // Spanish lives at /es.
  { node: '/', host: '/es', culture: esES },
  { node: '/about', host: '\${SITE_HOST}/about', defaultCulture: enUS },
])
`
    const text = setupText(
      join(root, 'domains.ts'),
      before,
      {
        kind: 'domains',
        domains: [
          { node: '/', host: '/es', culture: 'es-ES' },
          { node: '/about', host: '/sobre', culture: 'es-ES' },
        ],
      },
      { schemaDir },
    )
    expect(text).toBe(`import { siteDomains } from '@crombolo/crombolo/schema'
import { esES } from './schema/languages.ts'

export const domains = siteDomains([
  // Spanish lives at /es.
  { node: '/', host: '/es', culture: esES },
  { node: '/about', host: '/sobre', culture: esES },
])
`)
  })
})

describe('a type moved or renamed', () => {
  test('is followed into the webhooks that import it', () => {
    const schemaDir = site({
      'components/pages/blogPost.type.ts': PAGE,
      'schema/webhooks/nextRevalidate.ts': WEBHOOK_TS,
    })
    const root = dirname(schemaDir)
    const [edit] = followingSetup(
      schemaDir,
      { file: join(root, 'components/pages/blogPost.type.ts'), alias: 'blogPost' },
      { file: join(root, 'components/pages/news/article.type.ts'), alias: 'article' },
    )
    expect(edit?.next).toBe(
      WEBHOOK_TS.replace(
        "import { blogPost } from '../../components/pages/blogPost.type.ts'",
        "import { article } from '../../components/pages/news/article.type.ts'",
      ).replace('[blogPost, seoFields]', '[article, seoFields]'),
    )
  })
})

describe('in a workspace', () => {
  test('languages in TypeScript are changed in its own copy, comments kept (story 505)', async () => {
    const db = await migratedDb()
    try {
      const workspace = await new WorkspaceRepository(db).open({
        name: 'Danish',
        ownerKey: crypto.randomUUID(),
      })
      const store = new WorkspaceFileRepository(db)
      const before = SETUP_TS['schema/languages.ts'] as string
      await store.rebase(workspace.id, 'schema/languages.ts', before, before)
      const shared = { allLanguages: async () => [] } as unknown as LocalizationPort
      const port = workspaceLocalizationPort(db, shared, workspace.id)
      expect((await port.allLanguages()).map((l) => l.isoCode)).toEqual(['en-US', 'en-GB'])
      await port.saveLanguage({
        isoCode: 'da-DK',
        name: 'Danish',
        isDefault: false,
        isMandatory: false,
        fallbackIsoCode: null,
      })
      const files = await store.files(workspace.id, 'schema/languages.')
      expect([...files.keys()]).toEqual(['schema/languages.ts'])
      const text = files.get('schema/languages.ts') as string
      expect(text).toContain('// Falls back to American English.')
      expect(text).toContain("export const daDK = language({ iso: 'da-DK', name: 'Danish' })")
      expect((await port.allLanguages()).map((l) => l.isoCode)).toEqual(['en-US', 'en-GB', 'da-DK'])
    } finally {
      await db.close()
    }
  })
})
