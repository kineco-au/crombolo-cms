/**
 * `pg_dump` and `pg_restore` for a Postgres backup (story 637): the machine's own when they
 * are as new as the server, else the same tools in a `postgres:<major>` image when Docker
 * runs, else a refusal saying what to install. docs/operations.md, "Backing up and restoring".
 */
import { connect } from '@crombolo/data'
import { setting } from './settings.ts'

export class PgToolsMissingError extends Error {
  constructor(readonly major: number | undefined) {
    const version = major ? ` ${major}` : ''
    super(
      `Backing up Postgres needs pg_dump and pg_restore${version ? ` from PostgreSQL${version} or later` : ''}, or Docker to run them in: install the PostgreSQL${version} client tools (\`brew install postgresql${major ? `@${major}` : ''}\`, or \`apt install postgresql-client${major ? `-${major}` : ''}\`), or start Docker.`,
    )
  }
}

export interface PgTools {
  /** `local` runs the machine's own; `docker` runs them in a `postgres` image. */
  via: 'local' | 'docker'
  major: number
  /** The command that runs `tool` with `args` against the site's database, which it is given as `PGURL`. */
  command(
    tool: 'pg_dump' | 'pg_restore',
    args: readonly string[],
  ): { argv: string[]; env: Record<string, string> }
}

/** The site's Postgres connection string. */
export function postgresUrl(): string {
  const url = setting('CROMBOLO_POSTGRES_URL') ?? setting('DATABASE_URL')
  if (!url) throw new Error('CROMBOLO_POSTGRES_URL is not set.')
  return url
}

const majorOf = (text: string): number | undefined => {
  const found = /(\d+)(?:\.\d+)?/.exec(text)
  return found ? Number(found[1]) : undefined
}

/** The server's major version, read through the dialect. */
export async function serverMajor(url: string): Promise<number> {
  const db = await connect({ dialect: 'postgres', url, poolSize: 1 })
  try {
    const [row] = await db.query<{ version: string | number }>(db.dialect.serverVersion)
    return Math.floor(Number(row?.version) / 10000)
  } finally {
    await db.close()
  }
}

async function output(argv: string[]): Promise<{ code: number; text: string }> {
  try {
    const proc = Bun.spawn(argv, { stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' })
    const timer = setTimeout(() => proc.kill(), 15_000)
    const [text, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited])
    clearTimeout(timer)
    return { code, text }
  } catch {
    return { code: -1, text: '' }
  }
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/**
 * How a container reaches the database: the host's network on Linux, where that is the
 * machine's own; `host.docker.internal` for a server on this machine elsewhere, where the
 * container runs in a VM.
 */
export function dockerReach(
  url: string,
  platform = process.platform,
): { flags: string[]; url: string } {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return { flags: [], url }
  }
  if (!LOCAL_HOSTS.has(parsed.hostname)) return { flags: [], url }
  if (platform === 'linux') return { flags: ['--network', 'host'], url }
  parsed.hostname = 'host.docker.internal'
  return { flags: [], url: parsed.toString() }
}

/** The tools to back up and restore the site's Postgres with, or a refusal naming what to install. */
export async function pgTools(url: string = postgresUrl()): Promise<PgTools> {
  const PATH = process.env.PATH ?? ''
  const local = Bun.which('pg_dump', { PATH }) && Bun.which('pg_restore', { PATH })
  const docker = Bun.which('docker', { PATH })
  if (!local && !docker) throw new PgToolsMissingError(undefined)
  const major = await serverMajor(url)
  if (local) {
    const have = majorOf((await output(['pg_dump', '--version'])).text)
    if (have !== undefined && have >= major)
      return {
        via: 'local',
        major,
        command: (tool, args) => ({ argv: [tool, ...args, '--dbname', url], env: {} }),
      }
  }
  if (docker && (await output(['docker', 'info', '--format', '{{.ServerVersion}}'])).code === 0) {
    const reach = dockerReach(url)
    return {
      via: 'docker',
      major,
      command: (tool, args) => ({
        argv: [
          'docker',
          'run',
          '--rm',
          '-i',
          ...reach.flags,
          '-e',
          'PGURL',
          `postgres:${major}`,
          'sh',
          '-c',
          `exec ${tool} ${args.map((arg) => `'${arg.replaceAll("'", "'\\''")}'`).join(' ')} --dbname="$PGURL"`,
        ],
        env: { PGURL: reach.url },
      }),
    }
  }
  throw new PgToolsMissingError(major)
}
