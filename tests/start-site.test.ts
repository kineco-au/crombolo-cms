/**
 * `bun run site <id>`: one command that runs a copy of a site from `sites/`, or
 * scaffolds a starter template and runs that, on localhost or in the compose stack.
 *
 * The property worth holding is the safety one. A demo must never write to a
 * live database, so the dialect and the file are forced rather than resolved
 * from the environment, and a database that already holds content stops the run
 * instead of being migrated into.
 */

import { Database } from 'bun:sqlite'
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../scripts/packages.ts'
import { copySite } from '../scripts/sites.ts'

const SCRIPT = join(ROOT, 'scripts/start-site.ts')
const SANDBOX = join(ROOT, 'output', 'start-site-sites')
const SITES = join(ROOT, 'output', 'start-site-repo-sites')

afterEach(() => {
  rmSync(SANDBOX, { recursive: true, force: true })
  rmSync(SITES, { recursive: true, force: true })
})

/** Runs the script without letting it reach the real `.scaffolds/` or `sites/`. */
function run(args: string[]) {
  return runWith(args, {})
}

function runWith(args: string[], env: Record<string, string>) {
  const proc = Bun.spawnSync(['bun', SCRIPT, ...args], {
    cwd: ROOT,
    env: { ...process.env, CROMBOLO_SCAFFOLDS_DIR: SANDBOX, CROMBOLO_SITES_DIR: SITES, ...env },
  })
  return {
    code: proc.exitCode,
    out: `${proc.stdout.toString()}${proc.stderr.toString()}`,
  }
}

/** A site in the sandboxed `sites/`, with a database that has been used. */
function repoSite(): string {
  const dir = join(SITES, 'example')
  mkdirSync(join(dir, 'content', 'pages'), { recursive: true })
  writeFileSync(join(dir, 'content', 'pages', 'home.ts'), 'export default page(home, {})\n')
  mkdirSync(join(dir, 'media'), { recursive: true })
  mkdirSync(join(dir, 'components'), { recursive: true })
  writeFileSync(
    join(dir, 'site.json'),
    JSON.stringify({ id: 'demo/example', name: 'Example', description: 'an example site' }),
  )
  writeFileSync(join(dir, 'components', 'home.tsx'), '')
  const db = new Database(join(dir, 'crombolo.sqlite'))
  db.run('CREATE TABLE node (id INTEGER PRIMARY KEY)')
  db.run('INSERT INTO node (id) VALUES (1)')
  db.close()
  return dir
}

describe('choosing a site or a template', () => {
  test('lists the catalogue when none is named', () => {
    // The real sites, so the catalogue is what someone in this checkout sees.
    const { code, out } = runWith([], { CROMBOLO_SITES_DIR: join(ROOT, 'sites') })
    expect(code).toBe(0)
    expect(out).toContain('Sites:')
    expect(out).toContain('demo/harbourstone')
    expect(out).toContain('demo/crombolo')
    expect(out).toContain('Templates:')
    expect(out).toContain('basic')
  })

  test('refuses one that does not exist, and says what there is', () => {
    repoSite()
    const { code, out } = run(['demo/nope'])
    expect(code).toBe(1)
    expect(out).toContain('demo/nope')
    expect(out).toContain('demo/example')
    expect(out).toContain('basic')
  })
})

describe('a site in sites/', () => {
  const copy = join(SANDBOX, 'demo-example')

  test('runs from a copy, by id or by directory, and applies its own seed', () => {
    const dir = repoSite()
    for (const name of ['demo/example', 'example']) {
      const { code, out } = run([name, '--dry-run'])
      expect(code).toBe(0)
      expect(out).toContain('would copy')
      expect(out).toContain(join(copy, 'crombolo.sqlite'))
      expect(out).not.toContain(join(dir, 'crombolo.sqlite'))
      expect(out).toContain('--bundle . --publish')
    }
    expect(existsSync(copy)).toBe(false)
  })

  test('copies the files but not what running it left behind', () => {
    const dir = repoSite()
    mkdirSync(join(dir, 'node_modules', 'crombolo'), { recursive: true })
    mkdirSync(join(dir, 'backups'))
    writeFileSync(join(dir, 'backups', '2026-12-18-101500-before-site-import.tgz'), '')
    copySite(dir, copy)
    for (const kept of ['site.json', 'components/home.tsx', 'content/pages/home.ts'])
      expect(existsSync(join(copy, kept))).toBe(true)
    for (const left of ['crombolo.sqlite', 'media', 'node_modules', 'backups'])
      expect(existsSync(join(copy, left))).toBe(false)
  })

  test('keeps the copy between runs, and --fresh replaces it', () => {
    repoSite()
    mkdirSync(copy, { recursive: true })
    writeFileSync(join(copy, 'made-in-the-backoffice.ts'), '')
    const kept = run(['demo/example', '--dry-run'])
    expect(kept.out).toContain('reusing')
    expect(kept.out).not.toContain('would copy')
    const fresh = run(['demo/example', '--fresh', '--dry-run'])
    expect(fresh.out).toContain('would remove')
    expect(fresh.out).toContain('would copy')
    expect(existsSync(join(copy, 'made-in-the-backoffice.ts'))).toBe(true)
  })

  test('--in-place runs the site itself, against its own database', () => {
    // It is meant to be run again and again; only a scaffold expects to be empty.
    const dir = repoSite()
    const { code, out } = run(['demo/example', '--in-place', '--dry-run'])
    expect(code).toBe(0)
    expect(out).toContain('in place')
    expect(out).toContain(join(dir, 'crombolo.sqlite'))
    expect(out).toContain('holds 1 node(s), reused')
    expect(existsSync(copy)).toBe(false)
  })

  test('--in-place --fresh under --dry-run says what it would clear, and clears nothing', () => {
    const dir = repoSite()
    const { code, out } = run(['demo/example', '--in-place', '--fresh', '--dry-run'])
    expect(code).toBe(0)
    expect(out).toContain('would remove')
    expect(existsSync(join(dir, 'crombolo.sqlite'))).toBe(true)
    expect(existsSync(join(dir, 'media'))).toBe(true)
  })
})

