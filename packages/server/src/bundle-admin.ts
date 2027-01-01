/**
 * Installed bundles, managed (stories 194, 222, 225, 241): the list, install,
 * uninstall, disable and enable, each audited. One implementation behind
 * Settings → Bundles, the remote protocol and the CLI on the site's own machine.
 */

import { rmSync } from 'node:fs'
import { join } from 'node:path'
import type { BundlePackage, ExtensionRegistry } from '@crombolo/backoffice-host'
import {
  createExtensionRegistry,
  type ExtensionSetting,
  extensionShapeProblems,
  isUpperLevel,
  LEVEL_WORDS,
  levelOf,
  readSettings,
  settingValueProblem,
  USER_DELEGATE,
} from '@crombolo/backoffice-host/registry'
import type { SiteForms } from '@crombolo/core'
import {
  AccessPageError,
  appendCacheInstruction,
  ContentTypeRepository,
  type Db,
  ExtensionJobRepository,
  ExtensionSettingRepository,
  ownerTablesIn,
  purgeOwnerTables,
  recordedOwner,
  SITE_OWNER,
  TransferRunRepository,
  tablesStateKey,
} from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import {
  type BundleGrants,
  createBundleGrants,
  DELEGATE_NEEDS_PERSON,
  declaredPermissions,
} from './bundle-grants.ts'
import { CommandError, installBundleContent, KEEPING_WORDS } from './bundle-install.ts'
import { componentsWritten } from './bundle-sections.ts'
import { siteLayouts } from './components.ts'
import { type CromboloConfig, contentLocked } from './config.ts'
import {
  type ExtensionJobs,
  type ExtensionJobView,
  giveUpJob,
  jobsIn,
  jobView,
  underWayMessage,
} from './extension-jobs.ts'
import { type ExtensionLock, extensionLockFor } from './extension-lock.ts'
import {
  type ExtensionOffer,
  type FormUsingExtension,
  formsInFiles,
  formsStop,
  formsUsing,
} from './extension-offers.ts'
import { importedBySite } from './extension-process.ts'
import {
  extensionInstallProblem,
  openableBy,
  placeRootAlone,
  type RootSummary,
  removeExtensionItems,
  rootInUse,
  rootSummary,
  shippedPagesIn,
  type UpgradeChanges,
  upgradeChanges,
} from './extension-root.ts'
import { grantRefusal } from './grant-policy.ts'
import { createHostInstalls, type HostOptions } from './host-installs.ts'
import { readKeyedLines, writeKeyedLines } from './keyed-lines.ts'
import {
  createMarketplace,
  type InstalledListing,
  type InstallOutcome,
  type Marketplace,
  type PackageInstaller,
  staysOff,
} from './marketplace.ts'
import { packagesMissing } from './packages-wait.ts'
import { describeProvenance, type ProvenancePolicy } from './provenance.ts'
import { markRestartPending, type RestartPending, restartPending } from './restart-pending.ts'
import { keptLine, revertImport } from './revert-import.ts'
import { sealSecret } from './secrets.ts'
import {
  recordSettingsEdit,
  type SettingsScope,
  settingsPlace,
  tooLarge,
} from './settings-edits.ts'
import { extensionSettingsFile } from './settings-files.ts'
import { signerTrusted } from './site-trust.ts'
import { MASKED } from './webhooks.ts'
import { CONTENT_LOCKED, currentWorkspace, editedAtDetail } from './workspaces.ts'

/** A value kept sealed, a secret, which never leaves its site. Pure. */
const isSealed = (value: unknown) =>
  Boolean(value && typeof value === 'object' && 'sealed' in (value as object))

/** Who acted, and from where, for the audit log. */
export interface BundleActor {
  id: string | null
  name: string
  email: string | null
  /** An administrator: only one grants Acts as you (story 324). */
  isAdmin: boolean
  source: 'request' | 'cli'
  ipAddress?: string | null
  forwardedFor?: string | null
}

export interface InstalledBundles {
  installs: boolean
  /** Installs go through the site's host, and what it carries out, the latest for each extension (story 824). */
  jobs?: ExtensionJobView[]
  installsElsewhere: { message: string; url?: string } | null
  /** Code installed here that runs once the site restarts. */
  restartPending: RestartPending | null
  /** What this site takes of a bundle's signature (story 060). */
  policy: ProvenancePolicy
  /** The data removed extensions left behind, kept until deleted (story 328). */
  left: { id: string; tables: string[] }[]
  items: (InstalledListing & {
    settings?: SettingView[]
    couldNotStart?: string
    /** Components an earlier install copied into the site's `components/`, to review (story 312). */
    copiedComponents?: string[]
    /** Its root page, with the pages under it, and what removing it does with them (story 459). */
    root?: RootSummary
    /** The fields and functions it offers the site's forms (story 750), where it runs. */
    offers?: Pick<ExtensionOffer, 'fields' | 'functions'>
    /** The forms that ask for its fields, which take no entries without it. */
    forms?: FormUsingExtension[]
    /** The same, as a person is told before it is turned off or removed. */
    formsWarning?: string
  })[]
}

/** A setting as Installed shows it (story 310): its value, masked when secret, and whether the config locks it. */
export interface SettingView extends ExtensionSetting {
  key: string
  value: unknown
  locked: boolean
}

/** Settings sent with an install, as a request carries them: an object, or nothing. */
export const settingsIn = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined

