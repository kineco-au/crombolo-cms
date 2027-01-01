/**
 * Each site's own settings, for a command given another site's folder (story 1264). Bun reads the
 * `.env` files of the folder a command starts in and of no other, so the environment is made what
 * it would be in the folder of whichever site is asked.
 */
import { existsSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'

type Env = Record<string, string | undefined>

/** The person's, naming what this command does and as whom, wherever it is run: never the other site's. */
const THE_COMMANDS = [
  'CROMBOLO_PROFILE',
  'CROMBOLO_PROFILE_URL',
  'CROMBOLO_PROFILE_ENVIRONMENT',
  'CROMBOLO_PROFILES_FILE',
  'CROMBOLO_WORKSPACE',
  'CROMBOLO_CREDENTIALS',
  'CROMBOLO_CREDENTIALS_FILE',
  'CROMBOLO_ACTOR',
  'CROMBOLO_DEBUG',
  'CROMBOLO_BUNDLE_PASSPHRASE',
]

/** What only one site can have: its database, and the key to what it seals. */
const ONE_SITES = new Set([
  'CROMBOLO_DB',
  'CROMBOLO_POSTGRES_URL',
  'DATABASE_URL',
  'CROMBOLO_SQLITE_FILE',
  'CROMBOLO_SECRET_KEY',
])

/**
 * What the shell gives the site in `dir`. A database or a secret key is for the site the command
 * is run in, `ranIn`. Where it is run in none, nothing but the named site can be meant.
 */
export const shellFor = (shell: Env, dir: string, ranIn: string | undefined): Env =>
  ranIn === undefined || ranIn === dir
    ? shell
    : Object.fromEntries(Object.entries(shell).filter(([name]) => !ONE_SITES.has(name)))

/**
 * What the shell alone gave: `env` without each value that is as this folder's files give it.
 * `named` is what those files give by themselves, `given` what they and the shell give together.
 */
export function shellsOwn(env: Env, named: Env, given: Env): Env {
  return Object.fromEntries(
    Object.entries(env).filter(([name, value]) => !(name in named) || given[name] !== value),
  )
}

/** The environment in the other folder, keeping what is the command's own from `now`. */
export function environmentFor(there: Env, now: Env): Env {
  const kept = THE_COMMANDS.map((name) => [name, now[name]] as const)
  return { ...there, ...Object.fromEntries(kept) }
}

/** The environment Bun makes in a folder, from its `.env` files and `env`. */
function readIn(dir: string, env: Env): Env {
  const proc = Bun.spawnSync(
    [process.execPath, '-e', 'process.stdout.write("\\n" + JSON.stringify(process.env))'],
    { cwd: dir, env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' },
  )
  if (!proc.success) throw new Error(`The settings in ${dir} could not be read: ${proc.stderr}`)
  return JSON.parse(proc.stdout.toString().split('\n').at(-1) as string)
}

const real = (dir: string) => {
  try {
    return realpathSync(dir)
  } catch {
    return dir
  }
}

/** The site whose folder `dir` is, or is inside. */
function siteAround(dir: string): string | undefined {
  if (existsSync(join(dir, 'crombolo.config.ts'))) return dir
  return dirname(dir) === dir ? undefined : siteAround(dirname(dir))
}

const environments = new Map<string, Env>()
const startedIn = real(process.cwd())
let current = startedIn
let actsHere = false
/** Found once another folder is asked for: the shell's own, and what the command started with. */
let started: { shell: Env; env: Env; ranIn: string | undefined } | undefined

/** For a command that acts on this folder beside another, whether or not a site is here yet. */
export function thisFolderToo(): void {
  actsHere = true
}

/** What a folder's files give by themselves. */
function filesGive(dir: string, env: Env): Env {
  const mode = env.NODE_ENV === undefined ? {} : { NODE_ENV: env.NODE_ENV }
  const given = readIn(dir, mode)
  for (const name of Object.keys(mode)) delete given[name]
  return given
}

function shellAlone(dir: string, env: Env): Env {
  const named = filesGive(dir, env)
  const without = Object.entries(env).filter(([name]) => !(name in named))
  return shellsOwn(env, named, readIn(dir, Object.fromEntries(without)))
}

/** Asked before the first other folder is entered, while the environment is as it was at the start. */
const asStarted = () => {
  const env: Env = { ...process.env }
  started ??= {
    shell: shellAlone(current, env),
    env,
    ranIn: actsHere ? startedIn : siteAround(startedIn),
  }
  return started
}

/** Makes the environment what it is in the site's folder, until another's is asked for. */
export function useSettingsOf(site: string): void {
  const dir = real(site)
  if (dir === current) return
  const now: Env = { ...process.env }
  const { shell, env: first, ranIn } = asStarted()
  const env =
    environments.get(dir) ?? environmentFor(readIn(dir, shellFor(shell, dir, ranIn)), first)
  environments.set(current, now)
  for (const name of Object.keys(process.env)) if (env[name] === undefined) delete process.env[name]
  for (const [name, value] of Object.entries(env))
    if (value !== undefined && process.env[name] !== value) process.env[name] = value
  current = dir
}
