/**
 * Bundles ask for permissions (story 222). A bundle's package declares what it
 * may do with the site, and each capability serves only those. Wiring it in the
 * config approves it, recorded at boot (story 225); an administrator can
 * disable it.
 * docs/bundles.md, "Permissions".
 */

import { hasSection, type Principal } from '@crombolo/api-management/domain'
import {
  AREA_PERMISSIONS,
  askedPermissions,
  type BundlePackage,
  type BundlePermission,
  type DeclaredPermission,
  describePermissions,
  isSchema3Field,
  USER_DELEGATE,
} from '@crombolo/backoffice-host/registry'
import type { AreaName } from '@crombolo/core'
import { type ActivityKind, type BundleGrant, BundleGrantRepository, type Db } from '@crombolo/data'
import { API_PERMISSIONS, sectionOfPermission } from './bundle-api.ts'
import { type ActivityPerson, type ActivityRecorder, timed } from './extension-activity.ts'

/** The permissions each capability serves; `log` needs none. */
export const CAPABILITY_PERMISSIONS: Record<string, readonly BundlePermission[]> = {
  redirects: ['redirects.read', 'redirects.write'],
  documents: ['content.read'],
  identityProviders: ['identityProviders.read', 'identityProviders.write'],
  media: ['media.read', 'media.write', 'member.delegate'],
  log: [],
  // Story 435: its own files, which need no permission, as its log does not.
  files: [],
  // Story 308: the areas through the Management API, and requests out.
  api: Object.keys(API_PERMISSIONS) as BundlePermission[],
  fetch: ['http.outbound'],
}

/** Permissions a bundle uses by what it declares, not by a capability: checked at boot instead. */
const DECLARATION_PERMISSIONS: ReadonlySet<string> = new Set([
  'events.content',
  'routes.public',
  // Every area, as the person using it: checked per call, not by a capability (story 325).
  USER_DELEGATE,
  'templates',
  'member.delegate',
  // Checked against the tables it declares, not a capability (story 321).
  'data.tables',
])

/** The permission each capability method needs. */
const METHOD_PERMISSIONS: Record<string, Record<string, BundlePermission>> = {
  redirects: {
    list: 'redirects.read',
    byKey: 'redirects.read',
    save: 'redirects.write',
    replace: 'redirects.write',
    remove: 'redirects.write',
  },
  documents: { url: 'content.read' },
  fetch: { fetch: 'http.outbound' },
  identityProviders: {
    list: 'identityProviders.read',
    test: 'identityProviders.read',
    groups: 'identityProviders.read',
    update: 'identityProviders.write',
    reset: 'identityProviders.write',
  },
  media: {
    get: 'media.read',
    list: 'media.read',
    crop: 'media.read',
    create: 'media.write',
    update: 'media.write',
    delete: 'media.write',
  },
}

/**
 * What a package declares: each permission, its reason and its origins. Schema
 * 3 listed names, read here in schema 4's terms, `documents.read` as
 * `content.read`, so an extension already installed keeps working (story 308).
 */
export const declaredEntries = (pkg: BundlePackage | undefined): DeclaredPermission[] =>
  askedPermissions(pkg?.field)

/** The permissions a package declares, by name. */
export const declaredPermissions = (pkg: BundlePackage | undefined): string[] =>
  declaredEntries(pkg).map((entry) => entry.permission)

/** The origins its `http.outbound` names; none when it asks for none. */
export const declaredOrigins = (pkg: BundlePackage | undefined): string[] =>
  declaredEntries(pkg).find((entry) => entry.permission === 'http.outbound')?.origins ?? []

/** Whether it was written before permissions said why (story 308). */
export const isSchema3 = (pkg: BundlePackage | undefined): boolean => isSchema3Field(pkg?.field)

/**
 * Why a bundle's capabilities and its declared permissions disagree: a
 * capability with none of its permissions, `media` without `member.delegate`
 * (it always acts as the calling member), or a permission no capability uses.
 */