describe('the database a demo is allowed to touch', () => {
  const siteDir = join(SANDBOX, 'basic')

  /** A database that looks like a site someone is using. */
  function populate(file: string) {
    mkdirSync(siteDir, { recursive: true })
    const db = new Database(file)
    db.run('CREATE TABLE node (id INTEGER PRIMARY KEY)')
    db.run('INSERT INTO node (id) VALUES (1)')
    db.close()
  }

  test('stops rather than starting against one that holds content', () => {
    populate(join(siteDir, 'crombolo.sqlite'))
    const { code, out } = run(['basic'])
    expect(code).toBe(1)
    expect(out).toContain('already holds 1 node(s)')
    // Named, so the way forward is in the message rather than in the source.
    expect(out).toContain('--reuse')
    expect(out).toContain('--fresh')
  })

  test('says the database is empty when there is no file yet', () => {
    // Scaffolds and then tries to start, which needs a port; the point is what
    // it decided about the database before getting there.
    const { out } = run(['basic', '--dry-run'])
    expect(out).toContain('database empty')
  })

  test('forces SQLite into the site, whatever the environment says', () => {
    // The environment here names a Postgres and a file elsewhere — exactly the
    // shape that would otherwise let a demo migrate a live database.
    const proc = Bun.spawnSync(['bun', SCRIPT, 'basic', '--dry-run'], {
      cwd: ROOT,
      env: {
        ...process.env,
        CROMBOLO_SCAFFOLDS_DIR: SANDBOX,
        CROMBOLO_DB: 'postgres',
        CROMBOLO_POSTGRES_URL: 'postgres://nope@127.0.0.1:1/live',
        CROMBOLO_SQLITE_FILE: '/tmp/somewhere-else.sqlite',
      },
    })
    const out = `${proc.stdout.toString()}${proc.stderr.toString()}`
    expect(out).toContain(join(SANDBOX, 'basic', 'crombolo.sqlite'))
    expect(out).not.toContain('somewhere-else')
    expect(out).not.toContain('postgres://')
  })
})

describe('where a scaffolded site lives', () => {
  const script = readFileSync(SCRIPT, 'utf8')

  test('is gitignored, so a demo is never committed', () => {
    expect(readFileSync(join(ROOT, '.gitignore'), 'utf8')).toMatch(/^\.scaffolds\/$/m)
  })

  test('is not under output/, which the stack masks with a volume', () => {
    // `cms_output:/app/output` hides the host directory inside the container, so
    // a site scaffolded there would be invisible to `--docker`.
    const compose = readFileSync(join(ROOT, 'compose.yaml'), 'utf8')
    expect(compose).toContain('cms_output:/app/output')
    expect(script).toContain("join(ROOT, '.scaffolds')")
  })

  test('matches no workspace glob, so it joins no install', () => {
    const workspaces = (
      JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { workspaces: string[] }
    ).workspaces
    for (const glob of workspaces) expect(glob.startsWith('.scaffolds')).toBe(false)
  })
})

describe('the compose invocation', () => {
  test('changes no service definition, so the default stack is untouched', () => {
    // `compose run -w` carries the working directory, which is why `cms` still
    // says `working_dir: /app/apps/site` and its test still passes.
    expect(readFileSync(join(ROOT, 'compose.yaml'), 'utf8')).toContain(
      'working_dir: /app/apps/site',
    )
  })

  test('refuses a site outside the repository, which the container cannot see', () => {
    const proc = Bun.spawnSync(['bun', SCRIPT, 'basic', '--docker'], {
      cwd: ROOT,
      env: { ...process.env, CROMBOLO_SCAFFOLDS_DIR: '/tmp/outside-the-repo' },
    })
    const out = `${proc.stdout.toString()}${proc.stderr.toString()}`
    expect(proc.exitCode).toBe(1)
    expect(out).toContain('outside the repository')
    rmSync('/tmp/outside-the-repo', { recursive: true, force: true })
  })
})

describe('the container --docker leaves behind', () => {
  test('is left alone by --dry-run, which touches nothing', () => {
    const { code, out } = run(['basic', '--docker', '--dry-run'])
    expect(code).toBe(0)
    expect(out).toContain('--name')
    expect(out).toContain('crombolo-site-basic')
  })

  test('a dry run reports a port already in use, without failing on it', () => {
    const holder = Bun.listen({ hostname: '0.0.0.0', port: 0, socket: { data() {} } })
    try {
      const { code, out } = runWith(['basic', '--docker', '--dry-run'], {
        CROMBOLO_PORT: String(holder.port),
      })
      expect(code).toBe(0)
      expect(out).toContain(`Port ${holder.port} is already in use`)
      expect(out).toContain('crombolo-site-basic')
    } finally {
      holder.stop(true)
    }
  })
})
