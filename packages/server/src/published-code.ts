/** Story 1220: what publishing or undoing a change's own code asks of the site, by what it writes. */

/** The files `bun install` reads, by their path in the site. */
const PACKAGE_FILE = 'package.json'
const LOCKFILES = new Set(['bun.lock', 'bun.lockb'])

export const PACKAGE_FILES = ['package.json', 'bun.lock', 'bun.lockb'] as const
/** The text of each file packages are installed from; null for one the site hasn't. */
export type PackageTexts = Record<(typeof PACKAGE_FILES)[number], string | null>

/** What of `package.json` no install reads; any other field may change what is installed. */
const NOT_INSTALLED_FROM = new Set([
  'name',
  'version',
  'private',
  'description',
  'keywords',
  'license',
  'author',
  'homepage',
  'repository',
  'type',
  'scripts',
  'crombolo',
])

const SITE = 'site/'

const listed = new Intl.ListFormat('en-GB')

/** An extension's own folder, which has packages of its own. */
const EXTENSION_PACKAGES = /^(extensions\/[^/]+)\/(package\.json|bun\.lockb?)$/

export const isExtensionPackageFile = (path: string): boolean => EXTENSION_PACKAGES.test(path)

/** The folder a package file is installed in, by path in the site: '' for the site's own. */
export const folderOf = (path: string): string | undefined =>
  isPackageFile(path) ? '' : EXTENSION_PACKAGES.exec(path)?.[1]

/** The folders whose packages these files change. */
export const foldersInstalled = (installs: readonly string[]): string[] =>
  [...new Set(installs.flatMap((path) => folderOf(path) ?? []))].sort()

/** Those folders, as a person is told of them. */
export const foldersSaid = (folders: readonly string[]): string =>
  listed.format(folders.map((folder) => folder || 'the site’s own'))

/** What a publish of these writes needs: each list by path in the site, in order. */
export interface PublishedCode {
  /** The files the site reads only as it starts. */
  restarts: string[]
  /** Those of them that change which packages are installed. */
  installs: string[]
}

/** Whether a file, by its path in the site, is one packages are installed from. */
export const isPackageFile = (path: string): boolean => path === PACKAGE_FILE || LOCKFILES.has(path)

/** The fields of a `package.json` an install reads, in one order; undefined for one that isn't JSON. */
function installedFrom(text: string | null): string | undefined {
  if (text === null) return undefined
  try {
    const json: unknown = JSON.parse(text)
    if (typeof json !== 'object' || json === null || Array.isArray(json)) return undefined
    return JSON.stringify(
      Object.entries(json)
        .filter(([field]) => !NOT_INSTALLED_FROM.has(field))
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    )
  } catch {
    return undefined
  }
}

function changesPackages(path: string, before: string | null, after: string | null): boolean {
  if (folderOf(path) === undefined) return false
  if (!path.endsWith(PACKAGE_FILE)) return true
  const now = installedFrom(after)
  return now === undefined || now !== installedFrom(before)
}

/** What publishing `writes` over `befores` needs, each by its key in a workspace. */
export function publishedCode(
  writes: Readonly<Record<string, string | null>>,
  befores: Readonly<Record<string, string | null>>,
): PublishedCode {
  const changed = Object.entries(writes)
    .filter(([key, after]) => key.startsWith(SITE) && after !== (befores[key] ?? null))
    .map(([key, after]) => ({
      path: key.slice(SITE.length),
      before: befores[key] ?? null,
      after,
    }))
    .sort((a, b) => (a.path < b.path ? -1 : 1))
  return {
    restarts: changed.map(({ path }) => path),
    installs: changed.flatMap(({ path, before, after }) =>
      changesPackages(path, before, after) ? [path] : [],
    ),
  }
}

type Written = Readonly<Record<string, string | null>>

/** The package files of each folder whose packages change, as they would be, by its path in the site. */
export type FoldersAfter = Record<string, PackageTexts>

/** What packages would be installed from after these, one after another; undefined where none change. */
export function packagesAfter(
  plans: ReadonlyArray<{ writes: Written; befores: Written }>,
  here: (folder: string) => PackageTexts,
): FoldersAfter | undefined {
  const writes: Record<string, string | null> = {}
  const befores: Record<string, string | null> = {}
  for (const plan of plans)
    for (const [key, text] of Object.entries(plan.writes)) {
      if (!(key in writes)) befores[key] = plan.befores[key] ?? null
      writes[key] = text
    }
  const folders = foldersInstalled(publishedCode(writes, befores).installs)
  if (folders.length === 0) return undefined
  return Object.fromEntries(
    folders.map((folder) => {
      const texts = here(folder)
      for (const file of PACKAGE_FILES) {
        const text = writes[`${SITE}${folder ? `${folder}/` : ''}${file}`]
        if (text !== undefined) texts[file] = text
      }
      return [folder, texts]
    }),
  )
}

