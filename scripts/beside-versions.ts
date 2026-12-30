/**
 * Which published releases a candidate is tried beside (story 601), and how a release says so.
 * docs/packaging-and-upgrades.md, "Tried beside the release before".
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from './packages.ts'
import { NPM } from './packed-registry.ts'
import { declaredCompatibility } from './release-compatibility.ts'

export const RELEASE_NOTES = join(ROOT, 'docs/release-notes.md')

/** The newest published release, and the newest patch of the minor before the candidate's. */
export const BESIDE = ['newest', 'previous-minor'] as const
export type Beside = (typeof BESIDE)[number]

/** Each published version with what it declares of its migrations. */
export type Published = ReadonlyMap<string, string | undefined>

export interface Pair {
  /** The older release. */
  version: string
  /** Why it is not tried, when it isn't. */
  skipped?: string
}

const parts = (version: string): [number, number, number] | undefined => {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined
}

const order = (a: string, b: string): number => {
  const [x, y] = [parts(a), parts(b)]
  return x && y ? x[0] - y[0] || x[1] - y[1] || x[2] - y[2] : 0
}

/**
 * The first release whose server starts on a database ahead of it when the site has types of
 * its own. The ones before refuse, whatever the candidate, so only their renderer is restarted.
 */
export const SERVER_RESTARTS_SINCE = '0.101.0'
export const serverRestarts = (version: string): boolean =>
  order(version, SERVER_RESTARTS_SINCE) >= 0

/** The releases to try it beside; `previous-minor` is absent where `newest` is the same one. */
export function besideVersions(
  candidate: string,
  declares: string | undefined,
  published: Published,
): Partial<Record<Beside, Pair>> {
  const own = parts(candidate)
  if (!own) throw new Error(`"${candidate}" is not a release version.`)
  const older = [...published.keys()]
    .filter((version) => parts(version) && order(version, candidate) < 0)
    .sort(order)
  const pair = (version: string): Pair => {
    const crossed = [
      ...older.filter((v) => order(v, version) > 0).map((v) => [v, published.get(v)] as const),
      [candidate, declares] as const,
    ]
    const stopped = crossed.find(([, declared]) => declared !== 'compatible')
    if (!stopped) return { version }
    const [by, declared] = stopped
    return {
      version,
      skipped: declared ? `${by} declares ${declared} migrations` : `${by} declares nothing`,
    }
  }
  const newest = older.at(-1)
  if (!newest) return {}
  const before = older
    .filter((version) => {
      const [major, minor] = parts(version) as [number, number, number]
      return major !== own[0] || minor !== own[1]
    })
    .at(-1)
  return {
    newest: pair(newest),
    ...(before && before !== newest ? { 'previous-minor': pair(before) } : {}),
  }
}

/** The two newest releases below the candidate, which a lived-in site is upgraded from (story 954). */
export const lastReleases = (candidate: string, published: Published): string[] =>
  [...published.keys()]
    .filter((version) => parts(version) && order(version, candidate) < 0)
    .sort(order)
    .reverse()
    .slice(0, 2)

/** What a release says of it, in its notes and on GitHub. */
export function besideLine(pairs: Partial<Record<Beside, Pair>>): string {
  const all = BESIDE.flatMap((which) => pairs[which] ?? [])
  if (all.length === 0) return 'Tried beside no earlier release: there is none.'
  const tried = all.filter((pair) => !pair.skipped).map((pair) => pair.version)
  const stranded = tried.filter((version) => !serverRestarts(version))
  return [
    ...(tried.length > 0 ? [`Tried beside ${tried.join(' and ')}.`] : []),
    ...(stranded.length > 0
      ? [`The server of ${stranded.join(' and ')} cannot restart on the upgraded database.`]
      : []),
    ...all
      .filter((pair) => pair.skipped)
      .map((pair) => `Not tried beside ${pair.version}: ${pair.skipped}.`),
  ].join(' ')
}

const BESIDE_LINE = /^(?:Tried|Not tried) beside .*$/

/** The lines of a version's section, and where it starts; undefined when there is none. */
function sectionOf(notes: string, version: string) {
  const lines = notes.split('\n')
  const start = lines.findIndex(
    (line) => line === `## v${version}` || line.startsWith(`## v${version} `),
  )
  if (start < 0) return undefined
  const next = lines.findIndex((line, i) => i > start && line.startsWith('## '))
  return { lines, start, end: next < 0 ? lines.length : next }
}

/** The line a version's section of the notes holds. */
export function notedBeside(notes: string, version: string): string | undefined {
  const section = sectionOf(notes, version)
  return section?.lines.slice(section.start, section.end).find((line) => BESIDE_LINE.test(line))
}

/** The notes with the line under a version's heading, in place of one there; undefined with no such heading. */
export function withBesideLine(notes: string, version: string, line: string): string | undefined {
  const section = sectionOf(notes, version)
  if (!section) return undefined
  const { lines, start, end } = section
  const at = lines.findIndex((l, i) => i > start && i < end && BESIDE_LINE.test(l))
  if (at >= 0) lines[at] = line
  else lines.splice(start + 1, 0, '', line)
  return lines.join('\n')
}

/** What npm has published, with what each release declares. */
export async function publishedReleases(registry = NPM): Promise<Published> {
  const response = await fetch(`${registry}/${encodeURIComponent('@crombolo/crombolo')}`)
  if (!response.ok) throw new Error(`npm answered ${response.status} for @crombolo/crombolo.`)
  const { versions } = (await response.json()) as { versions: Record<string, unknown> }
  return new Map(
    Object.entries(versions).map(([version, manifest]) => [
      version,
      declaredCompatibility(manifest),
    ]),
  )
}

/** The notes' line for a version, for the GitHub release. */
if (import.meta.main) {
  const version = Bun.argv[2] ?? ''
  const line = notedBeside(readFileSync(RELEASE_NOTES, 'utf8'), version)
  if (!line) {
    console.error(`docs/release-notes.md does not say what v${version} was tried beside.`)
    process.exit(1)
  }
  console.log(line)
}
