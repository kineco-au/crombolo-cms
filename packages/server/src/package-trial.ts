/**
 * Story 1220: the site's packages installed in a folder of their own before a publish that changes
 * them, which is refused where they can't be. docs/workspaces.md, "The site's own code".
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { PACKAGE_FILES, type PackageTexts } from './published-code.ts'

export const TRIAL_LIMIT_MS = 10 * 60_000
/** A folder a server stopped in the middle of a trial left is taken away after this long. */
const LEFT_MS = 60 * 60_000

export const TRIED_TOO_LONG = 'Its packages were not installed within ten minutes.'
export const TRIAL_STOPPED = 'The site stopped while it tried the packages. Publish it again.'
export const PACKAGES_CHANGED = 'The site’s packages were changed meanwhile. Publish it again.'

export const TRIED_CHANGED = 'It was changed while its packages were tried. Publish it again.'

/** Whether what refused a publish is no fault of the change: a scheduled one is looked at again. */
export const triedAgain = (blockers: readonly string[]): boolean =>
  blockers.some((b) => b.endsWith(TRIAL_STOPPED) || b.endsWith(PACKAGES_CHANGED))

const recordOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

function jsonOf(text: string | null): Record<string, unknown> {
  try {
    return recordOf(JSON.parse(text ?? ''))
  } catch {
    return {}
  }
}

const DEPENDENCIES = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
  'overrides',
  'resolutions',
]

/** The files and folders beside a `package.json` that an install from it reads, by path from it. */
export function foldersNamed(packageJson: string | null): string[] {
  const json = jsonOf(packageJson)
  const local = DEPENDENCIES.flatMap((field) => Object.values(recordOf(json[field])))
    .filter((spec) => typeof spec === 'string')
    .flatMap((spec) => {
      const path = spec.replace(/^file:/, '')
      return spec.startsWith('file:') || /^\.\.?\//.test(spec) ? [path] : []
    })
  const patches = Object.values(recordOf(json.patchedDependencies)).filter(
    (path) => typeof path === 'string',
  )
  return [
    ...new Set(
      [...local, ...patches]
        .filter((path) => !posix.isAbsolute(path))
        .map((path) => posix.normalize(path).replace(/\/$/, ''))
        .filter((path) => path !== '.' && !/^(\.\.\/)*\.\.$/.test(path)),
    ),
  ].sort()
}

/** How many folders above the site the furthest of these is in. */
export const upFrom = (paths: readonly string[]): number =>
  Math.max(0, ...paths.map((path) => path.split('/').filter((part) => part === '..').length))

/** The patterns of a `package.json`'s own workspaces. */
function workspacePatterns(packageJson: string | null): string[] {
  const { workspaces } = jsonOf(packageJson)
  const listed = Array.isArray(workspaces) ? workspaces : recordOf(workspaces).packages
  return Array.isArray(listed) ? listed.filter((p): p is string => typeof p === 'string') : []
}

/** Why an install failed, from what it printed, in one sentence. */
export function installFailed(printed: string, dir: string): string {
  const lines = printed
    .replaceAll(dir, 'the site’s folder')
    .replace(/\/\/[^/@\s]+@/g, '//')
    .split('\n')
    // What isn't text, as where a registry answers something else.
    .map((line) =>
      line
        .replace(/[^\p{L}\p{M}\p{N}\p{P}\p{S} ]/gu, '')
        .trim()
        .slice(0, 300),
    )
    .filter((line) => line !== '')
  const errors = lines.filter((line) => line.startsWith('error:'))
  const said = (errors.length > 0 ? errors : lines)
    .slice(-5)
    .map((line) => line.replace(/^error:\s*/, '').replace(/\.$/, ''))
    .join('; ')
  return `Its packages can’t be installed${said ? `: ${said}` : ''}.`
}

export interface PackageTrial {
  siteDir: string
  /** The folder these are installed in, by its path in the site; its own where not said. */
  folder?: string
  texts: PackageTexts
  /** The site stops. */
  signal?: AbortSignal
  limitMs?: number
}

