/**
 * The Bundles section's marketplace, over npm. `docs/bundles.md`.
 *
 * Discovery and declaration are two different things, because npm indexes only
 * one of them: a bundle is *found* by the `crombolo-bundle` keyword, which is
 * the only thing registry search will match, and it *declares* itself with a
 * `crombolo` field in its `package.json`. Search for the keyword, then read each
 * hit's packument — custom fields survive there — and offer only the packages
 * whose manifest is a valid bundle. A keyword squatter never reaches the list.
 *
 * An install is `bun add`, and then — unless the site or the request says not
 * to — the content the bundle carries, through the same installer as
 * `crombolo extension install`. A bundle's server half is never loaded by an
 * install: that still takes an edit to `crombolo.config.ts` and a deploy.
 *
 * The search is proxied rather than done in the browser: it works where the
 * browser cannot reach npm, and the backoffice keeps making same-origin
 * requests only.
 */
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  type AccessLevel,
  BACKOFFICE_CODE_RETIRED,
  type BundlePackage,
  type DeclaredPermission,
  describePermissions,
  EXTENSION_KEYWORD,
  type ExtensionRegistry,
  forgetExtension,
  groupsOf,
  LEGACY_EXTENSION_KEYWORD,
  levelOf,
  type PermissionGroups,
  RECORD_FILE,
  ROOTS_DIR,
  readPackageJson,
  readRecord,
  rootOf,
  SCHEMA_3_NOT_INSTALLED,
  SITE_PACKAGE_NOT_INSTALLED,
  USER_DELEGATE,
} from '@crombolo/backoffice-host'
import { localBundlePath, localBundlesNamed } from '@crombolo/transfer'
import {
  type BundleGrants,
  DELEGATE_NEEDS_PERSON,
  declaredEntries,
  declaredPermissions,
  isSchema3,
} from './bundle-grants.ts'
import { siteLayouts } from './components.ts'
import {
  type AskedLayout,
  declaresAt as declaresAtRegistry,
  declaresIn,
  installerFrom,
  installIntoRoot,
  isValidPackageName,
  isValidVersion,
  keepInSite,
  layoutAsked,
  type NeedsCms,
  needsCmsMessage,
  type PackageInstaller,
  provenanceAt as provenanceAtRegistry,
  type RegistryDeclaration,
  screensOf,
  signatureRefusal,
  sitePackageRefused,
} from './extension-install.ts'
import type { ExtensionJobView } from './extension-jobs.ts'
import { grantRefusal } from './grant-policy.ts'
import { logger } from './logging.ts'
import {
  type ProvenancePolicy,
  type ProvenanceResult,
  verifyPackage,
  verifyProvenance,
} from './provenance.ts'
import { VERSION } from './version.ts'

export {
  bunInstaller,
  installCommand,
  isValidPackageName,
  isValidVersion,
  type NeedsCms,
  type PackageInstaller,
} from './extension-install.ts'

const log = logger('packages')

/** How long the list is reused: long enough for a few searches, short enough to stay fresh. */
const CACHE_MS = 5 * 60 * 1000

/** The most npm answers a search with at once, and how many times it is asked for more. */
const PAGE = 250
const PAGES = 8

const UNREACHABLE_REGISTRY = "npm couldn't be reached. Try again later."

/** Whether each word is in its name, description or publisher; no words match all. Pure. */
const matches = (
  listing: Pick<MarketplaceListing, 'name' | 'description' | 'publisher'>,
  text: string,
): boolean => {
  const words = [listing.name, listing.description, listing.publisher ?? '']
    .join('\n')
    .toLowerCase()
  return text.split(/\s+/).every((word) => words.includes(word))
}

export interface MarketplaceListing {
  name: string
  /** The newest this site can run; the newest there is when it can run none. */
  version: string
  /** Whether this site can run that version. */
  installable: boolean
  /** A newer one, which needs a later CMS than this site runs. */
  newer?: NeedsCms
  description: string
  publisher: string | null
  links: { npm: string; homepage: string | null; repository: string | null }
  /** What that version carries; only a valid bundle is listed at all. */
  carries: BundlePackage['carries']
  installedVersion: string | null
  /** Whether that version is an update of the one installed. */
  updates: boolean
}

/** A bundle the site depends on, as the Installed view lists it. */
export interface InstalledListing {
  /** The npm package name, which is what an uninstall names. */
  packageName: string
  /** The display name the package chose. */
  name: string
  id: string
  version: string
  extensionCount: number
  carries: BundlePackage['carries']
  /** Whether its server half is imported into `crombolo.config.ts`; only meaningful when it carries one. */
  wired: boolean
  /** The version whose content was applied here, or null when none has been. */
  contentApplied: string | null
  /** What the package says it is, from its `package.json`; empty when it says nothing. */
  description: string
  /** Who made it, as its `author` says; null when it does not say (story 320). */
  publisher: string | null
  /** The crombolo releases it is written for. */
  peerRange: string
  /** What its server half may do with the site, each with what it allows (story 222). */
  permissions: { permission: string; allows: string }[]
  /** Whether it is turned on: unless an administrator has disabled it. */
  on: boolean
  /** Who disabled it, while it is off. */
  disabledBy: string | null
  /** Who approved it, and when: an administrator at install, or the site's code. */
  granted?: { by: string | null; at: string; version: string }
  /** Where it was built, from its signature (story 060); `local` for a workspace or linked one. */
  provenance: ProvenanceResult
}

