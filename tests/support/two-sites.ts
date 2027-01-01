/** Two sites in folders of their own, each with its settings in its own `.env` (story 1264). */
import { Database } from 'bun:sqlite'
import { expect } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dialectUnderTest } from './db.ts'
import { SCHEMA_TS } from './schema-files.ts'

const BIN = join(process.cwd(), 'packages/cli/bin/crombolo.ts')
const PAGE_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`
export type Site = 'a' | 'b'
export type Settings = Record<string, string>
export interface Ran {
  code: number | null
  all: string
}

/** Two sites, each naming its own database in its own `.env`, and a profile for each folder. */
export class TwoSites {
  readonly root = mkdtempSync(join(process.cwd(), 'output', 'another-folder-'))
  readonly #run = Math.random().toString(36).slice(2, 8)
  readonly #shell: Settings = {}
  readonly #named: boolean

  /** `named: false`: each on the SQLite file a site has unless it names one. */
  constructor({ named = true } = {}) {
    this.#named = named || dialectUnderTest === 'postgres'
  }

  at = (...path: string[]) => join(this.root, ...path)

  database(site: Site): string {
    if (dialectUnderTest !== 'postgres')
      return this.at(site, this.#named ? 'own.db' : 'crombolo.sqlite')
    const url = new URL(Bun.env.CROMBOLO_POSTGRES_URL as string)
    url.pathname = `${url.pathname}_${this.#run}_${site}`
    return url.toString()
  }

  async make(settings: Record<Site, Settings>): Promise<this> {
    for (const [name, value] of Object.entries(process.env))
      if (value !== undefined && !/^(CROMBOLO_|DATABASE_URL$|NODE_ENV$)/.test(name))
        this.#shell[name] = value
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
        : this.#named
          ? { CROMBOLO_SQLITE_FILE: this.database(site) }
          : {}
    writeFileSync(
      this.at(site, '.env'),
      Object.entries({ ...own, ...settings })
        .map(([name, value]) => `${name}=${value}\n`)
        .join(''),
    )
  }

  /** Runs a command in a folder, as somebody there does: nothing of either site in the shell. */
  async run(folder: string, args: string[], shell: Settings = {}, typed?: string): Promise<Ran> {
    const proc = Bun.spawn(['bun', BIN, ...args], {
      cwd: this.at(folder),
      env: { ...this.#shell, ...shell },
      stdin: typed === undefined ? 'ignore' : new TextEncoder().encode(typed),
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

  /** A site's own database, asked without a command. */
  async rows(site: Site, sql: string): Promise<Array<Record<string, unknown>>> {
    if (dialectUnderTest === 'postgres') {
      const db = new Bun.SQL({ url: this.database(site), max: 1 })
      try {
        return [...(await db.unsafe(sql))]
      } finally {
        await db.close()
      }
    }
    const db = new Database(this.database(site))
    try {
      return db.query(sql).all() as Array<Record<string, unknown>>
    } finally {
      db.close()
    }
  }

  /** The names of the pages and workspaces it holds. */
  async holds(site: Site): Promise<{ pages: string[]; workspaces: string[] }> {
    const names = async (sql: string) =>
      (await this.rows(site, sql)).map((row) => String(row.n)).sort()
    return {
      pages: await names("SELECT text AS n FROM node WHERE text LIKE 'Page %'"),
      workspaces: await names("SELECT name AS n FROM workspace WHERE name LIKE 'Only %'"),
    }
  }

  close() {
    rmSync(this.root, { recursive: true, force: true })
  }
}