export function permissionProblems(
  label: string,
  capabilities: readonly string[],
  declared: readonly string[],
  /** It has back-office screens, which `http.outbound` lets reach its origins too (story 313). */
  screens = false,
  /** It handles events, or an action calls it, whose `fetch` `http.outbound` is for too. */
  options: { events?: boolean; functions?: boolean } = {},
): string[] {
  const problems: string[] = []
  const has = new Set(declared)
  for (const capability of capabilities) {
    const serves = CAPABILITY_PERMISSIONS[capability]
    if (!serves || serves.length === 0) continue
    const writes = serves.filter((p) => p !== 'member.delegate')
    // Acting for the person covers every area's capability, not a request out (story 325).
    const delegated = has.has(USER_DELEGATE) && capability !== 'fetch'
    if (!writes.some((p) => has.has(p)) && !delegated)
      problems.push(
        `Bundle "${label}" uses "${capability}" but declares none of its permissions (${writes.join(', ')}) in "crombolo.permissions".`,
      )
    if (capability === 'media' && !has.has('member.delegate'))
      problems.push(
        `Bundle "${label}" uses "media", which acts as the calling member, and so needs "member.delegate" in "crombolo.permissions".`,
      )
  }
  for (const permission of declared) {
    if (DECLARATION_PERMISSIONS.has(permission)) continue
    if (permission === 'http.outbound' && (screens || options.events || options.functions)) continue
    const used = capabilities.some((c) => CAPABILITY_PERMISSIONS[c]?.includes(permission as never))
    if (!used)
      problems.push(
        `Bundle "${label}" declares "${permission}", which none of its capabilities uses; take it out of "crombolo.permissions".`,
      )
  }
  return problems
}

/**
 * What a capability may use for this caller (story 325): its grant, and under
 * `user.delegate` each area whose section the back-office person using it holds.
 * A job, an event or a visitor adds nothing: they reach the site only through
 * `api`, as whoever granted it. Pure.
 */
export function delegatedPermissions(
  granted: readonly string[],
  person: Principal | undefined,
): string[] {
  if (!granted.includes(USER_DELEGATE) || !person) return [...granted]
  const reached = AREA_PERMISSIONS.filter((permission) => {
    if (person.isAdmin) return true
    const section = sectionOfPermission(permission)
    return section !== undefined && hasSection(person, section as AreaName)
  })
  return [...new Set([...granted, ...reached])]
}

/** Why `user.delegate` cannot be granted without a person to act for (story 325). */
export const DELEGATE_NEEDS_PERSON = `${USER_DELEGATE} acts for whoever granted it when nobody is using it, and nobody is named: grant it signed in to the back office, or name the user with --delegate-to <user key>`

/** A capability call the bundle was not given the permission for. */
export class PermissionRefusedError extends Error {
  constructor(
    readonly bundle: string,
    readonly permission: string,
  ) {
    super(`Bundle "${bundle}" may not do this: it does not declare "${permission}".`)
  }
}

/**
 * A capability with only the methods its declared permissions allow: the rest
 * throw `PermissionRefusedError`, naming the permission.
 */
export function gated<T extends object>(
  bundle: string,
  capability: string,
  host: T,
  declared: readonly string[],
  /** Records each call for the activity view (story 327), for the person it is made for. */
  activity?: { recorder: ActivityRecorder; person: ActivityPerson },
): T {
  const methods = METHOD_PERMISSIONS[capability]
  if (!methods) return host
  const has = new Set(declared)
  const out: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(host)) {
    const needs = methods[name]
    const event = {
      extensionId: bundle,
      ...(activity?.person ?? { personKey: null, personName: null }),
      kind: (needs?.endsWith('.read') ? 'read' : 'write') as ActivityKind,
      area: capability,
      verb: name,
    }
    out[name] =
      typeof value === 'function' && needs && !has.has(needs)
        ? () => {
            activity?.recorder.record({
              ...event,
              kind: 'refused',
              verb: `${name} (${needs})`,
              outcome: 'refused',
            })
            throw new PermissionRefusedError(bundle, needs)
          }
        : typeof value === 'function'
          ? // A request out is recorded where its origin is known, as a request (story 327).
            activity && needs && capability !== 'fetch'
            ? (...args: unknown[]) =>
                timed(activity.recorder, event, () =>
                  (value as (...args: unknown[]) => unknown).apply(host, args),
                )
            : (value as (...args: unknown[]) => unknown).bind(host)
          : value
  }
  return Object.freeze(out) as T
}