export interface InstallRequest {
  /** A package name, or with `file` a packed bundle on this machine. */
  name: string
  version?: string
  file?: boolean
  applyContent?: boolean
  grant?: readonly string[]
  /**
   * Under `user.delegate`, the user a job or an event acts for (story 325): the
   * person granting it, which is the actor's own key unless named.
   */
  delegateTo?: string | null
  /** Its settings' values, saved once it is installed: the layout picked for it (story 312). */
  settings?: Readonly<Record<string, unknown>>
}

export interface SwitchOutcome {
  status: number
  ok: boolean
  on?: boolean
  message: string
  /** It is granted and on, and its server half could not start, saying why (story 346). */
  couldNotStart?: string
  /** Its root page is in place now, made or kept (story 467). */
  placed?: boolean
  /** Its root page went to the recycle bin (story 467). */
  removed?: boolean
  /** Refused as a locked site refuses content, naming where it is edited (story 544). */
  locked?: true
}

/** The request a back-office call came in, for the workspace it names (story 544). */
export interface SettingsRequest {
  request: Request
  principal: { id: string; name: string }
}

export interface BundleAdmin {
  /** What is installed; with `from`, each extension's settings as the workspace it names holds them. */
  installed(from?: SettingsRequest): Promise<InstalledBundles>
  /** What the site's host carries out, or carried out last, for each extension (story 824). */
  jobs(): Promise<ExtensionJobView[]>
  /** Ends a job its host has gone silent on, by the extension's id or package. */
  giveUp(actor: BundleActor, name: string): Promise<SwitchOutcome & { job?: ExtensionJobView }>
  /** The runner of those jobs, where this server asks a host. */
  hostJobs?: ExtensionJobs
  /** What installing a version would bring, with nothing installed. */
  inspect: Marketplace['inspect']
  install(actor: BundleActor, request: InstallRequest): Promise<InstallOutcome>
  /**
   * What upgrading an installed extension replaces that this site changed since its
   * install (story 459), read before it runs; undefined when none is installed by that name.
   */
  upgradePreview(name: string): Promise<UpgradeChanges | undefined>
  /**
   * Removes an extension (story 328): stops it, forgets its grant and settings,
   * deletes its root, its build and its line, and keeps its data unless
   * `dropData`; `dropContent` first takes out the content its install applied
   * (`revertContent`, its name before 0.61, still read).
   */
  uninstall(
    actor: BundleActor,
    name: string,
    options?: { dropData?: boolean; dropContent?: boolean; revertContent?: boolean },
  ): Promise<
    InstallOutcome & {
      dropped?: string[]
      roleLeft?: string
      dataKept?: boolean
      /** The root it sent to the recycle bin, with the pages under it (story 459). */
      root?: RootSummary
    }
  >
  /** Deletes the data an extension removed earlier left behind: its tables and its folder. */
  dropLeftData(actor: BundleActor, id: string): Promise<SwitchOutcome & { dropped?: string[] }>
  /** Turns a bundle's server features off or on; `id` is its bundle id or its package name. */
  setEnabled(actor: BundleActor, id: string, enabled: boolean): Promise<SwitchOutcome>
  /**
   * Sets an extension's settings (story 310): those the config does not lock;
   * `null` takes one back to its default, and a secret's mask keeps what is stored.
   * Secrets are kept here, sealed; the rest in the workspace `from` names, else in Main,
   * and a locked site takes secrets only (story 544). Every server starts it again with
   * what is saved in Main (story 825).
   */
  setSettings(
    actor: BundleActor,
    id: string,
    values: Readonly<Record<string, unknown>>,
    from?: SettingsRequest,
  ): Promise<SwitchOutcome>
  /**
   * Grants an installed extension exactly what its installed version asks for
   * (story 309), and for `user.delegate` who granted it (story 325); refused,
   * saying what differs, otherwise.
   */
  grant(
    actor: BundleActor,
    id: string,
    request: { grant: readonly string[]; delegateTo?: string | null },
  ): Promise<SwitchOutcome>
  /**
   * Places an installed extension's root page (story 459) where it carries no content, as an
   * install from the back office does, for a site whose installs happen elsewhere; with
   * `check`, only says why it could not be. One that carries content has its root made by its
   * content run, so it is only checked. Refused, saying why: a path taken, no page at its
   * parent path, no type of that name.
   */
  placeRoot(actor: BundleActor, id: string, request?: { check?: boolean }): Promise<SwitchOutcome>
  /**
   * Sends the root page an extension no longer installed owned, and what is under it, to the
   * recycle bin, as removing it in Settings does (story 459), for a site whose extensions are
   * removed elsewhere. Found by the extension's id in what the CMS recorded, since its package
   * is gone. Refused while it is still installed; nothing to do when it owns none here.
   */
  removeRoot(actor: BundleActor, id: string): Promise<SwitchOutcome>
}

/** What a remove says of the root it sent to the recycle bin (story 459). Pure. */
export const binnedLine = (root: Pick<RootSummary, 'name' | 'path' | 'pages'>): string =>
  `Its root, ${root.name} (${root.path}), ${root.pages === 0 ? 'is' : `and the ${root.pages === 1 ? 'page' : `${root.pages} pages`} under it are`} in the recycle bin.`

/** What restarting will make live, said after an install that changed code. */
export const RESTART_NOTICE = 'It takes effect when the site restarts: `crombolo restart`.'

