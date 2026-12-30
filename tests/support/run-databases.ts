/**
 * The Postgres databases a test run makes, by name, and dropping them (story 1160).
 *
 * A run is `<time>_<id>`, or `<time>_<id>_<n>` for one of the processes `scripts/test-parallel.ts`
 * starts, and its database `crombolo_test_<run>`. What a test makes beside that begins with its
 * name. Nothing of another form is ever dropped: a site's own database may be on the same server.
 */
const RUN = /^\d{10}_[0-9a-f]{8}(?:_\d+)?$/
const DATABASE = /^crombolo_test_(\d{10})_[0-9a-f]{8}(?:_[0-9a-z_]+)?$/
const STALE_SECONDS = 6 * 60 * 60

const seconds = () => Math.floor(Date.now() / 1000)

/** Names what `scripts/test-parallel.ts` gives each process it starts: its run. */
export const RUN_GIVEN = 'CROMBOLO_TEST_RUN_GIVEN'

export const newRun = (): string => `${seconds()}_${crypto.randomUUID().slice(0, 8)}`

export const isRun = (run: string | undefined): run is string => RUN.test(run ?? '')

export const databaseOf = (run: string): string => `crombolo_test_${run}`

/** Whether a database is the run's, or one of its processes', or was made beside one of those. */
export function isOfRun(name: string, run: string): boolean {
  if (!isRun(run) || !DATABASE.test(name)) return false
  return name === databaseOf(run) || name.startsWith(`${databaseOf(run)}_`)
}

/** Whether a run that was killed left it, six hours ago or more. */
export function isStale(name: string, now = seconds()): boolean {
  const started = DATABASE.exec(name)?.[1]
  return started !== undefined && now - Number(started) > STALE_SECONDS
}

async function databases(sql: Bun.SQL, which: (name: string) => boolean): Promise<string[]> {
  const all = (await sql.unsafe('SELECT datname FROM pg_database')) as { datname: string }[]
  return all.map((row) => row.datname).filter(which)
}

/** Drops what killed runs left. One somebody is in stays. */
export async function dropStale(sql: Bun.SQL): Promise<void> {
  for (const name of await databases(sql, (name) => isStale(name)))
    await sql.unsafe(`DROP DATABASE IF EXISTS "${name}"`).catch(() => {})
}

/** Drops every database of a run, whoever is in it, and answers those still there. */
export async function dropRun(url: string, run: string): Promise<string[]> {
  const sql = new Bun.SQL({ url, max: 1 })
  const ofRun = () => databases(sql, (name) => isOfRun(name, run))
  try {
    let left = await ofRun()
    for (let tries = 0; left.length > 0 && tries < 2; tries++) {
      for (const name of left)
        await sql.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {})
      left = await ofRun()
    }
    return left
  } finally {
    await sql.close().catch(() => {})
  }
}

/** The server a run's databases are on, or nothing where it runs on SQLite. */
export function testServer(env: Record<string, string | undefined>): string | undefined {
  if (env.CROMBOLO_DB !== 'postgres') return undefined
  return env.CROMBOLO_POSTGRES_URL ?? env.DATABASE_URL
}
