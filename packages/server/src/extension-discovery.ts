/**
 * Installed extensions run once granted, with nothing imported by the site
 * (story 310), each in a Deno process of its own (story 311). At boot, and as
 * it is granted while the site runs (story 346), each dependency with a server
 * half that the config's `extensions` entry grants, or that a recorded grant
 * covers, is built, started with its settings, and mounted from what it
 * describes. One that cannot start is left off, and the site runs without it.
 * docs/bundles.md, "Extensions run once granted".
 */
import { join } from 'node:path'
import type { BundlePackage } from '@crombolo/backoffice-host'
import {
  declaredRoots,
  type ExtensionSetting,
  extensionShapeProblems,
  INSTALLED_AS_DEPENDENCY,
  readSettings,
  USER_DELEGATE,
} from '@crombolo/backoffice-host/registry'
import {
  type BundleGrant,
  BundleGrantRepository,
  connect,
  ExtensionSettingRepository,
} from '@crombolo/data'
import { declaredOrigins, declaredPermissions, grantGaps } from './bundle-grants.ts'
import type { BundleLog, ServerBundle } from './bundles.ts'
import type { CromboloConfig, ExtensionEntry } from './config.ts'
import type { ActivityRecorder } from './extension-activity.ts'
import { ExtensionProcess, isolatedBundle, isolationProblems } from './extension-process.ts'
import { openSecret } from './secrets.ts'

/** What the database says before the boot touches it: the grants and settings recorded. */
export interface RecordedExtensions {
  grants: Map<string, BundleGrant>
  settings: Map<string, Record<string, unknown>>
}

/**
 * Reads the recorded grants and settings, or nothing where there are none yet:
 * a first boot, an in-memory database, or a release before 0.57.
 */
export async function readRecordedExtensions(config: CromboloConfig): Promise<RecordedExtensions> {
  const empty = { grants: new Map(), settings: new Map() }
  let db: Awaited<ReturnType<typeof connect>> | undefined
  try {
    db = await connect({ dialect: config.dialect, file: config.sqliteFile })
    const grants = new Map((await new BundleGrantRepository(db).all()).map((g) => [g.bundleId, g]))
    const settings = await new ExtensionSettingRepository(db).all().catch(() => new Map())
    return { grants, settings }
  } catch {
    return empty
  } finally {
    await db?.close().catch(() => {})
  }
}

/** Whether a config entry grants all a version asks for. Pure. */
export function entryCovers(pkg: BundlePackage, entry: ExtensionEntry | undefined): boolean {
  if (!entry?.grant) return false
  const granted = new Set(entry.grant)
  if (!declaredPermissions(pkg).every((permission) => granted.has(permission))) return false
  const origins = new Set(entry.origins ?? [])
  return declaredOrigins(pkg).every((origin) => origins.has(origin))
}

/** Its settings: the manifest's defaults, then what the back office set, then the config's. */
export function settingsOf(
  pkg: BundlePackage,
  stored: Record<string, unknown> | undefined,
  entry: ExtensionEntry | undefined,
  secretKey?: string,
): Record<string, unknown> {
  const declared = readSettings(pkg.field.settings)
  const out: Record<string, unknown> = {}
  if ('settings' in declared)
    for (const [key, setting] of Object.entries(declared.settings) as [string, ExtensionSetting][])
      if (setting.default !== undefined) out[key] = setting.default
  // A secret is kept sealed, and opened only for the extension it is for.
  const opened = Object.fromEntries(
    Object.entries(stored ?? {}).flatMap(([key, value]) => {
      const sealed = (value as { sealed?: unknown } | null)?.sealed
      if (typeof sealed !== 'string') return [[key, value]]
      if (!secretKey) return []
      try {
        return [[key, openSecret(sealed, secretKey)]]
      } catch {
        return []
      }
    }),
  )
  return { ...out, ...opened, ...(entry?.settings ?? {}) }
}

/**
 * Why the config's `extensions` cannot be used: an entry for an extension the site has not
 * got. One the site declares a root for and has not installed yet is not started, and says
 * so at boot (story 535), rather than stopping it.
 */
export function extensionEntryProblems(
  entries: Readonly<Record<string, ExtensionEntry>> | undefined,
  packages: readonly BundlePackage[],
  declared: readonly string[] = [],
): string[] {
  const problems = Object.keys(entries ?? {})
    .filter((id) => !packages.some((pkg) => pkg.id === id) && !declared.includes(id))
    .map(
      (id) =>
        `The config's extensions names "${id}", which is not an extension the site has: install it with \`crombolo extension install\`, or take it out.`,
    )
  // Acting for the person needs a person to have granted it, which a config has not (story 325).
  for (const [id, entry] of Object.entries(entries ?? {}))
    if (entry.grant?.includes(USER_DELEGATE))
      problems.push(
        `The config's extensions grants "${id}" ${USER_DELEGATE}, which only an administrator who is signed in may grant, so a job or an event has someone to act for: take it out of the config, and grant it in Settings, under Extensions, or with \`crombolo extension grant ${id} --delegate-to <user key>\`.`,
      )
  if (Bun.env.NODE_ENV === 'production')
    for (const [id, entry] of Object.entries(entries ?? {}))
      if (entry.dev)
        problems.push(
          `The config's extensions gives "${id}" a dev entry, which widens what it may reach and is for a developer's machine only: take it out in production.`,
        )
  return problems
}

