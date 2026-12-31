/** Site folders of their own on the database under test, which a backup and a restore take whole. */

import { expect } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pgTools } from '@crombolo/server'
import { dialectUnderTest } from './db.ts'
import { commandLive } from './published.ts'
import { SCHEMA_TS } from './schema-files.ts'

const dirs: string[] = []
const databases: string[] = []

/** For a file's `afterAll`. */
export async function removeSites(): Promise<void> {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
  if (databases.length === 0) return
  const { SQL } = await import('bun')
  const admin = new SQL({ url: Bun.env.CROMBOLO_POSTGRES_URL as string, max: 1 })
  for (const name of databases)
    await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {})
  await admin.close()
}

export const tempDir = (name: string) => {
  const dir = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  dirs.push(dir)
  return dir
}

/** Whether this run can take a Postgres backup: pg_dump here, or Docker to run it in. */
export const postgresTools =
  dialectUnderTest === 'postgres' &&
  (await pgTools().then(
    () => true,
    () => false,
  ))

/** A database of the site's own on Postgres, which a restore may replace whole. */
async function siteDatabase(): Promise<string> {
  const base = new URL(Bun.env.CROMBOLO_POSTGRES_URL as string)
  const name = `${base.pathname.slice(1)}_backup_${crypto.randomUUID().slice(0, 8)}`
  const { SQL } = await import('bun')
  const admin = new SQL({ url: base.toString(), max: 1 })
  await admin.unsafe(`CREATE DATABASE "${name}"`)
  await admin.close()
  databases.push(name)
  base.pathname = `/${name}`
  return base.toString()
}

export interface Site {
  dir: string
  env: Record<string, string>
  run(...args: string[]): { code: number; out: string; err: string }
  json<T>(...args: string[]): T
}

/** A site folder on the database under test, driven through the CLI. */
export async function site(dialect = dialectUnderTest): Promise<Site> {
  const dir = tempDir('backup-site')
  writeFileSync(join(dir, 'crombolo.config.ts'), 'export default {}\n')
  mkdirSync(join(dir, 'schema'), { recursive: true })
  writeFileSync(join(dir, 'schema', 'schema.ts'), SCHEMA_TS)
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    CROMBOLO_DB: dialect,
    CROMBOLO_SQLITE_FILE: join(dir, 'crombolo.sqlite'),
    CROMBOLO_SCHEMA_DIR: join(dir, 'schema'),
    CROMBOLO_COMPONENTS_DIR: join(dir, 'components'),
    CROMBOLO_MEDIA_DIR: join(dir, 'media'),
    CROMBOLO_LOGS_DIR: join(dir, 'logs'),
    CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
    CROMBOLO_CREDENTIALS: 'file',
    CROMBOLO_CREDENTIALS_FILE: join(dir, 'credentials'),
    ...(dialect === 'postgres' ? { CROMBOLO_POSTGRES_URL: await siteDatabase() } : {}),
  }
  const run = (...args: string[]) => {
    return commandLive(args, { cwd: dir, env })
  }
  const json = <T>(...args: string[]): T => {
    const result = run(...args, '-o', 'json')
    expect(result.code, `${args.join(' ')}\n${result.out}${result.err}`).toBe(0)
    return JSON.parse(result.out) as T
  }
  return { dir, env, run, json }
}

export const ok = (site: Site, ...args: string[]) => {
  const result = site.run(...args)
  expect(result.code, `${args.join(' ')}\n${result.out}${result.err}`).toBe(0)
  return result.out
}

/** Runs a command that is killed the `nth` time it reaches a point (`stops-command.ts`). */
export async function killedAt(s: Site, point: string, nth: number, ...args: string[]) {
  const child = Bun.spawn(
    [process.execPath, join(import.meta.dir, 'stops-command.ts'), point, `${nth}`, ...args],
    { cwd: s.dir, env: s.env, stdout: 'pipe', stderr: 'pipe' },
  )
  const [out, err] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ])
  await child.exited
  expect(child.signalCode, `${out}${err}`).toBe('SIGKILL')
}