/** What became of the content half of an install. */
export interface ContentOutcome {
  applied: boolean
  /** Set when it was applied: the transfer run that can revert it. */
  runId?: string
  message: string
  /** Story 1372: the user groups, languages and workflows left out of it, which `message` says too. */
  leftOut?: string
}

/** Applies the content an installed extension carries, for whoever `by` says asked. */
export type ApplyExtensionContent = (
  packageName: string,
  by: { mayChangeGroups: boolean },
) => Promise<ContentOutcome>

export interface MarketplaceOptions {
  registry: string
  keyword: string
  marketplaceUrl: string
  extensions: ExtensionRegistry
  /** The CMS versions are chosen for: this one, or null for a site whose own isn't known. */
  cms?: string | null
  fetch?: typeof fetch
  /** The site's components, whose layouts an extension's page templates may sit in (story 312). */
  componentsDir?: string
  /** Where `bun add` runs, which is the site that owns the package.json. */
  siteDir: string
  /** Overridden by tests; the real one shells out to Bun. */
  install?: PackageInstaller
  /** The ids of the bundles whose server half this node has mounted. */
  wired?: () => readonly string[]
  /** Where an install's grant is recorded, and where the listing reads it (story 222). */
  grants?: Pick<BundleGrants, 'state' | 'grant'>
  /** The version of a package whose content has been applied here. */
  contentApplied?: (packageName: string) => Promise<string | null>
  /**
   * Installs the content half of a bundle the site now depends on. Absent where
   * content cannot be applied, which declines it for every install.
   */
  applyContent?: ApplyExtensionContent
  /** The site's `applyBundleContentOnInstall`. */
  applyContentOnInstall?: boolean
  /**
   * Story 459: why an extension that landed cannot be installed as its root and pages
   * are, read before it is granted; one refused is removed again.
   */
  installProblem?: (pkg: BundlePackage) => Promise<string | undefined>
  /**
   * Story 459: makes the root page of one that carries no content, whose content run
   * would otherwise make it; answers why it could not, and the install is undone.
   */
  placeRoot?: (pkg: BundlePackage) => Promise<string | undefined>
  /**
   * False refuses installing and removing here: the dependency belongs in
   * `package.json` and a deploy, so every node has it and it outlives a restart.
   */
  installs?: boolean
  /** A host's own word on where installs happen, said in place of a deploy (story 181). */
  installsElsewhere?: { message: string; url?: string }
  /** What the site takes of a bundle's signature (story 060); anything signed or not, when absent. */
  policy?: ProvenancePolicy
  /** Checks a package directory's signature; `verifyProvenance`, unless a test stands in. */
  verify?: (dir: string) => Promise<ProvenanceResult>
  /** Whether a signature's signer is on this site's Trusted signers list (story 335). */
  trustSigner?: (provenance: ProvenanceResult) => Promise<boolean>
}

export interface InstallOutcome {
  /** How far it reaches, when an install was refused for it or needs a grant (story 324). */
  level?: AccessLevel
  /** What it asks for, folded into the four groups the panel shows. */
  groups?: PermissionGroups
  /** Its extension id, which a config entry is keyed by. */
  id?: string
  ok: boolean
  /**
   * The dependency line the site's `package.json` now holds, so the UI can show
   * exactly what there is to commit: the range as written, and the version that
   * resolved to.
   */
  dependency?: { name: string; range: string; version: string }
  message: string
  /** What happened to the content the bundle carries; absent when it carries none. */
  content?: ContentOutcome
  /**
   * Refused because it asks for permissions the request did not grant, exactly
   * (stories 222, 308): the screen shows them with their reasons, and sends the
   * install again with the grant.
   */
  needsGrant?: boolean
  /** With `needsGrant`: the version that asks, to name when it is granted. */
  version?: string
  /** With `needsGrant`: what it asks for, each with its sentence, its reason and its origins. */
  permissions?: {
    permission: string
    allows: string
    reason: string | null
    origins?: string[]
    /** What the install says before it is granted: only back-office code has one (story 320). */
    warning?: string
  }[]
  /** With `needsGrant`: it asks to act for a user, so the grant names whom (story 308). */
  /** It asks for `user.delegate`: it acts for the person using it (story 325). */
  delegates?: boolean
  /**
   * With `needsGrant`: its page templates sit in a site layout, picked here
   * (story 312). `suggested` is the one it names, when the site has it.
   */
  layout?: { key: string; label: string; values: string[]; suggested?: string }
  /** It changed the code the server loads, which runs once the site restarts (story 241). */
  restartPending?: boolean
  /** Where the version checked was built, from its signature (story 060). */
  provenance?: ProvenanceResult
  /** With a host that installs here (story 824): the job it was given, still under way when `ok`. */
  job?: ExtensionJobView
  /** The file an install from a file keeps in the site, to commit: `bundles/acme-crm-1.2.0.tgz` (story 245). */
  file?: string
}

