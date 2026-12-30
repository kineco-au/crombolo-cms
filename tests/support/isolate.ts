/**
 * Preloaded before every test run (bunfig.toml), so runs side by side — two
 * containers, a file beside a full suite — share nothing.
 *
 * - **Directories.** The components, media and logs directories the test
 *   environment names are one per run, under `output/test-runs/<run>/`, rather
 *   than the shared `output/test-views` and friends. A process id would not do:
 *   two containers' processes start from the same small numbers.
 * - **Sign-ins.** `crombolo init` and `crombolo login` keep one, so they go to
 *   a credentials file under the run's directory, never the keychain or
 *   `~/.crombolo/credentials`.
 * - **The Postgres database.** Each run creates a database of its own from the
 *   configured one, and drops it afterwards. Resetting one shared schema made
 *   two Postgres runs at once trample each other. A database a killed run left
 *   behind is dropped by a later run once it is six hours old.
 *
 * It also settles what the servers answered after each test (story 948, `answers.ts`).
 */
import { afterAll, afterEach } from 'bun:test'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { settleAboutMain } from './about-main.ts'
import { settleAnswers } from './answers.ts'

const run = `${Math.floor(Date.now() / 1000)}_${crypto.randomUUID().slice(0, 8)}`
Bun.env.CROMBOLO_TEST_RUN = run

const root = join(process.cwd(), 'output', 'test-runs', run)
const SHARED: Record<string, string> = {
  CROMBOLO_COMPONENTS_DIR: 'views',
  CROMBOLO_MEDIA_DIR: 'media',
  CROMBOLO_LOGS_DIR: 'logs',
}
for (const [variable, name] of Object.entries(SHARED)) {
  // Only the test environment's shared defaults; a value somebody chose stands.
  if (!Bun.env[variable]?.startsWith('output/test-')) continue
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  Bun.env[variable] = dir
}
// Sign-ins a test makes go to a file of the run's own, never the keychain or ~/.crombolo.
if (!Bun.env.CROMBOLO_CREDENTIALS_FILE) {
  mkdirSync(root, { recursive: true })
  Bun.env.CROMBOLO_CREDENTIALS = 'file'
  Bun.env.CROMBOLO_CREDENTIALS_FILE = join(root, 'credentials')
}
process.on('exit', () => rmSync(root, { recursive: true, force: true }))

async function settle(): Promise<void> {
  settleAboutMain()
  const problems = await settleAnswers()
  if (problems.length > 0)
    throw new Error(`\n${problems.join('\n\n')}\n(docs/testing.md, "Refusals and server errors")`)
}
afterEach(settle)
// What a file's own afterAll sent, or answered after its last test.
afterAll(settle)

const STALE_SECONDS = 6 * 60 * 60

async function isolatePostgres(): Promise<void> {
  const base = Bun.env.CROMBOLO_POSTGRES_URL ?? Bun.env.DATABASE_URL
  if ((Bun.env.CROMBOLO_DB ?? 'sqlite') !== 'postgres' || !base) return
  const url = new URL(base)
  const name = `${url.pathname.slice(1) || 'crombolo_test'}_${run}`
  const { SQL } = await import('bun')
  const admin = new SQL({ url: base, max: 1 })
  try {
    const now = Math.floor(Date.now() / 1000)
    const existing = (await admin.unsafe(
      "SELECT datname FROM pg_database WHERE datname LIKE '%\\_%\\_%' ESCAPE '\\'",
    )) as Array<{ datname: string }>
    for (const { datname } of existing) {
      const started = Number(/_(\d{10})_[0-9a-f]{8}$/.exec(datname)?.[1])
      if (started && now - started > STALE_SECONDS)
        await admin.unsafe(`DROP DATABASE IF EXISTS "${datname}"`).catch(() => {})
    }
    await admin.unsafe(`CREATE DATABASE "${name}"`)
  } finally {
    await admin.close()
  }
  url.pathname = `/${name}`
  Bun.env.CROMBOLO_POSTGRES_URL = url.toString()
  afterAll(async () => {
    // Six shards dropping their databases at once can outlast a hook's time, which
    // failed a run that had passed (story 231). One still left is dropped by a later
    // run once it is stale, so the run doesn't wait past a few seconds for it.
    const cleanup = new SQL({ url: base, max: 1 })
    const drop = cleanup
      .unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
      .catch(() => {})
      .finally(() => cleanup.close().catch(() => {}))
    await Promise.race([drop, Bun.sleep(8_000)])
  })
}

await isolatePostgres()
