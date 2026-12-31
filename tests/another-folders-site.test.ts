/**
 * Story 1264: a command given another site's folder acts on that site, with that site's own
 * settings, each kept in its folder's `.env`.
 */
import { Database } from 'bun:sqlite'
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { dialectUnderTest } from './support/db.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

setDefaultTimeout(120_000)

const BIN = join(process.cwd(), 'packages/cli/bin/crombolo.ts')
const PAGE_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`
const REVIEW = `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../content-types/contentPage.type.ts'

export const review = workflow({
  name: 'Review',
  appliesTo: { contentTypes: [contentPage] },
  publishersMaySkip: false,
  selfApproval: 'allowed',
  stages: [{ alias: 'admin', name: 'Admin', approvers: ['admin'], sendBack: 'editor' }],
})
`
type Site = 'a' | 'b'
type Settings = Record<string, string>
interface Ran {
  code: number | null
  all: string
}

/** Two sites, each naming its own database in its own `.env`, and a profile for each folder. */
class TwoSites {
  readonly root = mkdtempSync(join(process.cwd(), 'output', 'another-folder-'))
  readonly #run = Math.random().toString(36).slice(2, 8)
  readonly #shell: Settings = {}

  at = (...path: string[]) => join(this.root, ...path)

  database(site: Site): string {
    if (dialectUnderTest !== 'postgres') return this.at(site, 'own.db')
    const url = new URL(Bun.env.CROMBOLO_POSTGRES_URL as string)
    url.pathname = `${url.pathname}_${this.#run}_${site}`
    return url.toString()
  }

  async make(settings: Record<Site, Settings>): Promise<this> {
    for (const [name, value] of Object.entries(process.env))
      if (value !== undefined && !/^(CROMBOLO_|DATABASE_URL$)/.test(name)) this.#shell[name] = value
    Object.assign(this.#shell, { CROMBOLO_PROFILES_FILE: this.at('profiles'), HOME: this.root })
    for (const site of ['a', 'b'] as const) {
      for (const dir of ['schema', 'components/content-types', 'css', 'scripts', 'media'])
        mkdirSync(this.at(site, dir), { recursive: true })
      const write = (path: string, text: string) => writeFileSync(this.at(site, path), text)
      write('schema/schema.ts', SCHEMA_TS)
      write('components/content-types/contentPage.type.ts', PAGE_TYPE)
      write('components/content-types/contentPage.tsx', 'export default () => <main />\n')
      write(
        'tsconfig.json',
        JSON.stringify({
          compilerOptions: { jsx: 'react-jsx', jsxImportSource: '@crombolo/crombolo' },
        }),
      )
      write('crombolo.config.ts', `export default { siteName: '${site}.example' }\n`)
      if (dialectUnderTest === 'postgres') await this.#create(site)
      this.env(site, settings[site])
    }
    writeFileSync(
      this.at('profiles'),
      ['a', 'b'].map((site) => `[${site}]\npath = "${this.at(site)}"\n`).join('\n'),
    )
    return this
  }

  async #create(site: Site) {
    const sql = new Bun.SQL({ url: Bun.env.CROMBOLO_POSTGRES_URL as string, max: 1 })
    await sql.unsafe(`CREATE DATABASE "${new URL(this.database(site)).pathname.slice(1)}"`)
    await sql.close()
  }

  /** The site's `.env`: its database, and what is given. */
  env(site: Site, settings: Settings) {
    const own =
      dialectUnderTest === 'postgres'
        ? { CROMBOLO_DB: 'postgres', CROMBOLO_POSTGRES_URL: this.database(site) }
        : { CROMBOLO_SQLITE_FILE: this.database(site) }
    writeFileSync(
      this.at(site, '.env'),
      Object.entries({ ...own, ...settings })
        .map(([name, value]) => `${name}=${value}\n`)
        .join(''),
    )
  }

  /** Runs a command in a site's folder, as somebody there does: nothing of either in the shell. */
  async run(site: Site, args: string[], shell: Settings = {}): Promise<Ran> {
    const proc = Bun.spawn(['bun', BIN, ...args], {
      cwd: this.at(site),
      env: { ...this.#shell, ...shell },
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ])
    return { code, all: out + err }
  }

  async ok(site: Site, ...args: string[]): Promise<string> {
    const { code, all } = await this.run(site, args)
    expect(code, `${args.join(' ')}\n${all}`).toBe(0)
    return all
  }

  /** A page of its own, published, and a workspace of its own. */
  async fill(site: Site) {
    await this.ok(site, 'types', 'sync')
    await this.page(site, `Page ${site}`, 'The setup')
    await this.ok(site, 'workspace', 'publish', 'The setup', '--yes')
    await this.ok(site, 'workspace', 'open', `Only ${site}`)
  }

  page = (site: Site, name: string, workspace: string, ...more: string[]) =>
    this.ok(
      site,
      ...['content', 'new', `/${name}`, '--type', 'contentPage', '--set', 'title=x'],
      ...['--workspace', workspace, '--new', ...more],
    )

  /** The names a site's own database holds, read without a command. */
  async holds(site: Site): Promise<{ pages: string[]; workspaces: string[] }> {
    const names = (rows: unknown[]) => rows.map((row) => String((row as { n: unknown }).n)).sort()
    const pages = "SELECT text AS n FROM node WHERE text LIKE 'Page %'"
    const workspaces = "SELECT name AS n FROM workspace WHERE name LIKE 'Only %'"
    if (dialectUnderTest === 'postgres') {
      const sql = new Bun.SQL({ url: this.database(site), max: 1 })
      try {
        return {
          pages: names(await sql.unsafe(pages)),
          workspaces: names(await sql.unsafe(workspaces)),
        }
      } finally {
        await sql.close()
      }
    }
    const db = new Database(this.database(site))
    try {
      return { pages: names(db.query(pages).all()), workspaces: names(db.query(workspaces).all()) }
    } finally {
      db.close()
    }
  }

  close() {
    rmSync(this.root, { recursive: true, force: true })
  }
}