export function createBundleAdmin(options: {
  db: Db
  config: CromboloConfig
  marketplace: Marketplace
  extensions: Pick<ExtensionRegistry, 'bundles'>
  bundleGrants: Pick<BundleGrants, 'disable' | 'enable' | 'grant' | 'state' | 'forget'> &
    Partial<Pick<BundleGrants, 'granted'>>
  /** Granted extensions that could not start, and why (story 311). */
  failed?: () => readonly { id: string; reason: string }[]
  /** Stops an extension's running process, where this node runs one (story 328). */
  stopExtension?: (id: string) => Promise<void>
  /**
   * Brings an extension's server half to what its grant says now, on every node
   * (story 346): started when granted and on, stopped when off, unmounted when
   * removed. Answers whether it runs here, or why it could not start; nothing
   * where no server runs here, as on the CLI. `restart`: what changed waits for one (story 825).
   */
  changed?: (
    id: string,
  ) => Promise<{ running: boolean; reason?: string; restart?: boolean } | undefined>
  /** What an extension that runs here offers the site's forms (story 750). */
  offers?: (id: string) => ExtensionOffer | undefined
  /** Story 543: the locked site's check; built from the config unless given, null for none. */
  extensionLock?: ExtensionLock | null
  /** Story 544: where a settings request works, the workspace it names or Main. */
  settingsScope?: SettingsScope
  /** Story 824: installs, upgrades and removals go through the site's host. */
  host?: HostOptions
}): BundleAdmin {
  const { db, config, marketplace, extensions, bundleGrants } = options
  const lock =
    options.extensionLock === undefined
      ? extensionLockFor(config)
      : (options.extensionLock ?? undefined)

  /** Every node brings it up to date; how it went on this one, where a server runs here. */
  const startedNow = async (
    id: string,
  ): Promise<{ running: boolean; reason?: string; restart?: boolean } | undefined> =>
    options.changed?.(id).catch((error: unknown) => ({
      running: false,
      reason: error instanceof Error ? error.message : String(error),
    }))
  const notStarted = (outcome: SwitchOutcome, reason: string): SwitchOutcome => ({
    ...outcome,
    couldNotStart: reason,
    message: `${outcome.message} It could not start: ${reason}`,
  })
  /** Started, stopped or unmounted to match its grant; an answer that says when it could not start. */
  const afterSwitch = async (
    pkg: { id: string; name: string; carries: { server?: boolean } },
    outcome: SwitchOutcome,
  ): Promise<SwitchOutcome> => {
    if (!outcome.ok || !pkg.carries.server) return outcome
    const now = await startedNow(pkg.id)
    if (!outcome.on || now?.running !== false || !now.reason) return outcome
    return notStarted(outcome, now.reason)
  }
  const options_ = options
  /**
   * The data removed extensions left (story 328): an owner the tables ledger
   * records that no installed package is, nor the site, nor a bundle the
   * config wires, with its tables.
   */
  const leftData = async (): Promise<{ id: string; tables: string[] }[]> => {
    const rows = await db.q
      .selectFrom('key_value')
      .select('key')
      .where('key', 'like', 'Crombolo.Tables.%.State')
      .execute()
      .catch(() => [])
    // What is installed, the site, and a bundle the site wires as its own code. A removed
    // extension stays in the running config's bundles until the restart, so it is not one.
    const discovered = extensions.bundles().bundles
    const installed = new Set([
      ...discovered.map((pkg) => pkg.id),
      ...config.bundles
        .map((bundle) => bundle.id)
        .filter((id) => discovered.some((pkg) => pkg.id === id && !pkg.root)),
      SITE_OWNER,
    ])
    const out: { id: string; tables: string[] }[] = []
    for (const { key } of rows) {
      const id = key.slice('Crombolo.Tables.'.length, -'.State'.length)
      if (installed.has(id)) continue
      const place = await recordedOwner(db, config, id)
      out.push({ id, tables: place ? await ownerTablesIn(db, place).catch(() => []) : [] })
    }
    return out.sort((a, b) => a.id.localeCompare(b.id))
  }
  /** Its tables, schema and role, or its SQLite tables and ledger, without a backup (story 328). */
  const dropData = async (id: string): Promise<{ tables: string[]; roleLeft?: string }> => {
    const place = await recordedOwner(db, config, id)
    if (!place) return { tables: [] }
    return purgeOwnerTables(db, place, { by: config.nodeId, stateKey: tablesStateKey(id) })
  }
  /** The site's forms as its files say; none where they cannot be read, which the check says. */
  const drawnForms = (): SiteForms => {
    try {
      return formsInFiles(config)
    } catch {
      return { forms: [], problems: [] }
    }
  }
  const offered = (id: string, drawn: SiteForms) => {
    const offer = options.offers?.(id)
    const forms = formsUsing(drawn, id)
    return {
      ...(offer && offer.fields.length + offer.functions.length > 0
        ? { offers: { fields: offer.fields, functions: offer.functions } }
        : {}),
      ...(forms.length > 0 ? { forms, formsWarning: formsStop(forms) } : {}),
    }
  }
  const audit = (actor: BundleActor, action: string, entityName: string, detail: string | null) =>
    recordAudit(db, {
      category: 'system',
      action,
      entityType: 'Bundle',
      entityName,
      detail,
      source: actor.source,
      userKey: actor.id,
      userName: actor.name,
      ipAddress: actor.ipAddress ?? null,
      forwardedFor: actor.forwardedFor ?? null,
    })
  const find = (name: string) =>
    extensions.bundles().bundles.find((bundle) => bundle.packageName === name || bundle.id === name)

  /**
   * An extension's stored settings where the request works: in a workspace, its copy of the
   * settings file over the secrets Main keeps (story 544).
   */
  const storedSettings = async (id: string): Promise<Record<string, unknown>> => {
    const shared = (await new ExtensionSettingRepository(db).of(id).catch(() => ({}))) as Record<
      string,
      unknown
    >
    if (!currentWorkspace()) return shared
    const own = Object.fromEntries(Object.entries(shared).filter(([, value]) => isSealed(value)))
    const text = await settingsPlace(db, extensionSettingsFile(id)).read()
    for (const [key, item] of readKeyedLines(text)) if (!isSealed(item.value)) own[key] = item.value
    return own
  }
  /** Where a settings request works: a refusal, a workspace to run in, or undefined for Main. */
  const placeOf = (from: SettingsRequest | undefined) =>
    from && options.settingsScope
      ? options.settingsScope(from.request, from.principal as Parameters<SettingsScope>[1])
      : Promise.resolve(undefined)
  /** What a locked site says of a setting it does not take (story 544). */
  const lockedWords = () => {
    const at = config.contentEditedAt?.trim()
    return at ? editedAtDetail(at) : CONTENT_LOCKED.detail
  }

  /** Each setting with its value, and whether the config locks it; a secret's value masked. */
  const settingsView = async (pkg: BundlePackage) => {
    const declared = readSettings(pkg.field.settings)
    if (!('settings' in declared)) return []
    const stored = await storedSettings(pkg.id)
    const locked = config.extensions?.[pkg.id]?.settings ?? {}
    const layouts = siteLayouts(config.componentsDir)
    return Object.entries(declared.settings).map(([key, setting]) => {
      const given =
        key in locked
          ? locked[key]
          : key in stored
            ? (stored as Record<string, unknown>)[key]
            : setting.default
      // A layout it suggests that the site has not got is no choice at all.
      const value =
        setting.type === 'layout' && typeof given === 'string' && !layouts.includes(given)
          ? undefined
          : given
      return {
        key,
        ...setting,
        ...(setting.type === 'layout' ? { values: layouts } : {}),
        value: setting.secret && value !== undefined ? MASKED : (value ?? null),
        locked: key in locked,
      }
    })
  }

  /** Saves settings, answering too the extension whose server half reads what was saved. */
  const keepSettings = async (
    actor: BundleActor,
    id: string,
    values: Readonly<Record<string, unknown>>,
    from?: SettingsRequest,
  ): Promise<{ outcome: SwitchOutcome; reads?: BundlePackage }> => {
    const place = await placeOf(from)
    if (place instanceof Response) {
      const body = (await place.json().catch(() => ({}))) as { title?: string; detail?: string }
      return {
        outcome: {
          status: place.status,
          ok: false,
          message: [body.title, body.detail].filter(Boolean).join('. ') || 'Not saved.',
        },
      }
    }
    if (place) return place.run(() => keepSettings(actor, id, values))
    const pkg = find(id)
    if (!pkg)
      return {
        outcome: { status: 404, ok: false, message: `No installed extension is called "${id}".` },
      }
    const declared = readSettings(pkg.field.settings)
    const settings = 'settings' in declared ? declared.settings : {}
    const locked = config.extensions?.[pkg.id]?.settings ?? {}
    const problems: string[] = []
    for (const [key, value] of Object.entries(values)) {
      const setting = settings[key]
      if (!setting) problems.push(`${pkg.name} has no setting "${key}"`)
      else if (key in locked) problems.push(`${setting.label} is set in the site's config`)
      else if (value !== null && value !== MASKED) {
        const problem = settingValueProblem(setting, value)
        if (problem) problems.push(problem)
        else if (
          setting.type === 'layout' &&
          !siteLayouts(config.componentsDir).includes(value as string)
        )
          problems.push(`${setting.label}: the site has no component "${value}"`)
      }
    }
    if (problems.length > 0)
      return { outcome: { status: 400, ok: false, message: `${problems.join('; ')}.` } }
    // The mask sent back keeps what is stored.
    const given = Object.entries(values).filter(([, value]) => value !== MASKED)
    const secrets = given.filter(([key]) => settings[key]?.secret)
    const carried = given.filter(([key]) => !settings[key]?.secret)
    if (carried.length > 0 && contentLocked(config))
      return { outcome: { status: 409, ok: false, locked: true, message: lockedWords() } }
    if (secrets.length > 0 && !config.secretKey)
      return {
        outcome: {
          status: 409,
          ok: false,
          message: 'Keeping a secret setting needs CROMBOLO_SECRET_KEY set on the server.',
        },
      }
    const by = actor.email ?? actor.name
    const file = extensionSettingsFile(pkg.id)
    const workspace = currentWorkspace()
    if (carried.length > 0) {
      const here = settingsPlace(db, file)
      const items = readKeyedLines(await here.read())
      for (const [key, value] of carried)
        if (value === null) items.delete(key)
        else items.set(key, { key, value })
      const text = writeKeyedLines(items.values()) || null
      const refused = workspace ? await here.write(text, actor.id ?? undefined) : tooLarge(text)
      if (refused) return { outcome: { status: 413, ok: false, message: refused } }
    }
    // Secrets never leave this site: sealed in Main, never in a workspace or a file.
    await recordSettingsEdit(
      db,
      file,
      workspace ? undefined : (actor.id ?? undefined),
      async (tx) => {
        const store = new ExtensionSettingRepository(tx)
        for (const [key, value] of workspace ? secrets : given)
          await store.set(
            pkg.id,
            key,
            value === null
              ? undefined
              : settings[key]?.secret
                ? { sealed: sealSecret(String(value), config.secretKey as string) }
                : value,
            by,
          )
      },
    )
    await audit(
      actor,
      'Settings',
      `${pkg.packageName}@${pkg.version}`,
      Object.keys(values).join(', '),
    )
    return {
      outcome: { status: 200, ok: true, message: `${pkg.name}'s settings are saved.` },
      // In a workspace only secrets are Main's; the rest are read once it is published.
      ...(pkg.carries.server && (!workspace || secrets.length > 0) ? { reads: pkg } : {}),
    }
  }

  const host = options.host
    ? createHostInstalls(
        {
          db,
          config,
          marketplace,
          extensions,
          bundleGrants,
          lock,
          audit,
          keepSettings,
          startedNow,
          dropData,
        },
        options.host,
      )
    : undefined
  /** Refused while a host installs, upgrades or removes it: what is there now is about to change. */
  const busy = async (name: string): Promise<SwitchOutcome | undefined> => {
    if (!options.host) return undefined
    const job = await new ExtensionJobRepository(db).underWay(name).catch(() => undefined)
    return job ? { status: 409, ok: false, message: underWayMessage(job) } : undefined
  }
  const silentMs = options.host?.times?.silentMs

  return {
    ...(host ? { hostJobs: host.jobs } : {}),
    jobs: () => jobsIn(db, silentMs),

    async giveUp(actor, name) {
      const { job, ...outcome } = await giveUpJob(db, name, actor.name, silentMs)
      if (!outcome.ok || !job) return outcome
      await audit(
        actor,
        'Give up',
        `${job.packageName}@${job.version}`,
        `gave up on ${{ install: 'installing', upgrade: 'upgrading', remove: 'removing' }[job.kind]} it; the host had not answered`,
      )
      await (options.host?.tell() ??
        appendCacheInstruction(db, { kind: 'extensions', payload: { jobs: true } }))
      host?.jobs.wake()
      return { ...outcome, job: jobView(job) }
    },

    async inspect(name, version) {
      const locked = await lock?.install({ name, version })
      if (locked && !locked.ok) return locked
      return marketplace.inspect(name, locked?.version ?? version)
    },

    async upgradePreview(name) {
      const pkg = find(name)
      if (pkg?.bundleType !== 'extension') return undefined
      return upgradeChanges(db, config, pkg)
    },

    async installed(from) {
      const place = await placeOf(from)
      // A read the workspace refuses lists Main's settings.
      if (place && !(place instanceof Response)) return place.run(() => this.installed())
      const drawn = drawnForms()
      return {
        installs: config.runtimeInstalls || host !== undefined,
        installsElsewhere:
          config.runtimeInstalls || host ? null : (config.installsElsewhere ?? null),
        ...(host ? { jobs: await jobsIn(db, silentMs) } : {}),
        // Story 1328: none is asked for while it would start the site without its packages.
        restartPending: packagesMissing(config.siteDir)
          ? null
          : (restartPending(config.siteDir) ?? null),
        policy: config.bundlePolicy,
        left: await leftData(),
        items: await Promise.all(
          (await marketplace.installed()).map(async (item) => {
            const pkg = find(item.packageName)
            if (!pkg) return item
            // Story 459: what it is left off for is known from its package, on any node.
            const shape = extensionShapeProblems(pkg.field, pkg.directory)
            const failed =
              options.failed?.().find((candidate) => candidate.id === pkg.id) ??
              (shape.length > 0 ? { reason: shape.join('; ') } : undefined)
            const run =
              pkg.bundleType === 'extension'
                ? await new TransferRunRepository(db)
                    .appliedForPackage(pkg.packageName)
                    .catch(() => undefined)
                : undefined
            const copied = run ? componentsWritten(config, run.id) : []
            const root =
              pkg.bundleType === 'extension'
                ? await rootSummary(db, pkg.id).catch(() => undefined)
                : undefined
            return {
              ...item,
              ...(root ? { root } : {}),
              settings: await settingsView(pkg),
              ...offered(pkg.id, drawn),
              ...(failed ? { couldNotStart: failed.reason } : {}),
              ...(copied.length > 0 ? { copiedComponents: copied } : {}),
            }
          }),
        ),
      }
    },

    async setSettings(actor, id, values, from) {
      const { outcome, reads } = await keepSettings(actor, id, values, from)
      if (!reads) return outcome
      const now = await startedNow(reads.id)
      // One the site's code imports, or whose new version waits for the restart, waits too.
      if (now?.restart || importedBySite(config, reads.id)) {
        markRestartPending(config.siteDir, `${reads.name}'s settings changed`)
        return {
          ...outcome,
          message: `${outcome.message} They take effect when the site restarts.`,
        }
      }
      return now?.reason ? notStarted(outcome, now.reason) : outcome
    },

    async install(actor, request) {
      if (host && !request.file) return host.install(actor, request)
      const locked = await lock?.install(request)
      if (locked && !locked.ok) return { ok: false, message: locked.message }
      const version = locked?.version ?? request.version
      const asked = {
        applyContent: request.applyContent !== false,
        grant: request.grant ?? [],
        delegateTo: request.delegateTo ?? actor.id ?? null,
        by: actor.email ?? actor.name,
        isAdmin: actor.isAdmin,
      }
      const outcome = request.file
        ? await marketplace.installFile(request.name, asked)
        : await marketplace.install(request.name, version, asked)
      if (!outcome.ok) return outcome
      const name = outcome.dependency?.name ?? request.name
      const landed = find(name)
      await audit(
        actor,
        'Install',
        outcome.dependency ? `${name}@${outcome.dependency.version}` : name,
        [
          `granted ${LEVEL_WORDS[levelOf(asked.grant)].label}: ${asked.grant.length > 0 ? asked.grant.join(', ') : 'nothing'}${asked.grant.includes(USER_DELEGATE) && asked.delegateTo ? `, acting for ${asked.delegateTo} when nobody is using it` : ''}`,
          outcome.provenance ? describeProvenance(outcome.provenance) : undefined,
        ]
          .filter(Boolean)
          .join('; ') || null,
      )
      // The layout picked in the install panel, and any other setting given with it.
      if (landed && request.settings && Object.keys(request.settings).length > 0) {
        const { outcome: saved } = await keepSettings(actor, landed.id, request.settings)
        if (!saved.ok)
          return { ...outcome, message: `${outcome.message ?? 'Installed.'} ${saved.message}` }
      }
      if (!landed?.carries.server) return outcome
      markRestartPending(config.siteDir, `${name}@${landed.version} installed`)
      return { ...outcome, restartPending: true }
    },

    async uninstall(actor, name, options = {}) {
      if (host)
        return host.uninstall(actor, name, {
          dropData: options.dropData === true,
          dropContent: options.dropContent ?? options.revertContent ?? false,
        })
      // Before anything of it goes: its grant, settings and content stay where its files do.
      const refused = marketplace.removalRefused(name)
      if (refused) return refused
      const locked = await lock?.uninstall(name)
      if (locked && !locked.ok) return { ok: false, message: locked.message }
      const before = find(name)
      const id = before?.id
      const dropContent = options.dropContent ?? options.revertContent ?? false
      // The site's own code wires a bundle; an extension in a root of its own never is (story 326).
      if (id && !before?.root && config.bundles.some((bundle) => bundle.id === id))
        return {
          ok: false,
          message: `${name} is wired in the site's crombolo.config.ts, as the site's own code: take it out of \`bundles\` and deploy that first.`,
        }
      const mayOpen = openableBy(actor)
      const root = id ? await rootSummary(db, id) : undefined
      // Story 816: before anything goes. With its content going too, the two are asked as one.
      const run = dropContent
        ? await new TransferRunRepository(db).appliedForPackage(name)
        : undefined
      const used = id && !run ? await rootInUse(db, id, mayOpen) : undefined
      if (used) return { ok: false, message: `${name} was not removed. ${used}` }
      // The order is the story's: content, stop, revoke, files, then data.
      let left = ''
      if (dropContent) {
        if (run) {
          const reverted = await revertImport(
            db,
            config,
            run.id,
            {
              nodeId: config.nodeId,
              backOfficePath: config.backOfficePath,
              mayOpen,
              ...(root ? { alongside: [root.key] } : {}),
            },
            KEEPING_WORDS,
          )
          if (!reverted.runId)
            return {
              ok: false,
              message: `${name}'s content could not be put back, so it was not removed: ${reverted.check.findings.map((finding) => finding.message).join('; ')}`,
            }
          left = keptLine(reverted.files)
        }
      }
      if (id) {
        await options_.stopExtension?.(id).catch(() => {})
        await bundleGrants.forget(id)
        await new ExtensionSettingRepository(db).forget(id).catch(() => {})
        // Its build goes either way; its data folder only with its data.
        const home = join(config.siteDir, '.crombolo', 'extensions', id)
        if (options.dropData) rmSync(home, { recursive: true, force: true })
        else
          for (const part of ['build', 'backoffice'])
            rmSync(join(home, part), { recursive: true, force: true })
      }
      const outcome = await marketplace.uninstall(name)
      if (!outcome.ok) return outcome
      // Story 459: its root and what is under it go to the recycle bin; its types wait for it.
      let rootLeft: string | undefined
      const binned = id
        ? await removeExtensionItems(db, config, id).catch(async (error: unknown) => {
            if (!(error instanceof AccessPageError)) throw error
            rootLeft = `Its pages are still here. ${await error.said(mayOpen)}`
            return undefined
          })
        : undefined
      let dropped: string[] = []
      let roleLeft: string | undefined
      if (id && options.dropData) {
        const purged = await dropData(id)
        dropped = purged.tables
        roleLeft = purged.roleLeft
      }
      await audit(
        actor,
        'Uninstall',
        name,
        [
          options.dropData ? 'removed with its data' : 'removed; its data kept',
          dropContent ? 'and the content it added' : '',
          binned ? `its root ${binned.path} to the recycle bin` : '',
          roleLeft ? `the role ${roleLeft} could not be dropped` : '',
        ]
          .filter(Boolean)
          .join(', '),
      )
      const result = {
        ...outcome,
        ...(options.dropData ? { dropped } : { dataKept: true }),
        ...(roleLeft ? { roleLeft } : {}),
        ...(binned ? { root: binned } : {}),
        message: [
          outcome.message,
          left,
          binned ? binnedLine(binned) : (rootLeft ?? ''),
          options.dropData
            ? dropped.length > 0
              ? `Its data was deleted: ${dropped.join(', ')}.`
              : ''
            : 'Its data was kept, under Installed, "Data left by…", in case it is installed again.',
          roleLeft
            ? `The role ${roleLeft} could not be dropped from here: your host made it, so ask them to.`
            : '',
        ]
          .filter(Boolean)
          .join(' '),
      }
      if (!before?.carries.server) return result
      // One running in a process of its own is unmounted now; one the site's code imported waits.
      if (id && (await options_.changed?.(id).catch(() => undefined))) return result
      markRestartPending(config.siteDir, `${name} removed`)
      return { ...result, restartPending: true }
    },

    async dropLeftData(actor, id) {
      if (extensions.bundles().bundles.some((pkg) => pkg.id === id))
        return {
          status: 409,
          ok: false,
          message: `${id} is installed: remove it with its data, or keep both.`,
        }
      const purged = await dropData(id)
      rmSync(join(config.siteDir, '.crombolo', 'extensions', id), { recursive: true, force: true })
      await audit(
        actor,
        'Purge',
        id,
        `its data deleted: ${purged.tables.join(', ') || 'no tables'}`,
      )
      return {
        status: 200,
        ok: true,
        dropped: purged.tables,
        message: `The data ${id} left was deleted.${purged.roleLeft ? ` The role ${purged.roleLeft} could not be dropped from here: your host made it, so ask them to.` : ''}`,
      }
    },

    async grant(actor, id, request) {
      const pkg = find(id)
      if (!pkg)
        return { status: 404, ok: false, message: `No installed extension is called "${id}".` }
      const crossing = await busy(pkg.id)
      if (crossing) return crossing
      const asks = declaredPermissions(pkg)
      const missing = asks.filter((permission) => !request.grant.includes(permission))
      const extra = request.grant.filter((permission) => !asks.includes(permission))
      if (missing.length > 0 || extra.length > 0)
        return {
          status: 409,
          ok: false,
          message: [
            `${pkg.name} asks for other permissions than were granted.`,
            missing.length > 0 ? `Not granted: ${missing.join(', ')}.` : '',
            extra.length > 0 ? `Not asked for: ${extra.join(', ')}.` : '',
          ]
            .filter(Boolean)
            .join(' '),
        }
      // The upper levels: an administrator, a package someone vouched for, and the host's rule (story 324).
      const level = levelOf(asks)
      const provenance = isUpperLevel(level)
        ? (await marketplace.installed()).find((item) => item.id === pkg.id)?.provenance
        : undefined
      const refused = grantRefusal({
        level,
        grants: asks.length > 0,
        isAdmin: actor.isAdmin,
        provenance,
      })
      if (refused) return { status: 403, ok: false, message: `${pkg.name}: ${refused}` }
      const delegateKey = asks.includes(USER_DELEGATE)
        ? (request.delegateTo ?? actor.id ?? null)
        : null
      if (asks.includes(USER_DELEGATE) && !delegateKey)
        return { status: 409, ok: false, message: `${pkg.name}: ${DELEGATE_NEEDS_PERSON}.` }
      await bundleGrants.grant(pkg, actor.email ?? actor.name, { delegateKey })
      await audit(
        actor,
        'Grant',
        `${pkg.packageName}@${pkg.version}`,
        `granted ${LEVEL_WORDS[level].label}: ${asks.join(', ') || 'nothing'}${delegateKey ? `, acting for ${delegateKey} when nobody is using it` : ''}`,
      )
      if (options.host) {
        await new ExtensionJobRepository(db).forgetEnded(pkg.id)
        host?.jobs.wake()
      }
      const state = bundleGrants.state(pkg)
      return afterSwitch(pkg, {
        status: 200,
        ok: true,
        on: state.on,
        message: `${pkg.name} is granted what it asks for.`,
      })
    },

    async placeRoot(actor, id, request = {}) {
      const pkg = find(id)
      if (!pkg)
        return { status: 404, ok: false, message: `No installed extension is called "${id}".` }
      const root = pkg.field.root
      if (pkg.bundleType !== 'extension' || !root)
        return { status: 200, ok: true, message: `${pkg.name} owns no part of the site.` }
      const problem = await extensionInstallProblem(db, config, pkg, shippedPagesIn(pkg.contentDir))
      if (problem) return { status: 409, ok: false, message: problem }
      if (pkg.carries.content)
        return {
          status: 200,
          ok: true,
          message: `${pkg.name} can have ${root.path}: its root page comes with its content.`,
        }
      if (!(await new ContentTypeRepository(db).byAlias(root.type)))
        return {
          status: 409,
          ok: false,
          message: `${pkg.name}'s root page is of the type "${root.type}", which neither the site nor the extension has.`,
        }
      if (request.check)
        return { status: 200, ok: true, message: `${pkg.name} can have ${root.path}.` }
      const unplaced = await placeRootAlone(db, config, pkg)
      if (unplaced) return { status: 409, ok: false, message: unplaced }
      await audit(actor, 'Place root', `${pkg.packageName}@${pkg.version}`, root.path)
      return {
        status: 200,
        ok: true,
        placed: true,
        message: `${pkg.name}'s root page is at ${root.path}.`,
      }
    },

    async removeRoot(actor, id) {
      const pkg = find(id)
      if (pkg)
        return {
          status: 409,
          ok: false,
          message: `${pkg.name} is still installed: its root goes when it is removed.`,
        }
      const used = await rootInUse(db, id, openableBy(actor))
      if (used) return { status: 409, ok: false, message: used }
      const binned = await removeExtensionItems(db, config, id)
      if (!binned) return { status: 200, ok: true, message: `"${id}" owns no root here.` }
      await audit(actor, 'Remove root', id, binned.path)
      return { status: 200, ok: true, removed: true, message: binnedLine(binned) }
    },

    async setEnabled(actor, id, enabled) {
      const pkg = find(id)
      // One turned off for a removal that failed goes on again, with a server half or without.
      const turnedOff = enabled && pkg && bundleGrants.state(pkg).status === 'off'
      if (!pkg || !(pkg.carries.server || turnedOff))
        return {
          status: 404,
          ok: false,
          message: `No installed extension with a server half is called "${id}".`,
        }
      const crossing = enabled ? await busy(pkg.id) : undefined
      if (crossing) return crossing
      // Story 335: turning on an upper level is granting it again, held to the same rule.
      if (enabled) {
        const level = levelOf(bundleGrants.granted?.(pkg.id) ?? [])
        if (isUpperLevel(level)) {
          const provenance = (await marketplace.installed()).find(
            (item) => item.id === pkg.id,
          )?.provenance
          const refused = grantRefusal({
            level,
            grants: true,
            isAdmin: actor.isAdmin,
            provenance,
          })
          if (refused) return { status: 403, ok: false, message: `${pkg.name}: ${refused}` }
        }
      }
      const state = enabled
        ? await bundleGrants.enable(pkg)
        : await bundleGrants.disable(pkg, actor.email ?? actor.name)
      await audit(
        actor,
        enabled ? 'Enable' : 'Disable',
        `${pkg.packageName}@${pkg.version}`,
        enabled ? 'enabled; it runs again' : 'disabled; it is off',
      )
      if (enabled && options.host) {
        await new ExtensionJobRepository(db).forgetEnded(pkg.id)
        host?.jobs.wake()
      }
      const outcome = {
        status: 200,
        ok: true,
        on: state.on,
        message: enabled ? `${pkg.name} is turned on.` : staysOff(pkg.name),
      }
      return afterSwitch(pkg, outcome)
    },
  }
}

