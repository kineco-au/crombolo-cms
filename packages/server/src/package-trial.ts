/**
 * Story 1220: the site's packages installed in a folder of their own before a publish that changes
 * them, which is refused where they can't be. docs/workspaces.md, "The site's own code".
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, posix } from 'node:path'
import { heldAsBytes } from '@crombolo/core'
import { saidOfCode } from './held-code.ts'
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

const TARBALL = /\.(tgz|tar\.gz)$/

/** The packages kept as files that a `package.json` names, by path from it. */
export const tarballsNamed = (packageJson: string | null): string[] =>
  foldersNamed(packageJson).filter((path) => TARBALL.test(path))

/** The SHA-512 a `bun.lock` has of a package kept as a file, by its path; undefined where it says none. Pure. */
export function lockedAs(lock: string | null, path: string): string | undefined {
  // Bun writes it as JSON with a comma after each last item.
  const { packages } = jsonOf(lock?.replace(/,(\s*[}\]])/g, '$1') ?? null)
  for (const entry of Object.values(recordOf(packages))) {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string') continue
    const at = /^@?[^@]+@(.+)$/.exec(entry[0])?.[1]?.replace(/^file:/, '')
    const hash: unknown = entry.at(-1)
    if (
      at &&
      posix.normalize(at) === path &&
      typeof hash === 'string' &&
      hash.startsWith('sha512-')
    )
      return hash
  }
  return undefined
}

export interface PackageTrial {
  siteDir: string
  /** The folder these are installed in, by its path in the site; its own where not said. */
  folder?: string
  texts: PackageTexts
  /** The site's own code as the publish leaves it, by path in the site: what these name may be among it. */
  writes?: ReadonlyMap<string, string | null>
  /** Puts the bytes a line names at a path. */
  place?(line: string, target: string): Promise<void>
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

/** What these name that the publish changes, put beside them as it will be; the rest is linked. Pure but for `to`. */
async function putChanged(trial: PackageTrial, to: string, named: readonly string[]) {
  for (const path of named) {
    const own = posix.normalize(posix.join(trial.folder ?? '', path))
    const changed = [...(trial.writes ?? [])].filter(
      ([file]) => file === own || file.startsWith(`${own}/`),
    )
    if (changed.length === 0) continue
    const at = join(to, path)
    const there = join(trial.siteDir, own)
    if (existsSync(there) && statSync(there).isDirectory())
      cpSync(there, at, { recursive: true, filter: (from) => basename(from) !== 'node_modules' })
    for (const [file, text] of changed) {
      const target = join(at, file.slice(own.length))
      rmSync(target, { force: true })
      if (text === null) continue
      mkdirSync(dirname(target), { recursive: true })
      if (heldAsBytes(`site/${file}`, text)) await trial.place?.(text, target)
      else writeFileSync(target, text)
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

async function integrityOf(file: string): Promise<string> {
  const hash = new Bun.CryptoHasher('sha512')
  for await (const piece of Bun.file(file).stream()) hash.update(piece)
  return `sha512-${hash.digest('base64')}`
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
      if (text === null) continue
      if (existsSync(onDisk) && saidOfCode(onDisk) === text) cpSync(onDisk, join(dir, file))
      else if (heldAsBytes(`site/${file}`, text)) await trial.place?.(text, join(dir, file))
      else writeFileSync(join(dir, file), text)
    }
    await putChanged(trial, dir, named)
    putBeside(from, dir, json, named)
    // An install takes one it has had before by what the lockfile says, whatever the file is now.
    for (const path of tarballsNamed(json)) {
      const locked = lockedAs(texts['bun.lock'], path)
      const at = join(dir, path)
      if (locked && existsSync(at) && locked !== (await integrityOf(at)))
        return `Its packages can’t be installed: ${path} isn’t the one bun.lock was made with.`
    }
    return await installFrozen(dir, trial)
  } finally {
    rmSync(own, { recursive: true, force: true })
  }
}

/** The site's package files as they are on disk. */
export function packagesHere(siteDir: string): PackageTexts {
  const read = (file: string) => {
    const at = join(siteDir, file)
    return existsSync(at) ? saidOfCode(at) : null
  }
  return {
    'package.json': read('package.json'),
    'bun.lock': read('bun.lock'),
    'bun.lockb': read('bun.lockb'),
  }
}