interface SearchObject {
  package?: {
    name?: string
    version?: string
    description?: string
    publisher?: { username?: string }
    links?: Record<string, string>
  }
}

export interface Marketplace {
  /** Where someone browsing should be sent, when they want more than this list. */
  url(): string
  /** The extensions with the text in them, or all; `problem` says why some may be missing. */
  search(query: string | undefined): Promise<{ items: MarketplaceListing[]; problem?: string }>
  installed(): Promise<InstalledListing[]>
  /**
   * What an install is refused for before anything is installed: its name, its version, the
   * consent, the signature and the level. What the version declares when nothing is.
   */
  check(
    name: string,
    version: string | undefined,
    request: { grant?: readonly string[]; isAdmin?: boolean },
  ): Promise<
    | { ok: true; declared: RegistryDeclaration; provenance: ProvenanceResult }
    | (InstallOutcome & { ok: false })
  >
  install(
    name: string,
    version: string | undefined,
    options?: {
      applyContent?: boolean
      /** The permissions the administrator granted: the bundle's whole list (stories 222, 308). */
      grant?: readonly string[]
      /** Under `user.delegate`, the user a job or an event acts for: whoever grants it (story 325). */
      delegateTo?: string | null
      /** Who is installing, recorded on the grant. */
      by?: string | null
      /** The person installing is an administrator: only one grants the upper levels (story 324). */
      isAdmin?: boolean
      /** They may change a user group here (`mayChangeGroups`). */
      mayChangeGroups?: boolean
    },
  ): Promise<InstallOutcome>
  /** What a version would bring, read from the registry and nothing installed: for a dry run. */
  inspect(
    name: string,
    version?: string,
  ): Promise<
    | {
        ok: true
        server: boolean
        content: boolean
        extensions: boolean
        permissions: string[]
        version: string
        /** A newer one, which needs a later CMS than this site runs. */
        newer?: NeedsCms
        provenance: ProvenanceResult
      }
    | { ok: false; message: string }
  >
  /** A packed bundle on this machine (a `.tgz`), installed as `install` installs one from the registry. */
  installFile(
    file: string,
    options?: {
      applyContent?: boolean
      grant?: readonly string[]
      delegateTo?: string | null
      by?: string | null
      /** The person installing is an administrator: only one grants the upper levels (story 324). */
      isAdmin?: boolean
      /** They may change a user group here (`mayChangeGroups`). */
      mayChangeGroups?: boolean
    },
  ): Promise<InstallOutcome>
  /** Why nothing is removed here, on a site that adds and removes extensions elsewhere. */
  removalRefused(name: string): InstallOutcome | undefined
  uninstall(name: string): Promise<InstallOutcome>
}