/**
 * The same, for the CLI on the site's own machine, with no server running: the
 * site directory's dependencies, its database's grants, and `bun add` here.
 * Installing is always allowed, whatever the site says about installs while it
 * runs: on its own machine the site is a working copy to commit from.
 */
export async function localBundleAdmin(
  db: Db,
  config: CromboloConfig,
  options: {
    install?: PackageInstaller
    fetch?: typeof fetch
    extensionLock?: ExtensionLock | null
  } = {},
): Promise<BundleAdmin> {
  const extensions = createExtensionRegistry(config.siteDir, { cache: false })
  const bundleGrants = createBundleGrants({
    db,
    packages: () => new Map(extensions.bundles().bundles.map((pkg) => [pkg.id, pkg])),
  })
  await bundleGrants.refresh()
  const marketplace = createMarketplace({
    registry: config.npmRegistry,
    keyword: config.packageKeyword,
    marketplaceUrl: config.marketplaceUrl,
    componentsDir: config.componentsDir,
    trustSigner: (provenance) => signerTrusted(db, config, provenance),
    extensions,
    siteDir: config.siteDir,
    grants: bundleGrants,
    installs: true,
    policy: config.bundlePolicy,
    applyContentOnInstall: true,
    installProblem: (pkg) =>
      extensionInstallProblem(db, config, pkg, shippedPagesIn(pkg.contentDir)),
    placeRoot: (pkg) => placeRootAlone(db, config, pkg),
    contentApplied: async (packageName) =>
      (await new TransferRunRepository(db).appliedForPackage(packageName))?.packageVersion ?? null,
    applyContent: async (packageName) => {
      const result = await installBundleContent(db, config, {
        bundle: packageName,
        expects: 'extension',
        // Its page types under components/ (story 509): installing an extension is installing code.
        installTemplates: true,
      }).catch((error: unknown) => {
        if (error instanceof CommandError) return error
        throw error
      })
      if (result instanceof CommandError)
        return { applied: false, message: `Its content was not applied: ${result.message}` }
      if (!result.runId)
        return {
          applied: false,
          message: `Its content was not applied: ${[...result.problems, ...result.check.outstanding.map((f) => f.message)].join('; ') || 'the check refused it'}.`,
        }
      return { applied: true, runId: result.runId, message: 'Its content was applied.' }
    },
    ...(options.install ? { install: options.install } : {}),
    ...(options.fetch ? { fetch: options.fetch } : {}),
  })
  return createBundleAdmin({
    db,
    config: { ...config, runtimeInstalls: true },
    ...(options.extensionLock === undefined ? {} : { extensionLock: options.extensionLock }),
    marketplace,
    extensions,
    bundleGrants,
    // A site running on this database starts or stops it when it hears (story 346).
    changed: async (id) => {
      await appendCacheInstruction(db, { kind: 'extensions', payload: { id } }).catch(() => null)
      return undefined
    },
  })
}
