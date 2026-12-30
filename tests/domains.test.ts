/**
 * `domains.ts`: the file that says which hostnames reach which page.
 *
 * The cases that matter are the ones where being wrong is quiet — an
 * interpolation that resolves to nothing, an entry deleted from the file, a
 * site with no file at all — plus the end of the chain: a hostname declared in
 * the file actually serving that page.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DomainRepository } from '@crombolo/data'
import {
  DOMAINS_BACKUP_FILE,
  type DomainDeclaration,
  readDomainsFile,
  resolvePlaceholders,
  syncDomainsFile,
  undoDomainsFile,
  writeDomains,
} from '@crombolo/server'
import { canConnect, dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { cli, type LocalSite, localSite, serveSite } from './support/local-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

/** `${SITE_HOST}` written so the linter does not read it as an unescaped template. */
const SITE_HOST = `\${SITE_HOST}`
const HOST = `\${HOST}`
const SITE_OTHER_HOST = `\${OTHER_HOST}`

const TYPE_KEY = '2b6c2d1e-9b48-4a7f-8d53-4f2f0f5c2a01'
const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  key: '${TYPE_KEY}',
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title', key: '2b6c2d1e-9b48-4a7f-8d53-4f2f0f5c2a02' },
  },
})
`

const LANGUAGES = `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })
`

/** A language the site has not got, for a file that names one. */
const FRENCH = `import { language } from '@crombolo/crombolo/schema'

export const frFR = language({ iso: 'fr-FR', name: 'French' })
`

const DOMAINS = 'domains.ts'
const CULTURES: Record<string, string> = { 'en-US': 'enUS', 'fr-FR': 'frFR' }

/** `domains.ts` declaring each, its cultures imported. */
function domainsTs(declarations: readonly DomainDeclaration[]): string {
  const entry = (d: DomainDeclaration) =>
    [
      `node: '${d.node}'`,
      ...(d.host ? [`host: '${d.host}'`] : []),
      ...(d.culture ? [`culture: ${CULTURES[d.culture]}`] : []),
      ...(d.defaultCulture ? [`defaultCulture: ${CULTURES[d.defaultCulture]}`] : []),
    ].join(', ')
  return `import { siteDomains } from '@crombolo/crombolo/schema'
import { frFR } from './french.ts'
import { enUS } from './schema/languages.ts'

export const domains = siteDomains([
${declarations.map((d) => `  { ${entry(d)} },\n`).join('')}])
`
}

/** A folder with the languages a domains file may name, and the file. */
function domainsFolder(text: string, languages = LANGUAGES): string {
  const root = mkdtempSync(join(process.cwd(), 'output', 'domains-file-'))
  made.push(root)
  writeFiles(root, {
    'schema/languages.ts': languages,
    'french.ts': FRENCH,
    [DOMAINS]: text,
  })
  return root
}

const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const VIEW = `export default function Page({ model }) {
  return <main><h1>{model.text('title')}</h1></main>
}
`

describe('the domains file', () => {
  test('reads what it declares, and says what it cannot', () => {
    const read = readDomainsFile(
      domainsFolder(`import { siteDomains } from '@crombolo/crombolo/schema'
import { frFR } from './french.ts'