export function createMarketplace(options: MarketplaceOptions): Marketplace {
  /** The site's layouts to pick from, the suggestion kept only when the site has it. */
  const layoutChoice = (asked: AskedLayout | undefined): InstallOutcome['layout'] => {
    if (!asked) return undefined
    const values = options.componentsDir ? siteLayouts(options.componentsDir) : []
    const { suggested, ...rest } = asked
    return { ...rest, values, ...(suggested && values.includes(suggested) ? { suggested } : {}) }
  }
  const call = options.fetch ?? fetch
  // The bytes come from the registry the details were read from, or their integrity cannot match.
  const install = options.install ?? installerFrom(options.registry)

  /** The range `package.json` holds for a dependency, as `bun add` wrote it. */
  const rangeFor = async (name: string): Promise<string | undefined> => {
    // Story 326: an extension's range is in its own root's package.json, when it names one.
    const recorded = Object.entries(readRecord(options.siteDir)).find(
      ([, line]) => line.name === name,
    )
    const inRoot = recorded
      ? readPackageJson(join(rootOf(options.siteDir, recorded[0]), 'package.json'))?.dependencies?.[
          name
        ]
      : undefined
    if (inRoot) return inRoot
    try {
      const json = (await Bun.file(join(options.siteDir, 'package.json')).json()) as {
        dependencies?: Record<string, string>
        peerDependencies?: Record<string, string>
      }
      return json.dependencies?.[name] ?? json.peerDependencies?.[name]
    } catch {
      return undefined
    }
  }
  let cached: { at: number; listings: MarketplaceListing[] } | undefined

  /** The `bundles/` file a dependency used to name, removed once nothing names it. */
  const removeUnnamed = (previousRange: string | undefined, keep?: string) => {
    const path = localBundlePath(previousRange)
    if (!path || path === keep) return
    if (localBundlesNamed(options.siteDir).includes(path)) return
    rmSync(join(options.siteDir, path), { force: true })
  }

  const installedVersion = (name: string): string | null =>
    options.extensions.bundles().bundles.find((bundle) => bundle.packageName === name)?.version ??
    null

  /** What is installed here of one listed, asked fresh each time. */
  const installedOf = (listing: { name: string; version: string; installable: boolean }) => {
    const installed = installedVersion(listing.name)
    return {
      installedVersion: installed,
      updates:
        installed !== null &&
        listing.installable &&
        Bun.semver.order(listing.version, installed) > 0,
    }
  }

  const cms = options.cms === undefined ? VERSION : options.cms
  const declaresAt = (name: string, wanted?: string, forCms = cms) =>
    declaresAtRegistry(options.registry, name, wanted, call, forCms)
  const verifyOnly = options.verify ?? ((dir: string) => verifyProvenance(dir))
  /** A signature with whether its signer is trusted, asked fresh each time, since the list changes. */
  const withTrust = async (result: ProvenanceResult): Promise<ProvenanceResult> =>
    result.state === 'signed'
      ? { ...result, trusted: (await options.trustSigner?.(result)) ?? false }
      : result
  const verify = async (dir: string) => withTrust(await verifyOnly(dir))
  const provenanceAt = (name: string, dist: Parameters<typeof provenanceAtRegistry>[1]) =>
    provenanceAtRegistry(name, dist, { fetch: call, verify })

  /** Why the site's policy refuses a version, as an outcome, or undefined when it may be installed. */
  const refusedBySignature = (
    label: string,
    provenance: ProvenanceResult,
  ): (InstallOutcome & { ok: false }) | undefined => {
    const message = signatureRefusal(label, provenance, options.policy)
    return message ? { ok: false, message, provenance } : undefined
  }

  /** Why the person may not grant what it asks for here: its level, by who they are and its signature (story 324). */
  const levelRefused = (
    name: string,
    asked: readonly DeclaredPermission[],
    provenance: ProvenanceResult,
    request: { isAdmin?: boolean; grant?: readonly string[] },
  ): (InstallOutcome & { ok: false }) | undefined => {
    const level = levelOf(asked.map((entry) => entry.permission))
    const why = grantRefusal({
      level,
      grants: asked.length > 0,
      isAdmin: request.isAdmin === true,
      provenance,
    })
    return why
      ? { ok: false, level, message: `${name} was not installed: ${why}`, provenance }
      : undefined
  }

  /** Each installed version's signature, checked once: a version's files do not change. */
  const installedProvenance = new Map<string, Promise<ProvenanceResult>>()
  const provenanceOfInstalled = async (bundle: BundlePackage): Promise<ProvenanceResult> => {
    // Installed from a path or a workspace into its root, as a developer's own is (story 326).
    if (bundle.root && readRecord(options.siteDir)[bundle.id]?.linked) return { state: 'local' }
    const range = await rangeFor(bundle.packageName)
    if (range && /^(workspace|link|file|portal):/.test(range)) return { state: 'local' }
    const key = `${bundle.packageName}@${bundle.version}`
    let found = installedProvenance.get(key)
    if (!found) {
      found = verifyOnly(bundle.directory).catch((error: unknown) => ({
        state: 'unchecked' as const,
        reason: error instanceof Error ? error.message : String(error),
      }))
      installedProvenance.set(key, found)
    }
    const result = await found
    // Not kept: the next look may be able to check it.
    if (result.state === 'unchecked') installedProvenance.delete(key)
    return withTrust(result)
  }

  /** What the Marketplace lists of a package, when it is a valid bundle. */
  const listed = async (
    name: string,
  ): Promise<
    | (Pick<MarketplaceListing, 'version' | 'installable' | 'carries' | 'newer'> & {
        description?: string
        publisher?: string
      })
    | 'unreachable'
    | undefined
  > => {
    const chosen = await declaresAt(name)
    const unfit = typeof chosen !== 'string' && 'unfit' in chosen ? chosen.unfit : undefined
    // One this site can't run is still listed, as its newest version describes it.
    const declared = unfit ? await declaresAt(name, unfit.version, null) : chosen
    if (declared === 'unreachable') return declared
    if (typeof declared === 'string' || 'refused' in declared || 'unfit' in declared)
      return undefined
    const { version, extensions, content, server, description, publisher } = declared
    const newer = unfit ?? declared.newer
    return {
      version,
      installable: !unfit,
      carries: { extensions, content, server },
      ...(newer ? { newer } : {}),
      ...(description ? { description } : {}),
      ...(publisher ? { publisher } : {}),
    }
  }

  /** A package as the Marketplace lists it, with what the registry's search says of it. */
  const listingOf = async (
    pkg: NonNullable<SearchObject['package']> & { name: string },
  ): Promise<MarketplaceListing | 'unreachable' | undefined> => {
    const found = await listed(pkg.name)
    if (!found || found === 'unreachable') return found
    return {
      ...found,
      name: pkg.name,
      description: found.description ?? pkg.description ?? '',
      publisher: pkg.publisher?.username ?? found.publisher ?? null,
      links: {
        npm: pkg.links?.npm ?? `https://www.npmjs.com/package/${pkg.name}`,
        homepage: pkg.links?.homepage ?? null,
        repository: pkg.links?.repository ?? null,
      },
      ...installedOf({ name: pkg.name, ...found }),
    }
  }

  /** Every package carrying a keyword. npm reads two in one search as both, so each is its own. */
  const carrying = async (keyword: string) => {
    const packages = new Map<string, NonNullable<SearchObject['package']> & { name: string }>()
    let read = 0
    for (let page = 0; page < PAGES; page++) {
      const response = await call(
        `${options.registry}/-/v1/search?text=${encodeURIComponent(`keywords:${keyword}`)}&size=${PAGE}&from=${read}`,
        { headers: { accept: 'application/json' } },
      )
      if (!response.ok) throw new Error(`the registry answered ${response.status}`)
      const { objects = [], total } = (await response.json()) as {
        objects?: SearchObject[]
        total?: number
      }
      const before = packages.size
      for (const { package: pkg } of objects)
        if (pkg?.name && isValidPackageName(pkg.name))
          packages.set(pkg.name, { ...pkg, name: pkg.name })
      read += objects.length
      // A registry that takes no `from` answers the same again.
      if (packages.size === before || read >= (total ?? (objects.length < PAGE ? read : Infinity)))
        break
    }
    return [...packages.values()]
  }

  /**
   * Every extension there is, kept for a while, so what is typed is never sent: npm orders by
   * it, filters nothing, and refuses more than 64 characters.
   */
  const everyListing = async (): Promise<{ listings: MarketplaceListing[]; problem?: string }> => {
    if (cached && Date.now() - cached.at < CACHE_MS) return { listings: cached.listings }
    // Extensions published before 0.57 carry the old keyword, and are found too.
    const keywords = [...new Set([options.keyword, LEGACY_EXTENSION_KEYWORD])]
    try {
      const packages = new Map(
        (await Promise.all(keywords.map(carrying))).flat().map((pkg) => [pkg.name, pkg]),
      )
      // Read together: one request each, and one at a time would make the view feel broken.
      const read = await Promise.all([...packages.values()].map(listingOf))
      // The keyword is a claim; the manifest is the thing itself.
      const listings = read.filter(
        (listing): listing is MarketplaceListing => typeof listing === 'object',
      )
      if (read.includes('unreachable')) return { listings, problem: UNREACHABLE_REGISTRY }
      cached = { at: Date.now(), listings }
      return { listings }
    } catch (error) {
      log.warning('The package registry could not be searched: {detail}', {
        detail: error instanceof Error ? error.message : String(error),
      })
      return { listings: [], problem: UNREACHABLE_REGISTRY }
    }
  }

  /** A bundle's permissions, who approved them, and whether it is disabled, for the listing. */
  const grantOf = (bundle: BundlePackage) => ({
    // Story 308: one written before permissions said why runs, flagged.
    schema3: isSchema3(bundle),
    ...grantStateOf(bundle),
  })
  const grantStateOf = (bundle: BundlePackage) => ({
    ...grantRows(bundle),
    // How far it reaches, and what it reached when granted, for Installed's badge (story 324).
    level: levelOf(declaredEntries(bundle).map((entry) => entry.permission)),
    groups: groupsOf(declaredEntries(bundle), { screens: screensOf(bundle.field) }),
    ...(options.grants?.state(bundle).grant?.recorded
      ? { grantedLevel: levelOf(options.grants.state(bundle).grant?.permissions ?? []) }
      : {}),
  })
  const grantRows = (bundle: BundlePackage) => {
    const declared = describePermissions(declaredEntries(bundle))
    if (!options.grants)
      return { permissions: declared, on: true, status: 'on', missing: [], disabledBy: null }
    // Story 309: every extension runs on its grant, screens-only ones included.
    const state = options.grants.state(bundle)
    return {
      permissions: state.declared,
      on: state.on,
      status: state.status,
      missing: state.missing,
      delegates: declaredEntries(bundle).some((entry) => entry.permission === USER_DELEGATE),
      disabledBy: state.disabledBy,
      ...(state.grant?.grantedBy
        ? {
            granted: {
              by: state.grant.grantedBy,
              at: state.grant.grantedAt.toISOString(),
              version: state.grant.version,
            },
          }
        : {}),
    }
  }

  const removalRefused: Marketplace['removalRefused'] = (name) =>
    options.installs === false ? refusedHere(name, 'remove', options.installsElsewhere) : undefined

  /** Everything that refuses an install before any file is touched, whoever then moves them. */
  const check: Marketplace['check'] = async (name, version, request) => {
    if (!isValidPackageName(name))
      return { ok: false, message: `'${name}' is not a package name npm would accept.` }
    if (version !== undefined && !isValidVersion(version))
      return { ok: false, message: `'${version}' is not a version npm would accept.` }

    // What the version being installed carries, read before anything is
    // installed: server code needs an explicit yes (story 194), and only a
    // bundle is installed here at all.
    const declared = await declaresAt(name, version)
    if (declared === 'unreachable')
      return {
        ok: false,
        message: `The package registry could not say what ${name} contains, so it was not installed. Try again in a moment.`,
      }
    if (declared === 'not-a-bundle')
      return {
        ok: false,
        message: `${name} is not an extension for this site, so it was not installed.`,
      }
    if (declared === 'site-package') return sitePackageRefused(name)
    if (declared === 'schema-3') return schema3Refused(name)
    if ('unfit' in declared)
      return {
        ok: false,
        message: `${name} was not installed: ${needsCmsMessage(declared.unfit, cms ?? VERSION)}`,
      }
    if ('refused' in declared)
      return {
        ok: false,
        message: `${name} is not an extension this site takes, so it was not installed: ${declared.refused.join('; ')}.`,
      }
    if (!consented(request, declared.permissions))
      return grantNeeded(name, declared.permissions, '', layoutChoice(declared.layout), {
        id: declared.id,
        screens: declared.screens,
        version: declared.version,
      })
    const provenance = await provenanceAt(name, declared.dist)
    const refused = refusedBySignature(`${name}@${declared.version}`, provenance)
    if (refused) return refused
    const beyond = levelRefused(name, declared.permissions, provenance, request)
    if (beyond) return beyond
    return { ok: true, declared, provenance }
  }

  return {
    url: () => options.marketplaceUrl,

    async search(query) {
      const text = query?.trim().toLowerCase() ?? ''
      const { listings, problem } = await everyListing()
      const items = listings.filter((listing) => matches(listing, text))
      let missed = problem
      // One the registry's search doesn't give, as it has no keyword or is new, is found by its name.
      if (isValidPackageName(text) && !listings.some((listing) => listing.name === text)) {
        const named = await listingOf({ name: text })
        if (named === 'unreachable') missed ??= UNREACHABLE_REGISTRY
        else if (named) items.unshift(named)
      }
      return {
        items: items.map((listing) => ({ ...listing, ...installedOf(listing) })),
        ...(missed ? { problem: missed } : {}),
      }
    },

    async installed() {
      const wired = new Set(options.wired?.() ?? [])
      return Promise.all(
        options.extensions.bundles().bundles.map(async (bundle) => ({
          packageName: bundle.packageName,
          name: bundle.name,
          id: bundle.id,
          version: bundle.version,
          extensionCount: bundle.field.extensions?.length ?? 0,
          carries: bundle.carries,
          wired: wired.has(bundle.id),
          contentApplied: (await options.contentApplied?.(bundle.packageName)) ?? null,
          description: descriptionOf(bundle.directory),
          publisher: authorOf(bundle.directory),
          peerRange: bundle.peerRange,
          ...grantOf(bundle),
          provenance: await provenanceOfInstalled(bundle),
        })),
      )
    },

    check,

    async install(name, version, request = {}) {
      if (options.installs === false) return refusedHere(name, 'add', options.installsElsewhere)
      const checked = await check(name, version, request)
      if (!checked.ok) return checked
      const { declared, provenance } = checked
      // The version that was read and checked, and no other published since.
      const outcome = await added(
        name,
        `${name}@${declared.version}`,
        declared.version,
        request,
        { version: declared.version },
        { id: declared.id ?? name, integrity: declared.dist?.integrity },
      )
      return { ...outcome, provenance }
    },

    async inspect(name, version) {
      if (!isValidPackageName(name))
        return { ok: false, message: `'${name}' is not a package name npm would accept.` }
      const declared = await declaresAt(name, version)
      if (declared === 'unreachable')
        return { ok: false, message: `The package registry could not say what ${name} contains.` }
      if (declared === 'not-a-bundle')
        return { ok: false, message: `${name} is not an extension for this site.` }
      if (declared === 'site-package') return sitePackageRefused(name)
      if (declared === 'schema-3') return schema3Refused(name)
      if ('unfit' in declared)
        return {
          ok: false,
          message: `${name} ${needsCmsMessage(declared.unfit, cms ?? VERSION)}`,
        }
      if ('refused' in declared)
        return {
          ok: false,
          message: `${name} is not an extension this site takes: ${declared.refused.join('; ')}.`,
        }
      const { dist, permissions, title: _title, secrets: _secrets, ...carries } = declared
      return {
        ok: true,
        ...carries,
        permissions: permissions.map((entry) => entry.permission),
        provenance: await provenanceAt(name, dist),
      }
    },

    async installFile(file, request = {}) {
      if (options.installs === false) return refusedHere(file, 'add', options.installsElsewhere)
      const declared = await declaresIn(file)
      if (typeof declared === 'string') return { ok: false, message: declared }
      if (!consented(request, declared.permissions))
        return grantNeeded(declared.name, declared.permissions, '', layoutChoice(declared.layout))
      // Kept in the site's bundles/ (story 245), so it is committed and every
      // node, checkout and CI build installs the same file.
      const kept = keepInSite(options.siteDir, file, declared)
      if (typeof kept === 'string') return { ok: false, message: kept }
      const discard = () => {
        if (kept.copied) rmSync(join(options.siteDir, kept.path), { force: true })
      }
      const provenance = await withTrust(
        await verifyPackage(join(options.siteDir, kept.path)).catch((error: unknown) => ({
          state: 'unchecked' as const,
          reason: error instanceof Error ? error.message : String(error),
        })),
      )
      const refused =
        refusedBySignature(declared.name, provenance) ??
        levelRefused(declared.name, declared.permissions, provenance, request)
      if (refused) {
        discard()
        return refused
      }
      const previous = await rangeFor(declared.name)
      const outcome = await added(declared.name, `./${kept.path}`, undefined, request, undefined, {
        id: declared.id,
      })
      if (!outcome.ok) {
        discard()
        return { ...outcome, provenance }
      }
      removeUnnamed(previous, kept.path)
      return {
        ...outcome,
        provenance,
        file: kept.path,
        message: `${outcome.message} Commit ${kept.path} with it.`,
      }
    },

    removalRefused,

    async uninstall(name) {
      const refused = removalRefused(name)
      if (refused) return refused
      if (!isValidPackageName(name))
        return { ok: false, message: `'${name}' is not a package name npm would accept.` }
      // Story 326: removing one is deleting its root and its line.
      const recorded = Object.entries(readRecord(options.siteDir)).find(
        ([, line]) => line.name === name,
      )
      if (recorded) {
        const [id] = recorded
        const previous = await rangeFor(name)
        rmSync(rootOf(options.siteDir, id), { recursive: true, force: true })
        forgetExtension(options.siteDir, id)
        options.extensions.invalidate()
        removeUnnamed(previous)
        return {
          ok: true,
          message: `${name} was removed. Commit the removal of ${ROOTS_DIR}/${id}/ and the change to ${RECORD_FILE}.`,
        }
      }
      const previous = await rangeFor(name)
      const result = await install('remove', name, options.siteDir)
      options.extensions.invalidate()
      if (result.ok) removeUnnamed(previous)
      return result.ok
        ? {
            ok: true,
            message: `${name} was removed. Commit the changed package.json and bun.lock.`,
          }
        : { ok: false, message: result.output || `Removing ${name} failed.` }
    },
  }

  /** `bun add`, then the checks on what landed, the grant, and the content half. */
  async function added(
    name: string,
    specifier: string,
    version: string | undefined,
    request: {
      applyContent?: boolean
      grant?: readonly string[]
      delegateTo?: string | null
      by?: string | null
      /** The person installing is an administrator: only one grants the upper levels (story 324). */
      isAdmin?: boolean
      /** They may change a user group here (`mayChangeGroups`). */
      mayChangeGroups?: boolean
    },
    checked: { version: string } | undefined,
    into: { id: string; integrity?: string },
  ): Promise<InstallOutcome> {
    // Story 326: into a root of its own, never the site's dependencies.
    const installed = await installIntoRoot(
      options.siteDir,
      { id: into.id, name, specifier, version, integrity: into.integrity },
      install,
    )
    options.extensions.invalidate()
    if (!installed.ok) return { ok: false, message: installed.message }
    const undo = installed.undo

    const range = (await rangeFor(name)) ?? version ?? 'latest'
    const discovered = options.extensions.bundles()
    const found = discovered.bundles.find((bundle) => bundle.packageName === name)
    // The version that landed may turn out to be a site package: never kept (story 306).
    if (
      discovered.problems.some(
        (problem) =>
          problem.packageName === name && problem.problems.includes(SITE_PACKAGE_NOT_INSTALLED),
      )
    ) {
      undo()
      options.extensions.invalidate()
      return sitePackageRefused(name)
    }
    // Story 431: one that landed with its own back-office code is never kept.
    const ownCode = discovered.problems
      .filter((problem) => problem.packageName === name)
      .flatMap((problem) => problem.problems)
      .filter((problem) => problem.includes(BACKOFFICE_CODE_RETIRED))
    if (ownCode.length > 0) {
      undo()
      options.extensions.invalidate()
      return { ok: false, message: `${name} was removed again: ${ownCode.join('; ')}.` }
    }
    if (!found)
      return {
        ok: true,
        dependency: { name, range, version: version ?? range },
        message: `${name} was installed, but it is not a valid extension, so nothing was added to the back office.`,
      }
    // The version whose signature was checked is the one that has to land
    // (story 060): one published in between was never checked.
    if (checked && found.version !== checked.version) {
      undo()
      options.extensions.invalidate()
      return {
        ok: false,
        message: `${name}@${found.version} was published while ${checked.version} was being checked, so it was removed again. Try the install again.`,
      }
    }
    // The version that landed is what counts: a release published between
    // reading the registry and installing may ask for more, or say nothing of why.
    if (isSchema3(found)) {
      undo()
      options.extensions.invalidate()
      return schema3Refused(name, `${name}@${found.version} turned out to`)
    }
    if (!consented(request, declaredEntries(found))) {
      undo()
      options.extensions.invalidate()
      return grantNeeded(
        name,
        declaredEntries(found),
        `${name}@${found.version} turned out to ask for more than was granted, so it was removed again.`,
        layoutChoice(layoutAsked(found.field)),
        { version: found.version },
      )
    }
    const placed = await options.installProblem?.(found)
    if (placed) {
      undo()
      options.extensions.invalidate()
      return { ok: false, message: `${name} was removed again: ${placed}` }
    }
    // What was granted is recorded against the version that landed, for every
    // extension: a grant is what lets one run (story 309).
    const delegates = declaredPermissions(found).includes(USER_DELEGATE)
    if (delegates && !request.delegateTo) {
      undo()
      options.extensions.invalidate()
      return { ok: false, message: `${name} was not installed: ${DELEGATE_NEEDS_PERSON}.` }
    }
    if (found.field.root && !found.carries.content && options.placeRoot) {
      const unplaced = await options
        .placeRoot(found)
        .catch((error: unknown) => (error instanceof Error ? error.message : String(error)))
      if (unplaced) {
        undo()
        options.extensions.invalidate()
        return { ok: false, message: `${name} was removed again: ${unplaced}` }
      }
    }
    await options.grants?.grant(found, request.by ?? null, {
      delegateKey: delegates ? request.delegateTo : null,
    })

    // The content half lands after the dependency, so a refused check leaves
    // the package installed and says why, rather than undoing an install that
    // succeeded.
    let content: ContentOutcome | undefined
    if (found.carries.content) {
      const declined = request.applyContent === false || options.applyContentOnInstall === false
      content =
        declined || !options.applyContent
          ? {
              applied: false,
              message: `Its content was not applied. Run \`crombolo extension install ${name}\` to apply it.`,
            }
          : await options
              .applyContent(name, { mayChangeGroups: request.mayChangeGroups === true })
              .catch((error: unknown) => ({
                applied: false,
                message: `Its content could not be applied: ${error instanceof Error ? error.message : String(error)}`,
              }))
    }
    return {
      ok: true,
      dependency: { name, range, version: found.version },
      // The install lives in this node's node_modules until the dependency is
      // committed; saying so is the difference between a surprise and a plan.
      message: [
        `${name}@${found.version} is installed. Commit ${ROOTS_DIR}/${into.id}/ and ${RECORD_FILE} to keep it across deployments.`,
        ...(found.carries.server ? [TAKES_EFFECT] : []),
        ...(options.grants?.state(found).status === 'off' ? [staysOff(found.name)] : []),
      ].join(' '),
      ...(content ? { content } : {}),
    }
  }
}