/** Why a linked extension does not run in production (story 326). */
export const LINKED_IN_PRODUCTION =
  "it is linked from elsewhere on this machine, which is for a developer's machine only: install it with `crombolo extension install` so it has a root of its own"

/** An extension that could not start, and why: shown where it is listed. */
export interface FailedExtension {
  id: string
  reason: string
}

/** How starting one extension went: running, refused or broken, or not granted. */
export type ExtensionStart =
  | { status: 'started'; bundle: ServerBundle; process: ExtensionProcess }
  | { status: 'failed'; reason: string }
  | { status: 'not-granted' }

/**
 * Starts one installed server half, at boot or while the site runs (story 346):
 * when the config's entry or its recorded grant covers it, built, started with
 * its settings, checked that it can run apart, and given its stand-in.
 */
export async function startExtension(
  config: CromboloConfig,
  pkg: BundlePackage,
  recorded: {
    grant?: BundleGrant
    settings?: Record<string, unknown>
    /** Where it is built, in place of the site's own, which a server beside this may be running. */
    home?: string
  },
  log: BundleLog,
  activity?: ActivityRecorder,
): Promise<ExtensionStart> {
  // Story 326: an extension runs from a root of its own, never as a dependency of the site.
  // Story 459: headless work, and public routes or pages with nowhere of their own to be.
  const shape = extensionShapeProblems(pkg.field, pkg.directory)
  const refused =
    pkg.linked && Bun.env.NODE_ENV === 'production'
      ? LINKED_IN_PRODUCTION
      : pkg.dependency
        ? INSTALLED_AS_DEPENDENCY
        : shape.length > 0
          ? shape.join('; ')
          : undefined
  if (refused) {
    log.error('{package} is not started: {reason}', { package: pkg.packageName, reason: refused })
    return { status: 'failed', reason: refused }
  }
  const entry = config.extensions?.[pkg.id]
  const { grant } = recorded
  const byConfig = entryCovers(pkg, entry)
  const granted =
    byConfig || Boolean(grant?.recorded && !grant.disabledAt && grantGaps(pkg, grant).length === 0)
  // Nothing of an extension that is not granted is built, let alone run.
  if (!granted) return { status: 'not-granted' }
  const process = new ExtensionProcess({
    pkg,
    siteDir: config.siteDir,
    home: recorded.home ?? join(config.siteDir, '.crombolo', 'extensions', pkg.id),
    settings: settingsOf(pkg, recorded.settings, entry, config.secretKey),
    dialect: config.dialect,
    origins: [
      ...((byConfig ? entry?.origins : grant?.origins) ?? []),
      ...(entry?.dev?.allowNet ?? []),
    ],
    reads: entry?.dev?.allowRead,
    timeoutMs: entry?.timeoutMs,
    log,
    activity,
  })
  try {
    const description = await process.start()
    const problems = isolationProblems(description, pkg.field.root?.path)
    if (description.id !== pkg.id)
      problems.push(`it calls itself "${description.id}", where its package.json says "${pkg.id}"`)
    if (problems.length > 0) throw new Error(`It cannot run: ${problems.join('; ')}.`)
    return { status: 'started', bundle: isolatedBundle(process), process }
  } catch (error) {
    await process.stop()
    const reason = error instanceof Error ? error.message : String(error)
    log.error('{package} could not be started, and the site runs without it: {reason}', {
      package: pkg.packageName,
      reason,
    })
    return { status: 'failed', reason }
  }
}

/** Why an extension the site declares a root for does not run (story 535). */
export const NOT_INSTALLED_YET = 'it is not installed yet: run `crombolo install`'

/**
 * The installed server halves to start, each in its own process with its
 * settings: those the config grants and those a recorded grant covers. Ones the
 * config still imports, the old way, are the site's own code and left to it.
 */
export async function startExtensions(
  config: CromboloConfig,
  packages: readonly BundlePackage[],
  recorded: RecordedExtensions,
  log: (id: string) => BundleLog,
  activity?: ActivityRecorder,
): Promise<{
  bundles: ServerBundle[]
  processes: ExtensionProcess[]
  failed: FailedExtension[]
}> {
  const wired = new Set(config.bundles.map((bundle) => bundle.id))
  const bundles: ServerBundle[] = []
  const processes: ExtensionProcess[] = []
  const failed: FailedExtension[] = []
  // Story 535: a template's extension, declared by `init` until `crombolo install` installs it.
  for (const declared of declaredRoots(config.siteDir)) {
    log(declared.id).error('{package} is not started: {reason}', {
      package: declared.name,
      reason: NOT_INSTALLED_YET,
    })
    failed.push({ id: declared.id, reason: NOT_INSTALLED_YET })
  }
  for (const pkg of packages) {
    if (!pkg.carries.server || wired.has(pkg.id)) continue
    const started = await startExtension(
      config,
      pkg,
      { grant: recorded.grants.get(pkg.id), settings: recorded.settings.get(pkg.id) },
      log(pkg.id),
      activity,
    )
    if (started.status === 'started') {
      bundles.push(started.bundle)
      processes.push(started.process)
    } else if (started.status === 'failed') failed.push({ id: pkg.id, reason: started.reason })
  }
  return { bundles, processes, failed }
}