/** Where a bundle stands: what it may do, who approved it, and whether it is disabled. */
export interface BundleGrantState {
  bundleId: string
  packageName: string
  version: string
  declared: { permission: string; allows: string; reason: string | null; origins?: string[] }[]
  /** It runs: granted what the installed version asks for, and not turned off (story 309). */
  on: boolean
  /**
   * Why, in a word: `on`; `off`, turned off by an administrator; `waiting`, its
   * version asks for more than was granted; `not-granted`, never granted.
   */
  status: 'on' | 'off' | 'waiting' | 'not-granted'
  /** With `waiting`: what it asks for that the grant does not cover. */
  missing: string[]
  grant: BundleGrant | undefined
  /** Who disabled it, when it is off. */
  disabledBy: string | null
}

/**
 * What the installed version asks for that a grant does not cover (story 309):
 * permissions, `http.outbound` origins, and who granted `user.delegate`. Empty when it
 * covers it all. Pure.
 */
export function grantGaps(pkg: BundlePackage, grant: BundleGrant | undefined): string[] {
  if (!grant) return declaredPermissions(pkg)
  // A schema 3 grant names `documents.read`, which is `content.read` now (story 308).
  const has = new Set(grant.permissions.map((p) => (p === 'documents.read' ? 'content.read' : p)))
  const gaps = declaredPermissions(pkg).filter((permission) => !has.has(permission))
  for (const origin of declaredOrigins(pkg))
    if (!grant.origins.includes(origin)) gaps.push(`http.outbound ${origin}`)
  if (
    declaredPermissions(pkg).includes(USER_DELEGATE) &&
    !grant.delegateKey &&
    !gaps.includes(USER_DELEGATE)
  )
    gaps.push(`${USER_DELEGATE}: who granted it, for when nobody is using it`)
  return gaps
}

/** Whether a bundle may run, what it was approved for, and the switch to stop one. */
export interface BundleGrants {
  /** Reads the rows again, as a node elsewhere may have changed them. */
  refresh(): Promise<void>
  isOn(bundleId: string): boolean
  /** What it may use now: what it asks for while it is on, nothing otherwise (story 309). */
  granted(bundleId: string): string[]
  /**
   * Narrows a grant to what the installed version asks for, when it asks for no
   * more than was granted: a version that asks for less stays on. True when changed.
   */
  narrow(pkg: BundlePackage): Promise<boolean>
  state(pkg: BundlePackage): BundleGrantState
  /**
   * Records what a bundle is approved for, and by whom; true when that changed.
   * `delegateKey` is who granted `user.delegate`, whom a job or an event acts for (story 325).
   */
  grant(
    pkg: BundlePackage,
    by: string | null,
    options?: { delegateKey?: string | null },
  ): Promise<boolean>
  disable(pkg: BundlePackage, by: string | null): Promise<BundleGrantState>
  enable(pkg: BundlePackage): Promise<BundleGrantState>
  /** Forgets its grant entirely, as removing it does (story 328). */
  forget(bundleId: string): Promise<void>
}

/** Whether a recorded approval already holds this version and list. */
export function approvalHolds(
  pkg: BundlePackage,
  grant: BundleGrant | undefined,
  delegateKey?: string | null,
): boolean {
  if (!grant || grant.version !== pkg.version) return false
  const same = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((entry) => b.includes(entry))
  return (
    same(grant.permissions, declaredPermissions(pkg)) &&
    same(grant.origins, declaredOrigins(pkg)) &&
    (delegateKey === undefined || grant.delegateKey === delegateKey)
  )
}