/** A package's own description, read leniently: anything unreadable is none. */
/** Who made an installed package, as its `author` says: npm's publisher is not kept with it. */
function authorOf(directory: string): string | null {
  try {
    const json = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as {
      author?: unknown
    }
    const author = json.author
    if (typeof author === 'string') return author.replace(/\s*[<(].*$/, '').trim() || null
    if (
      author &&
      typeof author === 'object' &&
      typeof (author as { name?: unknown }).name === 'string'
    )
      return (author as { name: string }).name
    return null
  } catch {
    return null
  }
}

function descriptionOf(directory: string): string {
  try {
    const json = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as {
      description?: unknown
    }
    return typeof json.description === 'string' ? json.description : ''
  } catch {
    return ''
  }
}

/** Said where installed code runs only once the site restarts. */
export const TAKES_EFFECT = 'It takes effect when the site restarts.'

/** Said of an extension an administrator turned off. */
export const staysOff = (name: string) => `${name} is turned off until it is enabled again.`

/**
 * Whether an install request granted exactly what the extension asks for
 * (stories 222, 308): all of it, nothing it did not ask, and whom it acts for
 * One that asks for nothing needs no grant.
 */
function consented(
  request: { grant?: readonly string[] },
  asked: readonly DeclaredPermission[],
): boolean {
  const permissions = asked.map((entry) => entry.permission)
  if (permissions.length === 0) return true
  const granted = new Set(request.grant ?? [])
  return granted.size === new Set(permissions).size && permissions.every((p) => granted.has(p))
}

/** A refusal the screen answers by showing what it asks for, with the reasons, and the grant. */
function grantNeeded(
  name: string,
  asked: readonly DeclaredPermission[],
  before = '',
  layout?: InstallOutcome['layout'],
  about: { id?: string; screens?: number; version?: string } = {},
): InstallOutcome & { ok: false } {
  return {
    ok: false,
    needsGrant: true,
    permissions: describePermissions(asked),
    level: levelOf(asked.map((entry) => entry.permission)),
    groups: groupsOf(asked, { screens: about.screens }),
    ...(about.id ? { id: about.id } : {}),
    ...(about.version ? { version: about.version } : {}),
    delegates: asked.some((entry) => entry.permission === USER_DELEGATE),
    ...(layout ? { layout } : {}),
    message: `${before ? `${before} ` : ''}${name} asks for these permissions. Grant them, each as it asks, to install it.`,
  }
}

/** A version written before permissions said why (story 308). */
function schema3Refused(
  name: string,
  before = `${name} was not installed:`,
): { ok: false; message: string } {
  return { ok: false, message: `${before} ${SCHEMA_3_NOT_INSTALLED}.` }
}

/** What a site that does not install at runtime says instead, with what to do. */
function refusedHere(
  name: string,
  verb: 'add' | 'remove',
  elsewhere?: { message: string; url?: string },
): InstallOutcome {
  if (elsewhere)
    return {
      ok: false,
      message: elsewhere.url ? `${elsewhere.message} ${elsewhere.url}` : elsewhere.message,
    }
  return {
    ok: false,
    message:
      verb === 'add'
        ? `Packages are not installed from the backoffice on this site. Add ${name} to the site's package.json (bun add ${name}) and deploy, so every server has it.`
        : `Packages are not removed from the backoffice on this site. Remove ${name} from the site's package.json (bun remove ${name}) and deploy.`,
  }
}

export { EXTENSION_KEYWORD }
