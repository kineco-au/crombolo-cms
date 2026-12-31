/** Story 1220: what publishing or undoing a change's own code asks of the site, by what it writes. */

/** The files `bun install` reads, by their path in the site. */
const PACKAGE_FILE = 'package.json'
const LOCKFILES = new Set(['bun.lock', 'bun.lockb'])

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
  if (LOCKFILES.has(path)) return true
  if (path !== PACKAGE_FILE) return false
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

const listed = new Intl.ListFormat('en-GB')

/** Why it can't be published where packages aren't installed, or undefined. */
export const installRefused = (code: PublishedCode, installs: boolean): string | undefined =>
  installs || code.installs.length === 0
    ? undefined
    : `This site doesn’t install packages while it runs, so a change to ${listed.format(code.installs)} can’t be published here.`

/** What its publish says of a restart. */
export const codeWaits = (code: PublishedCode): string[] =>
  code.restarts.length > 0 ? ['Its code takes effect once the site restarts.'] : []

const NAMED = 3

/** Why the site waits for a restart, as `crombolo health` and `crombolo status` list it. */
export const restartReason = (paths: readonly string[]): string =>
  `${paths.length > NAMED ? `${paths.length} files of the site’s own code` : listed.format(paths)} published`