/**
 * Bundles as this node sees them (stories 222 and 225): read at boot, read
 * again at most every `refreshMs` (a node elsewhere disabling one), and at once
 * after a change made here.
 */
export function createBundleGrants(options: {
  db: Db
  /** The wired bundles' packages, by bundle id. */
  packages: () => ReadonlyMap<string, BundlePackage>
  refreshMs?: number
}): BundleGrants {
  const repository = new BundleGrantRepository(options.db)
  let grants = new Map<string, BundleGrant>()
  let readAt = 0
  const refreshMs = options.refreshMs ?? 5_000

  const read = async () => {
    grants = new Map((await repository.all()).map((grant) => [grant.bundleId, grant]))
    readAt = Date.now()
  }
  const stale = () => {
    if (Date.now() - readAt > refreshMs) void read().catch(() => {})
  }
  const stateOf = (pkg: BundlePackage): BundleGrantState => {
    const grant = grants.get(pkg.id)
    const missing = grantGaps(pkg, grant)
    const status = grant?.disabledAt
      ? 'off'
      : !grant?.recorded
        ? 'not-granted'
        : missing.length > 0
          ? 'waiting'
          : 'on'
    return {
      bundleId: pkg.id,
      packageName: pkg.packageName,
      version: pkg.version,
      declared: describePermissions(declaredEntries(pkg)),
      on: status === 'on',
      status,
      missing: status === 'waiting' ? missing : [],
      grant,
      disabledBy: grant?.disabledAt ? grant.disabledBy : null,
    }
  }

  return {
    refresh: read,
    isOn(bundleId) {
      stale()
      const pkg = options.packages().get(bundleId)
      return pkg !== undefined && stateOf(pkg).on
    },
    granted(bundleId) {
      stale()
      const pkg = options.packages().get(bundleId)
      return pkg && stateOf(pkg).on ? declaredPermissions(pkg) : []
    },
    async narrow(pkg) {
      const grant = grants.get(pkg.id)
      if (!grant?.recorded || grantGaps(pkg, grant).length > 0 || approvalHolds(pkg, grant))
        return false
      await repository.grant({
        bundleId: pkg.id,
        packageName: pkg.packageName,
        version: pkg.version,
        permissions: declaredPermissions(pkg),
        origins: declaredOrigins(pkg),
        delegateKey: declaredPermissions(pkg).includes(USER_DELEGATE) ? grant.delegateKey : null,
        grantedBy: grant.grantedBy,
      })
      await read()
      return true
    },
    state(pkg) {
      stale()
      return stateOf(pkg)
    },
    async grant(pkg, by, options = {}) {
      if (approvalHolds(pkg, grants.get(pkg.id), options.delegateKey)) return false
      const asks = declaredPermissions(pkg)
      await repository.grant({
        bundleId: pkg.id,
        packageName: pkg.packageName,
        version: pkg.version,
        permissions: asks,
        origins: declaredOrigins(pkg),
        delegateKey: asks.includes(USER_DELEGATE)
          ? (options.delegateKey ?? grants.get(pkg.id)?.delegateKey ?? null)
          : null,
        grantedBy: by,
      })
      await read()
      return true
    },
    async forget(bundleId) {
      await repository.forget(bundleId)
      await read()
    },
    async disable(pkg, by) {
      await repository.disable(
        { bundleId: pkg.id, packageName: pkg.packageName, version: pkg.version },
        by,
      )
      await read()
      return stateOf(pkg)
    },
    async enable(pkg) {
      await repository.enable(pkg.id)
      await read()
      return stateOf(pkg)
    },
  }
}

/** Who a bundle's approval names when it came from being wired in the config. */
export const APPROVED_BY_CODE = "the site's code"

/** What a route of a bundle that is off answers. */
export function disabledResponse(bundleId: string): Response {
  return Response.json(
    {
      title: 'Turned off',
      detail: `The bundle "${bundleId}" has been disabled by an administrator, in Packages → Installed.`,
      status: 503,
    },
    { status: 503, headers: { 'content-type': 'application/problem+json' } },
  )
}
