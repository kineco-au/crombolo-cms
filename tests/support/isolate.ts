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
 * - **The Postgres database.** Each run creates a database of its own on the
 *   configured one's server, and drops it afterwards with any a test made beside it
 *   (`run-databases.ts`). Resetting one shared schema made two Postgres runs at once
 *   trample each other. What a killed run left behind is dropped by a later run once
 *   it is six hours old.
 *
 * It also settles what the servers answered after each test (story 948, `answers.ts`), and what
 * waited for a SQLite transaction that waited for it (story 1263, `stalled-waits.ts`), and what
 * asked a file store for something inside a transaction (story 1314, `store-in-transaction.ts`).
 */
import { afterAll, afterEach } from 'bun:test'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { settleAboutMain } from './about-main.ts'
import { settleAnswers } from './answers.ts'
import {
  databaseOf,
  dropRun,
  dropStale,
  isRun,
  newRun,
  RUN_GIVEN,
  testServer,
} from './run-databases.ts'
import { stalledWaits } from './stalled-waits.ts'
import { storesAsked } from './store-in-transaction.ts'

const given = Bun.env[RUN_GIVEN]
// A `bun test` that a test starts is a run of its own.
delete Bun.env[RUN_GIVEN]
const run = isRun(given) ? given : newRun()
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
  const stalled = stalledWaits()
  const asked = storesAsked()
  const problems = await settleAnswers()
  if (stalled.length > 0)
    throw new Error(`\n${stalled.join('\n\n')}\n(docs/testing.md, "A connection waited for")`)
  if (asked.length > 0)
    throw new Error(
      `\n${asked.join('\n\n')}\n(docs/testing.md, "A file store asked inside a transaction")`,
    )
  if (problems.length > 0)
    throw new Error(`\n${problems.join('\n\n')}\n(docs/testing.md, "Refusals and server errors")`)
}
afterEach(settle)
// What a file's own afterAll sent, or answered after its last test.
afterAll(settle)

async function isolatePostgres(): Promise<void> {
  const base = testServer(Bun.env)
  if (!base) return
  const { SQL } = await import('bun')
  const admin = new SQL({ url: base, max: 1 })
  try {
    await dropStale(admin)
    await admin.unsafe(`CREATE DATABASE "${databaseOf(run)}"`)
  } finally {
    await admin.close()
  }
  const url = new URL(base)
  url.pathname = `/${databaseOf(run)}`
  Bun.env.CROMBOLO_POSTGRES_URL = url.toString()
  afterAll(async () => {
    // Six shards dropping their databases at once can outlast a hook's time, which
    // failed a run that had passed (story 231). What is still left is dropped by
    // `scripts/test-parallel.ts` once every process has ended, or by a later run.
    await Promise.race([dropRun(base, run).catch(() => {}), Bun.sleep(8_000)])
  })
}

await isolatePostgres()
