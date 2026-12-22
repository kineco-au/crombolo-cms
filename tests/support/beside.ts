/**
 * A second site running beside the first in one test (stories 458, 730). On Postgres each
 * test's site resets the run's one database, so the second is given a database of its own on
 * the same server.
 */
import { dialectUnderTest } from './db.ts'

/** The runs' databases a second site was given one beside, each dropped once the file is done. */
const besides = new Set<string>()

export async function dropBesides(): Promise<void> {
  for (const base of besides) {
    const admin = new Bun.SQL({ url: base, max: 1 })
    await admin
      .unsafe(`DROP DATABASE IF EXISTS "${new URL(base).pathname.slice(1)}_beside" WITH (FORCE)`)
      .catch(() => {})
      .finally(() => admin.close().catch(() => {}))
  }
}

/** Runs `make`, which starts a site, on a database of its own beside the run's. */
export async function beside<T>(make: () => Promise<T>): Promise<T> {
  if (dialectUnderTest !== 'postgres') return make()
  const url = new URL(Bun.env.CROMBOLO_POSTGRES_URL ?? Bun.env.DATABASE_URL ?? '')
  const name = `${url.pathname.slice(1)}_beside`
  const admin = new Bun.SQL({ url: url.toString(), max: 1 })
  try {
    const found = await admin.unsafe(`SELECT 1 FROM pg_database WHERE datname = '${name}'`)
    if (found.length === 0) await admin.unsafe(`CREATE DATABASE "${name}"`)
  } finally {
    await admin.close()
  }
  besides.add(url.toString())
  const was = Bun.env.CROMBOLO_POSTGRES_URL
  Bun.env.CROMBOLO_POSTGRES_URL = Object.assign(new URL(url), { pathname: `/${name}` }).toString()
  try {
    return await make()
  } finally {
    if (was === undefined) delete Bun.env.CROMBOLO_POSTGRES_URL
    else Bun.env.CROMBOLO_POSTGRES_URL = was
  }
}