/** What the site takes of its own code while it runs. */
export interface TakesCode {
  runtimeInstalls: boolean
  codeFromHost?: boolean
}

/** Why this site can't publish it, or undefined. */
export function codeRefused(code: PublishedCode, site: TakesCode): string | undefined {
  if (site.codeFromHost && code.restarts.length > 0)
    return `This site’s code is installed elsewhere, so a change to ${listed.format(code.restarts)} can’t be published here.`
  if (!site.runtimeInstalls && code.installs.length > 0)
    return `This site doesn’t install packages while it runs, so a change to ${listed.format(code.installs)} can’t be published here.`
  return undefined
}

export interface CodeServer {
  /** The id of the folder it runs in; null where that has none. */
  place: string | null
  /** Its release says no folder. */
  older: boolean
}

/** What the servers running share of the folder the site's code goes in. */
export type SharedFolder = 'shared' | 'apart' | 'unsaid'

/** Of the servers running beside the one in `here`; `unsaid` where one is of an earlier release. */
export function folderShared(
  here: string | undefined,
  servers: readonly CodeServer[],
): SharedFolder {
  if (servers.some(({ older }) => older)) return 'unsaid'
  return new Set([here ?? null, ...servers.map(({ place }) => place)]).size > 1 ? 'apart' : 'shared'
}

/** What an import says of the code it left out, by why. */
export const CODE_LEFT_OUT = {
  host: 'This site’s code is installed elsewhere, so it was left out.',
  apart:
    'This site’s servers don’t share a folder, so its code was left out. Put it on each server.',
} as const

export type CodeLeftOut = keyof typeof CODE_LEFT_OUT

/** Why it can't be published where the servers running don't share the folder it goes in, or undefined. */
export function foldersRefused(
  code: PublishedCode,
  here: string | undefined,
  servers: readonly CodeServer[],
): string | undefined {
  if (code.restarts.length === 0) return undefined
  const what = `so a change to ${listed.format(code.restarts)} can’t be published here`
  const shared = folderShared(here, servers)
  if (shared === 'unsaid')
    return `A server of this site still runs an earlier release, ${what} yet. Upgrade or stop that server, then publish a minute later.`
  return shared === 'apart'
    ? `This site’s servers don’t share a folder, ${what}. Put it on each server, as you do the rest of the site’s code.`
    : undefined
}

/** Of a change's files, by their keys in a workspace, the site's own code, by path in the site. */
export const siteCodeIn = (keys: readonly string[]): string[] =>
  keys.flatMap((key) => (key.startsWith(SITE) ? [key.slice(SITE.length)] : [])).sort()

/** The site's own code these write, one after another, by path in the site. */
export const codeWritten = (
  writes: ReadonlyArray<Readonly<Record<string, string | null>>>,
): Map<string, string | null> =>
  new Map(
    writes.flatMap((one) =>
      Object.entries(one).flatMap(([key, text]) =>
        key.startsWith(SITE) ? [[key.slice(SITE.length), text] as const] : [],
      ),
    ),
  )

/** Why a change sent here is not staged where the host delivers the code, or undefined. */
export function sentCodeRefused(name: string, keys: readonly string[]): string | undefined {
  const code = siteCodeIn(keys)
  return code.length > 0
    ? `"${name}": this site’s code is installed elsewhere, so the change can’t bring ${listed.format(code)}.`
    : undefined
}

/**
 * Of the code an import would change where nothing is installed while the site runs, what refuses
 * it: all of it written straight to the site, only what no change holds for a deploy, and none for
 * one left in a workspace, which its publish weighs.
 */
export function installsRefused(
  code: readonly string[],
  goes: 'to the site' | 'as a deploy' | 'into a workspace',
  held: (path: string) => boolean,
): string[] {
  if (goes === 'into a workspace') return []
  return goes === 'as a deploy' ? code.filter((path) => !held(path)) : [...code]
}

/** What its publish says of a restart. */
export const codeWaits = (code: PublishedCode): string[] =>
  code.restarts.length > 0 ? ['Its code takes effect once the site restarts.'] : []

const NAMED = 3

/** Why the site waits for a restart, as `crombolo health` and `crombolo status` list it. */
export const restartReason = (paths: readonly string[]): string =>
  `${paths.length > NAMED ? `${paths.length} files of the site’s own code` : listed.format(paths)} published`
