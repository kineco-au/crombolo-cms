/**
 * What a site's own code gives so that the Marketplace installs through its host (story 824):
 * the host moves the files, and Crombolo asks, checks what arrived and grants what was agreed.
 * docs/bundles.md, "The Marketplace through the host".
 */

/** Who asked, as the site knows them. */
export interface HostRequester {
  /** Their key, or null for a sign-in that is nobody's here. */
  id: string | null
  name: string
  email: string | null
}

export interface HostJob {
  /** The job's own id: asked again with it, the host answers for the job it already has. */
  job: string
  /** The extension's id, `shop`. */
  id: string
  /** Its npm package, `@acme/shop`. */
  package: string
  requestedBy: HostRequester
}

export interface HostInstall extends HostJob {
  /** The exact version agreed to, and the integrity its registry gives it. */
  version: string
  integrity: string
}

export interface HostUpgrade extends HostInstall {
  /** The version it takes the place of. */
  from: string
}

export interface HostRemoval extends HostJob {
  /** The version being taken out. */
  version: string
  /** Whether Crombolo deletes its data once the files are gone. */
  dropData: boolean
}

export interface HostRestart extends HostJob {
  version: string
}

export interface HostStatusRequest extends HostJob {
  kind: 'install' | 'upgrade' | 'remove'
  version: string
  /** What the host was last asked for: the files, or after them the restart. */
  step: 'files' | 'restart'
}

export type HostAnswer = { ok: true } | { ok: false; reasons: readonly string[] }

/** `done` is ready to start: the files are in place, or gone, on every server. */
export type HostStatus =
  | { state: 'working'; message?: string }
  | { state: 'done' }
  | { state: 'failed'; reasons: readonly string[] }

/**
 * Each is asked by one server at a time, never while the database waits, and given ten seconds.
 * One that throws or runs over has given no answer, and is asked again.
 */
export interface ExtensionHost {
  install(request: HostInstall): HostAnswer | Promise<HostAnswer>
  upgrade(request: HostUpgrade): HostAnswer | Promise<HostAnswer>
  /** The extension is already turned off. */
  remove(request: HostRemoval): HostAnswer | Promise<HostAnswer>
  /** How a job it accepted stands. */
  status(request: HostStatusRequest): HostStatus | Promise<HostStatus>
  /** Restarts the site's servers, for an upgrade whose new code runs only then. */
  restart(request: HostRestart): HostAnswer | Promise<HostAnswer>
  /** Minutes without an answer after which a job fails by itself. Default 30. */
  noAnswerMinutes?: number
}

export const NO_ANSWER_MINUTES = 30

/** The handler an install goes through here; undefined where the site installs by itself, or nobody does. */
export const hostOf = (config: {
  runtimeInstalls: boolean
  installsThrough?: ExtensionHost
}): ExtensionHost | undefined => (config.runtimeInstalls ? undefined : config.installsThrough)

/** Why a handler cannot be used, or undefined. */
export function hostProblem(host: ExtensionHost | undefined): string | undefined {
  if (host === undefined) return undefined
  const missing = (['install', 'upgrade', 'remove', 'status', 'restart'] as const).filter(
    (name) => typeof host[name] !== 'function',
  )
  if (missing.length > 0) return `installsThrough needs ${missing.join(', ')}.`
  const minutes = host.noAnswerMinutes
  if (minutes !== undefined && !(Number.isFinite(minutes) && minutes > 0))
    return 'installsThrough.noAnswerMinutes takes a number of minutes above 0.'
  return undefined
}