/** What an install reads of the site beside its package files, put beside them in `to`. */
function putBeside(siteDir: string, to: string, packageJson: string | null, named: string[]) {
  const link = (path: string) => {
    const from = join(siteDir, path)
    const at = join(to, path)
    if (!existsSync(from) || existsSync(at)) return
    mkdirSync(dirname(at), { recursive: true })
    symlinkSync(from, at)
  }
  for (const path of ['.npmrc', 'bunfig.toml', ...named]) link(path)
  // Not linked: an install writes in a workspace's own folder.
  for (const pattern of workspacePatterns(packageJson)) {
    if (pattern.startsWith('!') || pattern.includes('..')) continue
    const found = new Bun.Glob(`${pattern.replace(/\/$/, '')}/package.json`)
    for (const path of found.scanSync({ cwd: siteDir })) {
      if (path.includes('node_modules/') || existsSync(join(to, path))) continue
      mkdirSync(dirname(join(to, path)), { recursive: true })
      cpSync(join(siteDir, path), join(to, path))
    }
  }
}

function sweep(trials: string): void {
  if (!existsSync(trials)) return
  for (const name of readdirSync(trials)) {
    const left = join(trials, name)
    if (Date.now() - (statSync(left, { throwIfNoEntry: false })?.mtimeMs ?? 0) > LEFT_MS)
      rmSync(left, { recursive: true, force: true })
  }
}

/** `bun install` from a folder's lockfile, running no package's scripts: why it failed, or undefined. */
export async function installFrozen(
  dir: string,
  trial: Pick<PackageTrial, 'signal' | 'limitMs'>,
): Promise<string | undefined> {
  if (trial.signal?.aborted) return TRIAL_STOPPED
  const limit = AbortSignal.timeout(trial.limitMs ?? TRIAL_LIMIT_MS)
  const run = Bun.spawn([process.execPath, 'install', '--frozen-lockfile', '--ignore-scripts'], {
    cwd: dir,
    stdout: 'pipe',
    stderr: 'pipe',
    signal: trial.signal ? AbortSignal.any([limit, trial.signal]) : limit,
    killSignal: 'SIGKILL',
  })
  const [out, err, code] = await Promise.all([
    new Response(run.stdout).text(),
    new Response(run.stderr).text(),
    run.exited,
  ])
  if (code === 0) return undefined
  if (trial.signal?.aborted) return TRIAL_STOPPED
  if (limit.aborted) return TRIED_TOO_LONG
  return installFailed(`${err}\n${out}`, dir)
}

/** Why these packages can't be installed, or undefined; nothing of the site is written. */
export async function tryPackages(trial: PackageTrial): Promise<string | undefined> {
  const { siteDir, texts } = trial
  const from = join(siteDir, trial.folder ?? '')
  const json = texts['package.json']
  // With no package.json there is nothing to install.
  if (json === null) return undefined
  const trials = join(siteDir, '.crombolo', 'trying')
  sweep(trials)
  const own = join(trials, crypto.randomUUID())
  const named = foldersNamed(json)
  // As deep as what it names above the site, which goes above it here too.
  const dir = join(own, ...Array.from({ length: upFrom(named) }, () => 'in'), 'site')
  try {
    mkdirSync(dir, { recursive: true })
    for (const file of PACKAGE_FILES) {
      const text = texts[file]
      const onDisk = join(from, file)
      // As it is, where nothing changes it: `bun.lockb` is no text.
      if (text !== null && existsSync(onDisk) && readFileSync(onDisk, 'utf8') === text)
        cpSync(onDisk, join(dir, file))
      else if (text !== null) writeFileSync(join(dir, file), text)
    }
    putBeside(from, dir, json, named)
    return await installFrozen(dir, trial)
  } finally {
    rmSync(own, { recursive: true, force: true })
  }
}

/** The site's package files as they are on disk. */
export function packagesHere(siteDir: string): PackageTexts {
  const read = (file: string) => {
    const at = join(siteDir, file)
    return existsSync(at) ? readFileSync(at, 'utf8') : null
  }
  return {
    'package.json': read('package.json'),
    'bun.lock': read('bun.lock'),
    'bun.lockb': read('bun.lockb'),
  }
}