const filesIn = (dir: string): string[] =>
  existsSync(dir)
    ? (readdirSync(dir, { recursive: true }) as string[]).filter((f) =>
        statSync(join(dir, f)).isFile(),
      )
    : []

describe('the database a command acts on is the one its site names', () => {
  let sites: TwoSites
  beforeAll(async () => {
    sites = await new TwoSites().make({ a: {}, b: {} })
    await sites.fill('a')
    await sites.fill('b')
  })
  afterAll(() => sites?.close())

  test('read: `content find` and `workspace list`, by the flag and by CROMBOLO_PROFILE', async () => {
    for (const [args, shell] of [
      [['--profile', 'b'], {}],
      [[], { CROMBOLO_PROFILE: 'b' }],
    ] as Array<[string[], Settings]>) {
      const found = await sites.run('a', ['content', 'find', ...args], shell)
      expect(found.all).toContain('Page b')
      expect(found.all).not.toContain('Page a')
      const listed = await sites.run('a', ['workspace', 'list', ...args], shell)
      expect(listed.all).toContain('Only b')
      expect(listed.all).not.toContain('Only a')
    }
  })

  test('written: a workspace and a page', async () => {
    const before = await sites.holds('a')
    await sites.ok('a', 'workspace', 'open', 'Only through', '--profile', 'b')
    await sites.page('a', 'Page through', 'Only through', '--profile', 'b')
    expect(await sites.holds('a')).toEqual(before)
    const there = await sites.holds('b')
    expect(there.workspaces).toContain('Only through')
    expect(there.pages).toContain('Page through')
  })

  test('written: a file imported, and its change found by `changes send`', async () => {
    const before = await sites.holds('a')
    const file = sites.at('a.tgz')
    await sites.ok('a', 'site', 'export', '--out', file)
    const imported = await sites.ok('a', 'site', 'import', file, '--replace', '--profile', 'b')
    expect(await sites.holds('a')).toEqual(before)
    expect((await sites.holds('b')).pages).toContain('Page a')
    const change = /changes publish ([\w-]+)/.exec(imported)?.[1] as string
    const sent = await sites.run('a', ['changes', 'send', change, '--profile', 'b'])
    expect(sent.all).toContain('No workflow covers')
    expect((await sites.run('a', ['changes', 'send', change])).code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )
    await sites.ok('a', 'changes', 'discard', change, '--yes', '--profile', 'b')
  })

  test('both at once: a workspace pushed, and pulled back', async () => {
    const before = await sites.holds('a')
    await sites.ok('a', 'workspace', 'push', 'Only a', '--to', 'b', '--editable', '--yes')
    expect(await sites.holds('a')).toEqual(before)
    expect((await sites.holds('b')).workspaces).toContain('Only a')
    await sites.page('b', 'Page made there', 'Only a')
    await sites.ok('a', 'workspace', 'pull', 'Only a', '--yes')
    expect((await sites.holds('a')).pages).toContain('Page made there')
  })

  test('`workspace open --from` brings what is published there', async () => {
    await sites.ok('a', 'workspace', 'open', 'Only from b', '--from', 'b', '--yes')
    expect((await sites.holds('a')).pages).toContain('Page b')
    expect((await sites.holds('b')).workspaces).toContain('Only from b')
  })

  test('`site deploy` refuses a folder, and reads neither', async () => {
    writeFileSync(sites.at('a', '.gitignore'), '*\n')
    const git = (...args: string[]) => Bun.spawnSync(['git', '-C', sites.at('a'), ...args])
    git('init', '-q')
    const by = ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com']
    git(...by, 'commit', '-q', '--allow-empty', '-m', 'The site')
    const refused = await sites.run('a', ['site', 'deploy', '--profile', 'b'])
    expect(refused.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(refused.all).toContain('b is a site folder, and this needs a hosted site.')
  })
})

describe('one site copied over another', () => {
  let sites: TwoSites
  beforeAll(async () => {
    sites = await new TwoSites().make({ a: {}, b: {} })
    await sites.fill('a')
    await sites.fill('b')
  })
  afterAll(() => sites?.close())

  test('`push --to` puts this site there, and leaves this one', async () => {
    const before = await sites.holds('a')
    await sites.ok('a', 'push', '--to', 'b', '--yes', '--backup-taken')
    expect(await sites.holds('a')).toEqual(before)
    expect((await sites.holds('b')).pages).toContain('Page a')
  })

  test('`pull --from` brings that site here', async () => {
    await sites.page('b', 'Page later', 'Later')
    await sites.ok('b', 'workspace', 'publish', 'Later', '--yes')
    await sites.ok('a', 'pull', '--from', 'b', '--yes', '--backup-taken')
    expect((await sites.holds('a')).pages).toContain('Page later')
  })
})

describe('the other settings are the named site’s too', () => {
  let sites: TwoSites
  const mail: Array<{ to: string; url: string }> = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      mail.push({ to: await request.text(), url: new URL(request.url).pathname })
      return Response.json({ id: 'sent' })
    },
  })
  const settings = (site: Site): Settings => ({
    CROMBOLO_MEDIA_DIR: sites.at(site, 'its-files'),
    CROMBOLO_APPLICATION_URL: `https://${site}.example`,
    CROMBOLO_EMAIL_PROVIDER: 'custom',
    CROMBOLO_EMAIL_URL: `http://127.0.0.1:${server.port}/${site}`,
    CROMBOLO_EMAIL_API_KEY: 'key',
    CROMBOLO_EMAIL_FROM: `no-reply@${site}.example`,
  })
  beforeAll(async () => {
    sites = new TwoSites()
    await sites.make({ a: settings('a'), b: settings('b') })
    await sites.fill('a')
    await sites.fill('b')
  })
  afterAll(() => {
    server.stop(true)
    sites?.close()
  })

  test('where its media is kept', async () => {
    writeFileSync(sites.at('a', 'note.txt'), 'a note')
    const before = filesIn(sites.at('a', 'its-files'))
    const args = ['media', 'import', 'note.txt', '--workspace', 'Files', '--new']
    await sites.ok('a', ...args, '--profile', 'b')
    expect(filesIn(sites.at('a', 'its-files'))).toEqual(before)
    expect(filesIn(sites.at('b', 'its-files')).length).toBeGreaterThan(0)
  })

  test('its address', async () => {
    const args = ['users', 'invite', 'ada@example.com', '--group', 'editor', '--profile', 'b']
    const invited = await sites.ok('a', ...args)
    expect(invited).toContain('https://b.example/')
    expect(invited).not.toContain('a.example')
  })

  test('its e-mail', async () => {
    await sites.ok('b', 'members', 'new', 'sam@example.com', '--type', 'member')
    mail.length = 0
    await sites.ok('a', 'members', 'reset-password', 'sam@example.com', '--profile', 'b')
    expect(mail.map((m) => m.url)).toEqual(['/b'])
  })

  test('its content locked, and not this one’s', async () => {
    const add = (site: Site, ...more: string[]) =>
      sites.run(site, ['workspace', 'open', 'Only where unlocked', ...more])
    try {
      sites.env('b', { ...settings('b'), CROMBOLO_CONTENT: 'locked' })
      const there = await add('b')
      expect(there.code).not.toBe(0)
      expect((await add('a', '--profile', 'b')).code).toBe(there.code)
      sites.env('b', settings('b'))
      sites.env('a', { ...settings('a'), CROMBOLO_CONTENT: 'locked' })
      expect((await add('a', '--profile', 'b')).code).toBe(0)
    } finally {
      for (const site of ['a', 'b'] as const) sites.env(site, settings(site))
    }
  })

  test('its workflows turned off, and not this one’s', async () => {
    mkdirSync(sites.at('b', 'components/workflows'), { recursive: true })
    writeFileSync(sites.at('b', 'components/workflows/review.ts'), REVIEW)
    await sites.ok('b', 'types', 'sync')
    const published = async (workspace: string) => {
      await sites.page('b', `Page ${workspace}`, workspace)
      return (await sites.run('a', ['workspace', 'publish', workspace, '--yes', '--profile', 'b']))
        .code
    }
    try {
      sites.env('b', { ...settings('b'), CROMBOLO_WORKFLOWS: 'false' })
      expect(await published('Unreviewed')).toBe(0)
      sites.env('b', settings('b'))
      sites.env('a', { ...settings('a'), CROMBOLO_WORKFLOWS: 'false' })
      expect(await published('Reviewed')).not.toBe(0)
    } finally {
      for (const site of ['a', 'b'] as const) sites.env(site, settings(site))
    }
  })
})