export const domains = siteDomains([
  { node: '/', host: 'harbourstone.example' },
  { node: '/French', host: 'fr.harbourstone.example', culture: frFR, defaultCulture: frFR },
  { host: 'orphan.example' },
  { node: '/Nothing' },
])
`),
    ) as NonNullable<ReturnType<typeof readDomainsFile>>
    expect(read.declarations).toEqual([
      { node: '/', host: 'harbourstone.example', culture: undefined, defaultCulture: undefined },
      {
        node: '/French',
        host: 'fr.harbourstone.example',
        culture: 'fr-FR',
        defaultCulture: 'fr-FR',
      },
    ])
    expect(read.problems).toEqual([
      'domain[2]: no `node`',
      'domain[3]: needs a `host`, a `default-culture`, or both',
    ])
  })

  test('is written as a file somebody could have written by hand, and reads back the same', async () => {
    const declarations = [
      { node: '/', host: SITE_HOST },
      { node: '/French', host: 'fr.example', culture: 'fr-FR', defaultCulture: 'fr-FR' },
    ]
    // Writing imports each culture from the site's languages.
    const root = domainsFolder(
      domainsTs([]).replace("import { frFR } from './french.ts'\n", ''),
      `${LANGUAGES}\nexport const frFR = language({ iso: 'fr-FR', name: 'French' })\n`,
    )
    await writeDomains(root, declarations)
    const written = readFileSync(join(root, DOMAINS), 'utf8')
    expect(written).toContain('siteDomains([')
    expect(written).toContain(`host: '${SITE_HOST}'`)
    expect(readDomainsFile(root)?.declarations).toEqual(
      declarations.map((d) => ({ culture: undefined, defaultCulture: undefined, ...d })),
    )
  })

  test('takes hostnames from the environment, and reports one that is not set', () => {
    expect(resolvePlaceholders(`${HOST}/shop`, { HOST: 'a.example' })).toEqual({
      value: 'a.example/shop',
      missing: [],
    })
    expect(resolvePlaceholders(HOST, {})).toEqual({ value: '', missing: ['HOST'] })
    // Empty is as absent: an unset variable in a deployment is usually an empty one.
    expect(resolvePlaceholders(HOST, { HOST: '' }).missing).toEqual(['HOST'])
    expect(resolvePlaceholders('plain.example', {}).missing).toEqual([])
  })
})

describe(`applying the domains file (${dialectUnderTest})`, () => {
  const open: Harness[] = []
  const dirs: string[] = []

  afterEach(async () => {
    while (open.length > 0) await open.pop()?.db.close()
    while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
  })

  async function site(domains?: string) {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const root = mkdtempSync(join(process.cwd(), 'output', 'domains-'))
    dirs.push(root)
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'schema/languages.ts': LANGUAGES,
      'french.ts': FRENCH,
      'components/content-types/contentPage.type.ts': TYPE,
      'components/content-types/contentPage.tsx': VIEW,
      ...(domains === undefined ? {} : { [DOMAINS]: domains }),
    })
    const h = await signedInServer({
      eachPublished: true,
      config: {
        siteDir: root,
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
      },
    })
    open.push(h)

    const page = async (name: string, parent?: string) => {
      const created = await h.post(`${V1}/document`, {
        documentType: { id: TYPE_KEY },
        parent: parent ? { id: parent } : null,
        values: [{ alias: 'title', culture: null, segment: null, value: name }],
        variants: [{ culture: null, segment: null, name }],
      })
      expect(created.status, `creating ${name}`).toBe(201)
      const key = created.headers.get('umb-generated-resource') as string
      expect((await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })).status).toBe(
        200,
      )
      return key
    }
    const bound = async () =>
      (await new DomainRepository(h.server.db).all()).map((row) => row.domainName)
    return { h, root, page, bound }
  }

  test('applied from the CLI, a running server answers on the new hostname', async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    const { h, root, page } = await site()
    await page('Home')
    await page('Other')
    const count = async () =>
      Number(
        (await h.server.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM cache_instruction'))[0]
          ?.n,
      )
    const resolved = async () => (await h.server.cache.resolve('other.example', '/'))?.content.name
    expect(await resolved()).toBe('Home')

    // What `crombolo domains apply` does, from another process, on the same database.
    writeFileSync(join(root, DOMAINS), domainsTs([{ node: '/Other', host: 'other.example' }]))
    const before = await count()
    await syncDomainsFile(h.server.db, root)
    expect(await count()).toBe(before + 1)
    await h.server.poll()
    expect(await resolved()).toBe('Other')

    // The same file again changes nothing, and says nothing.
    await syncDomainsFile(h.server.db, root)
    expect(await count()).toBe(before + 1)
  })

  test('binds what the file declares, and the site answers on it', async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    const { h, root, page, bound } = await site()
    await page('Home')
    writeFileSync(join(root, DOMAINS), domainsTs([{ node: '/', host: 'harbourstone.example' }]))

    const report = await syncDomainsFile(h.server.db, root)
    expect(report.problems).toEqual([])
    expect(report.applied).toEqual([
      { node: '/', host: 'harbourstone.example', culture: undefined },
    ])
    expect(await bound()).toEqual(['harbourstone.example'])

    // The end of the chain: a request on that hostname reaches that page.
    h.server.cache.invalidate()
    const response = await h.server.fetch(new Request('http://harbourstone.example/'))
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('<h1>Home</h1>')
  })

  test('takes the hostname from the environment, and skips one that is not set', async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    const { h, root, page, bound } = await site()
    const home = await page('Home')
    await page('French', home)
    writeFileSync(
      join(root, DOMAINS),
      domainsTs([
        { node: '/', host: SITE_HOST },
        { node: '/Home/French', host: 'fixed.example' },
      ]),
    )

    const report = await syncDomainsFile(h.server.db, root, { SITE_HOST: '' })
    // The unset one is reported by name rather than bound to a half-built
    // hostname, and the entry beside it is applied regardless.
    expect(report.problems).toHaveLength(1)
    expect(report.problems[0]).toContain('SITE_HOST')
    expect(await bound()).toEqual(['fixed.example'])

    const resolved = await syncDomainsFile(h.server.db, root, { SITE_HOST: 'live.example' })
    expect(resolved.problems).toEqual([])
    expect((await bound()).sort()).toEqual(['fixed.example', 'live.example'])
  })

  test('unbinds what the file no longer declares, which is how one is taken away', async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    const { h, root, page, bound } = await site()
    const home = await page('Home')
    await page('French', home)
    const file = join(root, DOMAINS)
    writeFileSync(
      file,
      domainsTs([
        { node: '/', host: 'first.example' },
        { node: '/Home/French', host: 'second.example' },
      ]),
    )
    await syncDomainsFile(h.server.db, root)
    expect((await bound()).sort()).toEqual(['first.example', 'second.example'])

    writeFileSync(file, domainsTs([{ node: '/', host: 'first.example' }]))
    const report = await syncDomainsFile(h.server.db, root)
    // The page the file stopped naming is unbound, and counted.
    expect(await bound()).toEqual(['first.example'])
    expect(report.removed).toBe(1)

    // And emptying the file entirely unbinds the lot.
    writeFileSync(file, domainsTs([]))
    const emptied = await syncDomainsFile(h.server.db, root)
    expect(await bound()).toEqual([])
    expect(emptied.removed).toBe(1)
  })

  test('refuses to let two entries name the same page in different words', async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    const { h, root, page, bound } = await site()
    await page('Home')
    writeFileSync(
      join(root, DOMAINS),
      domainsTs([
        { node: '/', host: 'first.example' },
        { node: '/Home', host: 'second.example' },
      ]),
    )

    // Each entry states that page's whole assignment, so applying both would
    // mean the second quietly replacing the first.
    const report = await syncDomainsFile(h.server.db, root)
    expect(report.problems).toHaveLength(1)
    expect(report.problems[0]).toContain('the same page')
    expect(await bound()).toEqual(['first.example'])
  })

  test('leaves a site with no file alone, hostnames and all', async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    const { h, root, page, bound } = await site()
    const home = await page('Home')
    expect(
      (
        await h.put(`${V1}/document/${home}/domains`, {
          defaultIsoCode: null,
          domains: [{ domainName: 'set-by-hand.example', isoCode: 'en-US' }],
        })
      ).status,
    ).toBe(200)

    const report = await syncDomainsFile(h.server.db, root)
    expect(report.action).toBe('absent')
    // Nothing to converge onto means nothing is converged: the backoffice stays
    // the only way on a site that has never written the file.
    expect(await bound()).toEqual(['set-by-hand.example'])
  })

  test('refuses what it cannot bind, and says which entry', async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    const { h, root, page, bound } = await site()
    await page('Home')
    writeFileSync(
      join(root, DOMAINS),
      domainsTs([
        { node: '/Nowhere', host: 'a.example' },
        { node: '/', host: 'b.example', culture: 'fr-FR' },
      ]),
    )

    const report = await syncDomainsFile(h.server.db, root)
    expect(report.problems).toHaveLength(2)
    expect(report.problems.join('\n')).toContain('/Nowhere')
    // A culture the site has not got: the language has to exist first.
    expect(report.problems.join('\n')).toContain('fr-FR')
    expect(await bound()).toEqual([])
  })

  test('will not guess which root page `/` means when there is more than one', async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    const { h, root, page, bound } = await site()
    await page('Home')
    await page('Another')
    writeFileSync(join(root, DOMAINS), domainsTs([{ node: '/', host: 'a.example' }]))

    const report = await syncDomainsFile(h.server.db, root)
    expect(report.problems[0]).toContain('2 root pages')
    expect(report.problems[0]).toContain('Home')
    expect(await bound()).toEqual([])
  })

  test('the file the CLI writes is the file the sync reads', async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    const { h, root, page } = await site()
    await page('Home')
    const file = join(root, DOMAINS)
    writeFileSync(file, domainsTs([{ node: '/', host: 'round.example', culture: 'en-US' }]))
    const report = await syncDomainsFile(h.server.db, root)
    expect(report.problems).toEqual([])
    expect(readFileSync(file, 'utf8')).toContain('culture: enUS')
    expect(report.applied[0]?.culture).toBe('en-US')
  })

  test('a hostname with no culture of its own serves the default one', async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    const { h, root, page } = await site()
    await page('Home')
    writeFileSync(join(root, DOMAINS), domainsTs([{ node: '/', host: 'plain.example' }]))
    expect((await syncDomainsFile(h.server.db, root)).problems).toEqual([])
    // The repository wants a real language, so leaving the culture out must not
    // reach it as an empty string — which refused the binding outright.
    const rows = await new DomainRepository(h.server.db).all()
    expect(rows[0]?.isoCode).toBe('en-US')
  })

  test('a path alone answers on any hostname, with addresses that keep to it', async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    const { h, root, page } = await site()
    await page('Home')
    writeFileSync(join(root, DOMAINS), domainsTs([{ node: '/', host: '/es', culture: 'en-US' }]))
    expect((await syncDomainsFile(h.server.db, root)).problems).toEqual([])
    expect((await new DomainRepository(h.server.db).all())[0]?.domainName).toBe('/es')
    h.server.cache.invalidate()
    await h.server.cache.fresh()
    for (const origin of ['http://one.example', 'http://two.example:8123']) {
      const response = await h.server.fetch(new Request(`${origin}/es`))
      expect(response.status).toBe(200)
    }
    // Its language's other pages are not moved to a hostname of their own.
    const content = await h.server.cache.resolve('three.example', '/es')
    expect(content?.content.url).toBe('/es/')
  })

  test('keeps the file it replaced, so a wrong hostname is one command to undo', async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    const { h, root, page, bound } = await site(domainsTs([]))
    await page('Home')
    await writeDomains(root, [{ node: '/', host: 'right.example' }])
    await syncDomainsFile(h.server.db, root)

    const written = await writeDomains(root, [{ node: '/', host: 'typo.exmaple' }])
    expect(written.backup).toBeTruthy()
    await syncDomainsFile(h.server.db, root)
    expect(await bound()).toEqual(['typo.exmaple'])

    const undone = await undoDomainsFile(root)
    expect(undone.ok).toBe(true)
    await syncDomainsFile(h.server.db, root)
    expect(await bound()).toEqual(['right.example'])

    // Undo is itself undoable: the file it replaced is now the backup.
    expect((await undoDomainsFile(root)).ok).toBe(true)
    await syncDomainsFile(h.server.db, root)
    expect(await bound()).toEqual(['typo.exmaple'])
  })

  test('there is nothing to undo before anything has been written', async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    const { root } = await site()
    const undone = await undoDomainsFile(root)
    expect(undone.ok).toBe(false)
    expect(undone.message).toContain(DOMAINS_BACKUP_FILE)
  })

  test('a save in the backoffice writes the file too, and says so', async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    const { h, root, page, bound } = await site(domainsTs([]))
    const home = await page('Home')
    // The site keeps a file, so the dialog has to keep it in step — otherwise
    // the next boot converges onto the file and undoes what was just saved.
    await writeDomains(root, [
      { node: '/', host: 'from-file.example' },
      { node: 'ANOTHER', host: SITE_OTHER_HOST },
    ])

    const response = await h.put(`${V1}/document/${home}/domains`, {
      defaultIsoCode: null,
      domains: [{ domainName: 'from-dialog.example', isoCode: 'en-US' }],
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('Umb-Notifications')).toContain(DOMAINS)
    expect(await bound()).toEqual(['from-dialog.example'])

    const declarations = readDomainsFile(root) as NonNullable<ReturnType<typeof readDomainsFile>>
    expect(declarations.declarations.map((d) => d.host)).toContain('from-dialog.example')
    // Another page's entry is left exactly as written: rewriting the file from
    // the database would bake this machine's environment into it.
    expect(declarations.declarations.map((d) => d.host)).toContain(SITE_OTHER_HOST)

    // And the next boot leaves what the dialog saved alone, because the file agrees.
    await syncDomainsFile(h.server.db, root)
    expect(await bound()).toEqual(['from-dialog.example'])
  })

  test('leaves the dialog alone on a site that keeps no file', async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    const { h, page, bound } = await site()
    const home = await page('Home')
    const response = await h.put(`${V1}/document/${home}/domains`, {
      defaultIsoCode: null,
      domains: [{ domainName: 'dialog-only.example', isoCode: 'en-US' }],
    })
    expect(response.status).toBe(200)
    // Nothing about a file, because there is none to write.
    expect(response.headers.get('Umb-Notifications') ?? '').not.toContain(DOMAINS)
    expect(await bound()).toEqual(['dialog-only.example'])
  })
})

describe('domains list', () => {
  const sites: LocalSite[] = []
  afterEach(() => {
    while (sites.length > 0) rmSync(sites.pop()?.dir as string, { recursive: true, force: true })
  })

  async function siteFolder(domains?: string) {
    const here = localSite('domains-list')
    sites.push(here)
    writeFiles(here.dir, {
      'schema/languages.ts': LANGUAGES,
      'french.ts': FRENCH,
      'components/content-types/contentPage.type.ts': TYPE,
      'components/content-types/contentPage.tsx': VIEW,
      ...(domains === undefined ? {} : { [DOMAINS]: domains }),
    })
    const h = await serveSite(here, {}, {}, { eachPublished: true })
    try {
      const created = await h.post(`${V1}/document`, {
        documentType: { id: TYPE_KEY },
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: 'Home' }],
        variants: [{ culture: null, segment: null, name: 'Home' }],
      })
      expect(created.status).toBe(201)
      const key = created.headers.get('umb-generated-resource') as string
      expect((await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })).status).toBe(
        200,
      )
      if (domains !== undefined) await syncDomainsFile(h.server.db, here.dir)
    } finally {
      await h.db.close()
    }
    return here
  }

  interface Listed {
    file: Array<{
      node: string
      host: string
      resolved: string
      missing: string[]
      culture: string | null
    }>
    bound: Array<{ node: string; host: string; culture: string | null }>
    hidden: number
  }

  test('shows what the file declares, what each comes to here, and what is bound', async () => {
    const here = await siteFolder(
      domainsTs([
        { node: '/', host: 'home.example', culture: 'en-US' },
        { node: '/', host: `${SITE_HOST}/shop` },
      ]),
    )
    const run = cli(here, ['domains', 'list', '-o', 'json'])
    expect(run.code, run.err).toBe(0)
    expect(JSON.parse(run.out) as Listed).toEqual({
      file: [
        {
          node: '/',
          host: 'home.example',
          resolved: 'home.example',
          missing: [],
          culture: 'en-US',
        },
        {
          node: '/',
          host: `${SITE_HOST}/shop`,
          resolved: '/shop',
          missing: ['SITE_HOST'],
          culture: null,
        },
      ],
      bound: [{ node: 'Home', host: 'home.example', culture: 'en-US' }],
      hidden: 0,
    })
    const text = cli(here, ['domains', 'list'])
    expect(text.out).toContain(`${SITE_HOST}/shop  (SITE_HOST not set here)`)
    expect(text.out).toMatch(/bound {4}Home\s+home\.example {2}en-US/)

    const set = cli(here, ['domains', 'list'], { SITE_HOST: 'www.example' })
    expect(set.out).toContain(`${SITE_HOST}/shop → www.example/shop`)
  }, 60_000)

  test('a site with no file says nothing is deployed from one', async () => {
    const here = await siteFolder()
    const run = cli(here, ['domains', 'list'])
    expect(run.code, run.err).toBe(0)
    expect(run.out).toContain('No domains.ts; nothing is deployed from a file here.')
    const listed = JSON.parse(cli(here, ['domains', 'list', '-o', 'json']).out) as Listed
    expect(listed).toEqual({ file: [], bound: [], hidden: 0 })
  }, 60_000)

  test('warns of an entry the file gets wrong, and lists the rest', async () => {
    const here = await siteFolder(
      domainsTs([{ node: '/', host: 'home.example' }]).replace(
        '])',
        "  { host: 'orphan.example' },\n])",
      ),
    )
    const run = cli(here, ['domains', 'list', '-o', 'json'])
    expect(run.code, run.err).toBe(0)
    expect(run.err).toContain('domain[1]: no `node`')
    expect((JSON.parse(run.out) as Listed).file.map((d) => d.host)).toEqual(['home.example'])
  }, 60_000)
})
