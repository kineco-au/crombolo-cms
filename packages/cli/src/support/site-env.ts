/**
 * Each site's own settings, for a command given another site's folder (story 1264). Bun reads the
 * `.env` files of the folder a command starts in and of no other, so the environment is made what
 * it would be in the folder of whichever site is asked.
 */
import { realpathSync } from 'node:fs'
import { CliError } from '../errors.ts'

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

/**
 * What names one site's database, or opens what one site seals: whether the shell's value for it
 * may be meant for the other site. Each is a case of its own, so that one can be let through.
 */
const ONE_SITES: Record<string, (value: string, theirs: Env) => boolean> = {
  CROMBOLO_DB: () => true,
  CROMBOLO_POSTGRES_URL: () => true,
  DATABASE_URL: () => true,
  CROMBOLO_SQLITE_FILE: () => true,
  CROMBOLO_SECRET_KEY: () => true,
}

/** Which of those the shell alone sets, and the other folder's files don't set the same. */
export const nobodysOwn = (shell: Env, theirs: Env): string[] =>
  Object.entries(ONE_SITES)
    .filter(([name, refused]) => {
      const value = shell[name]
      return value && value !== theirs[name] && refused(value, theirs)
    })
    .map(([name]) => name)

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

const environments = new Map<string, Env>()
let current = real(process.cwd())
/** The shell's own, and what the command started with; found once another folder is asked for. */
let started: { shell: Env; env: Env } | undefined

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
  started ??= { shell: shellAlone(current, env), env }
  return started
}

const clear = new Set<string>()

/**
 * Refuses another site's folder where the shell itself names a database or a secret key, as
 * nobody can say which of the two sites it is for. Asked before anything is read of either.
 */
export function refuseShellsOwn(site: { name: string; path: string }): void {
  const dir = real(site.path)
  if (dir === current || clear.has(dir)) return
  const { shell } = asStarted()
  const names = Object.keys(ONE_SITES).some((name) => shell[name])
    ? nobodysOwn(shell, filesGive(dir, shell))
    : []
  if (names.length === 0) {
    clear.add(dir)
    return
  }
  const one = names.length === 1
  throw new CliError(
    'refused',
    `${names.join(' and ')} ${one ? 'is' : 'are'} set in the shell and ${site.name}'s own settings don't say the same, so it isn't clear which site ${one ? 'it is' : 'they are'} for.`,
    { hint: `Unset ${one ? 'it' : 'them'} for this command, or run the command in ${site.path}.` },
  )
}

/** Makes the environment what it is in the site's folder, until another's is asked for. */
export function useSettingsOf(site: string): void {
  const dir = real(site)
  if (dir === current) return
  const now: Env = { ...process.env }
  const { shell, env: first } = asStarted()
  const env = environments.get(dir) ?? environmentFor(readIn(dir, shell), first)
  environments.set(current, now)
  for (const name of Object.keys(process.env)) if (env[name] === undefined) delete process.env[name]
  for (const [name, value] of Object.entries(env))
    if (value !== undefined && process.env[name] !== value) process.env[name] = value
  current = dir
}
