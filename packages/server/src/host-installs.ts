/**
 * Installing, upgrading and removing through the site's host (story 824): the checks before the
 * host is asked, and what Crombolo does once it is done, which is check what arrived, grant what
 * was agreed and start it, or take the rest of an extension out. The host moves the files, and
 * nothing here writes to the site's folder. docs/bundles.md, "The Marketplace through the host".
 */
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  type BundlePackage,
  type ExtensionRegistry,
  extensionDialogProblems,
  readRecord,
  rootOf,
} from '@crombolo/backoffice-host'
import { LEVEL_WORDS, levelOf, USER_DELEGATE } from '@crombolo/backoffice-host/registry'
import {
  AccessPageError,
  classifyContention,
  type Db,
  ExtensionJobRepository,
  type ExtensionJobRow,
  ExtensionSettingRepository,
  TransferRunRepository,
} from '@crombolo/data'
import { checkRevert } from '@crombolo/transfer'
import type { BundleActor, InstallRequest, SwitchOutcome } from './bundle-admin.ts'
import {
  type BundleGrants,
  DELEGATE_NEEDS_PERSON,
  declaredOrigins,
  declaredPermissions,
} from './bundle-grants.ts'
import { askOfRevert, KEEPING_WORDS } from './bundle-install.ts'
import type { CromboloConfig } from './config.ts'
import { extensionEventNameProblems } from './extension-event-names.ts'
import type { ExtensionHost } from './extension-handler.ts'
import { isValidPackageName, lockedIntegrity } from './extension-install.ts'
import {
  type AfterHost,
  type Carried,
  carriedOf,
  createExtensionJobs,
  type ExtensionJobs,
  type ExtensionJobsOptions,
  type JobHold,
  jobView,
  underWayMessage,
} from './extension-jobs.ts'
import type { ExtensionLock } from './extension-lock.ts'
import {
  extensionInstallProblem,
  openableBy,
  placeRootAlone,
  removeExtensionItems,
  rootInUse,
  rootSummary,
  shippedPagesIn,
} from './extension-root.ts'
import { extensionPackageProblems } from './extension-shape.ts'
import type {
  ApplyExtensionContent,
  ContentOutcome,
  InstallOutcome,
  Marketplace,
} from './marketplace.ts'
import { describeProvenance, provenanceProblem, verifyProvenance } from './provenance.ts'
import { keptLine, revertImport } from './revert-import.ts'
import { openSecret, sealSecret, usableSecretKey } from './secrets.ts'

/** What the server gives for installing through its host. */
export interface HostOptions {
  handler: ExtensionHost
  /** Reads what is installed again, as another program changed it. */
  reload: () => void
  /** Brings this server alone up to date with an extension's grant and files. */
  settle: (id: string) => Promise<unknown>
  /** Applies the content an extension that arrived carries. */
  applyContent: ApplyExtensionContent
  tell: ExtensionJobsOptions['tell']
  changed: ExtensionJobsOptions['changed']
  asks?: ExtensionJobsOptions['asks']
  paused?: ExtensionJobsOptions['paused']
  /** Shorter waits, for a test. */
  times?: Pick<ExtensionJobsOptions, 'callMs' | 'pollMs' | 'idleMs' | 'leaseMs' | 'silentMs'>
}

/** What `createBundleAdmin` does for a site that installs by itself, shared with this. */
interface Shared {
  db: Db
  config: CromboloConfig
  marketplace: Pick<Marketplace, 'check'>
  extensions: Pick<ExtensionRegistry, 'bundles'>
  bundleGrants: Pick<BundleGrants, 'disable' | 'grant' | 'state' | 'forget'> &
    Partial<Pick<BundleGrants, 'refresh'>>
  lock: ExtensionLock | undefined
  audit(actor: BundleActor, action: string, entity: string, detail: string | null): Promise<unknown>
  keepSettings(
    actor: BundleActor,
    id: string,
    values: Readonly<Record<string, unknown>>,
  ): Promise<{ outcome: SwitchOutcome }>
  /** Every server brings it up to date; why it could not start on this one. */
  startedNow(id: string): Promise<{ running: boolean; reason?: string } | undefined>
  dropData(id: string): Promise<{ tables: string[]; roleLeft?: string }>
}

interface AgreedInstall {
  permissions: string[]
  origins: string[]
  integrity: string
  delegateTo: string | null
  applyContent: boolean
  provenance: string
  by: AgreedActor
  /** As they were given, or sealed where the site has a key. */
  settings?: Record<string, unknown> | { sealed: string }
}
interface AgreedRemoval {
  dropData: boolean
  dropContent: boolean
  by: AgreedActor
}
type AgreedActor = Pick<
  BundleActor,
  'isAdmin' | 'mayChangeGroups' | 'source' | 'ipAddress' | 'forwardedFor'
>

const BY_THE_HOST = 'carried out by the host'

export interface HostInstalls {
  install(actor: BundleActor, request: InstallRequest): Promise<InstallOutcome>
  uninstall(
    actor: BundleActor,
    name: string,
    options: { dropData: boolean; dropContent: boolean },
  ): Promise<InstallOutcome>
  jobs: ExtensionJobs
}

export function createHostInstalls(shared: Shared, options: HostOptions): HostInstalls {
  const { db, config, extensions, bundleGrants, audit } = shared
  const repository = new ExtensionJobRepository(db)
  const find = (id: string) => extensions.bundles().bundles.find((pkg) => pkg.id === id)
  const actorOf = (job: ExtensionJobRow): BundleActor => ({
    id: job.askedByKey,
    name: job.askedByName,
    email: job.askedByEmail,
    ...(job.agreed as { by: AgreedActor }).by,
  })
  const agreedActor = (actor: BundleActor): AgreedActor => ({
    isAdmin: actor.isAdmin,
    mayChangeGroups: actor.mayChangeGroups === true,
    source: actor.source,
    ipAddress: actor.ipAddress ?? null,
    forwardedFor: actor.forwardedFor ?? null,
  })

  /** What arrived, where it is what was agreed to. */
  const arrival = async (
    job: ExtensionJobRow,
  ): Promise<{ pkg: BundlePackage } | { waiting: string } | { reasons: string[] }> => {
    options.reload()
    const agreed = job.agreed as AgreedInstall
    const found = extensions.bundles()
    const pkg = found.bundles.find((one) => one.id === job.extensionId)
    const notHere = { waiting: `${job.version} did not arrive.` }
    if (!pkg) {
      const problems = found.problems
        .filter((problem) => problem.packageName === job.packageName)
        .flatMap((problem) => problem.problems)
      return problems.length > 0 ? { reasons: problems } : notHere
    }
    if (pkg.packageName !== job.packageName)
      return { reasons: [`${pkg.packageName} arrived in place of ${job.packageName}.`] }
    if (pkg.version !== job.version)
      return pkg.version === job.fromVersion
        ? notHere
        : { reasons: [`${pkg.version} arrived in place of ${job.version}.`] }
    const integrities = [
      readRecord(config.siteDir)[pkg.id]?.integrity,
      lockedIntegrity(rootOf(config.siteDir, pkg.id), pkg.packageName),
    ].filter((integrity) => integrity !== undefined)
    if (integrities.length === 0)
      return { reasons: [`It can't be checked that what arrived is the ${job.version} agreed to.`] }
    if (integrities.some((integrity) => integrity !== agreed.integrity))
      return { reasons: [`What arrived is not the ${job.version} agreed to.`] }
    const more = [
      ...declaredPermissions(pkg).filter((asked) => !agreed.permissions.includes(asked)),
      ...declaredOrigins(pkg).filter((origin) => !agreed.origins.includes(origin)),
    ]
    if (more.length > 0)
      return { reasons: [`What arrived asks for more than was agreed to: ${more.join(', ')}.`] }
    const wrong = [
      ...extensionDialogProblems(pkg.directory),
      ...extensionEventNameProblems(pkg.directory),
      ...extensionPackageProblems(pkg.directory, pkg.field),
    ]
    if (wrong.length > 0) return { reasons: wrong }
    const provenance = await verifyProvenance(pkg.directory).catch(() => undefined)
    // One that cannot be checked now was checked before the host was asked, by the same integrity.
    const unsigned =
      provenance && provenance.state !== 'unchecked'
        ? provenanceProblem(provenance, config.bundlePolicy)
        : undefined
    if (unsigned) return { reasons: [`${unsigned}.`] }
    const problem = await extensionInstallProblem(db, config, pkg, shippedPagesIn(pkg.contentDir))
    return problem ? { reasons: [problem] } : { pkg }
  }

  const settingsAgreed = (agreed: AgreedInstall): Record<string, unknown> | undefined => {
    const { settings } = agreed
    if (!settings || typeof settings.sealed !== 'string') return settings
    return JSON.parse(openSecret(settings.sealed, config.secretKey as string)) as Record<
      string,
      unknown
    >
  }

  /** The grant, with the settings before it and the audit beside it, once: held to the job. */
  const granted = async (
    job: ExtensionJobRow,
    pkg: BundlePackage,
    hold: JobHold,
  ): Promise<string[] | undefined> => {
    const agreed = job.agreed as AgreedInstall
    const actor = actorOf(job)
    await bundleGrants.refresh?.()
    const notes = await db.transaction(async () => {
      if (!(await hold.change({ state: 'finishing' }))) return undefined
      const notes: string[] = []
      const settings = settingsAgreed(agreed)
      if (settings && Object.keys(settings).length > 0) {
        const { outcome } = await shared
          .keepSettings(actor, pkg.id, settings)
          .catch((error: unknown) => ({
            outcome: { ok: false, message: error instanceof Error ? error.message : String(error) },
          }))
        if (!outcome.ok) notes.push(outcome.message)
      }
      const asks = declaredPermissions(pkg)
      await bundleGrants.grant(pkg, actor.email ?? actor.name, {
        delegateKey: asks.includes(USER_DELEGATE) ? agreed.delegateTo : null,
      })
      await audit(
        actor,
        'Install',
        `${pkg.packageName}@${pkg.version}`,
        [
          `granted ${LEVEL_WORDS[levelOf(asks)].label}: ${asks.join(', ') || 'nothing'}${asks.includes(USER_DELEGATE) ? `, acting for ${agreed.delegateTo} when nobody is using it` : ''}`,
          agreed.provenance,
          BY_THE_HOST,
        ].join('; '),
      )
      await hold.change({ carried: { ...carriedOf(job), granted: true, notes } })
      return notes
    })
    // What this server holds in memory is what was committed, whichever way that went.
    await bundleGrants.refresh?.()
    return notes
  }

  const installed = async (job: ExtensionJobRow, hold: JobHold): Promise<AfterHost> => {
    const agreed = job.agreed as AgreedInstall
    let carried: Carried = carriedOf(job)
    let pkg: BundlePackage | undefined
    if (carried.granted) {
      pkg = find(job.extensionId)
      if (pkg?.version !== job.version) {
        options.reload()
        pkg = find(job.extensionId)
      }
      if (pkg?.version !== job.version) return { waiting: `${job.version} did not arrive.` }
    } else {
      const arrived = await arrival(job)
      if ('waiting' in arrived) return arrived
      if ('reasons' in arrived) return { end: 'not-started', reasons: arrived.reasons }
      pkg = arrived.pkg
      if (pkg.field.root && !pkg.carries.content) {
        if (!(await hold.change({}))) return { lost: true }
        const unplaced = await placeRootAlone(db, config, pkg)
        if (unplaced) return { end: 'not-started', reasons: [unplaced] }
      }
      const notes = await granted(job, pkg, hold)
      if (!notes) return { lost: true }
      carried = { ...carried, granted: true, notes }
    }
    const notes = [...(carried.notes ?? [])]
    if (pkg.carries.content && agreed.applyContent && !carried.content) {
      const run = await new TransferRunRepository(db).appliedForPackage(pkg.packageName)
      // Applied by a server that died before it could say so.
      const already =
        run?.packageVersion === pkg.version && run.startedAt.getTime() >= job.askedAt.getTime()
      if (!already) {
        const by = { mayChangeGroups: agreed.by.mayChangeGroups === true }
        const content: ContentOutcome = config.applyBundleContentOnInstall
          ? await options.applyContent(pkg.packageName, by).catch((error: unknown) => ({
              applied: false,
              message: `Its content could not be applied: ${error instanceof Error ? error.message : String(error)}`,
            }))
          : { applied: false, message: 'Its content was not applied.' }
        if (!content.applied) notes.push(content.message)
        else if (content.leftOut) notes.push(content.leftOut)
      }
      carried = { ...carried, content: true, notes }
      if (!(await hold.change({ carried }))) return { lost: true }
    }
    const now = pkg.carries.server ? await shared.startedNow(pkg.id) : undefined
    if (now?.reason) notes.push(`It could not start: ${now.reason}`)
    // An older version still runs until the restart, on every server that ran it.
    if (job.kind === 'upgrade' && pkg.carries.server && bundleGrants.state(pkg).on) {
      if (!(await hold.change({ carried: { ...carried, notes } }))) return { lost: true }
      return { restart: true }
    }
    return { end: 'done', message: notes.join(' ') || null }
  }

  /** The content its install added, put back; what to say where it could not be, or left something. */
  const contentPutBack = async (
    packageName: string,
    alongside: readonly string[],
  ): Promise<string | undefined> => {
    try {
      const run = await new TransferRunRepository(db).appliedForPackage(packageName)
      if (!run) return undefined
      const reverted = await revertImport(
        db,
        config,
        run.id,
        { nodeId: config.nodeId, backOfficePath: config.backOfficePath, alongside },
        KEEPING_WORDS,
      )
      if (!reverted.runId)
        return `Its content could not be put back: ${reverted.check.findings.map((finding) => finding.message).join('; ')}.`
      return keptLine(reverted.files) || undefined
    } catch (error) {
      if (classifyContention(error) === 'heldTooLong') return (error as Error).message
      return `Its content could not be put back: ${error instanceof Error ? error.message : String(error)}`
    }
  }
  const homeOf = (id: string) => join(config.siteDir, '.crombolo', 'extensions', id)

  const removed = async (job: ExtensionJobRow, hold: JobHold): Promise<AfterHost> => {
    const agreed = job.agreed as AgreedRemoval
    const id = job.extensionId
    options.reload()
    if (find(id)) return { waiting: 'Its files are still here.' }
    if (!(await hold.change({ state: 'finishing' }))) return { lost: true }
    let carried = carriedOf(job)
    const keep = async (more: Carried): Promise<boolean> => {
      carried = { ...carried, ...more }
      return hold.change({ carried })
    }
    if (agreed.dropContent && !carried.content) {
      const root = await rootSummary(db, id)
      const problem = await contentPutBack(job.packageName, root ? [root.key] : [])
      if (!(await keep({ content: true, notes: problem ? [problem] : [] }))) return { lost: true }
    }
    if (carried.root === undefined) {
      const root = await rootSummary(db, id).catch(() => undefined)
      const where = root
        ? `Its root, ${root.name} (${root.path}), ${root.pages === 0 ? 'is' : `and the ${root.pages === 1 ? 'page' : `${root.pages} pages`} under it are`} in the recycle bin.`
        : ''
      if (!(await keep({ root: where }))) return { lost: true }
    }
    await bundleGrants.forget(id)
    await new ExtensionSettingRepository(db).forget(id)
    // Story 816: a page came to use one of its pages since it was asked for.
    await removeExtensionItems(db, config, id).catch((error: unknown) => {
      if (!(error instanceof AccessPageError)) throw error
      carried = { ...carried, root: `Its pages are still here. ${error.message}` }
    })
    const purged = agreed.dropData ? await shared.dropData(id) : undefined
    if (agreed.dropData) rmSync(homeOf(id), { recursive: true, force: true })
    await shared.startedNow(id)
    const notes = [
      `${job.title} was removed.`,
      agreed.dropData ? 'Its data was deleted.' : 'Its data was kept.',
      ...(carried.notes ?? []),
      carried.root ?? '',
      purged?.roleLeft
        ? `The role ${purged.roleLeft} could not be dropped from here: your host made it, so ask them to.`
        : '',
    ].filter(Boolean)
    if (!carried.audited) {
      const told = await db.transaction(async () => {
        if (!(await keep({ audited: true }))) return false
        await audit(
          actorOf(job),
          'Uninstall',
          job.packageName,
          [
            agreed.dropData ? 'removed with its data' : 'removed; its data kept',
            agreed.dropContent && !carried.notes?.length ? 'and the content it added' : '',
            BY_THE_HOST,
          ]
            .filter(Boolean)
            .join(', '),
        )
        return true
      })
      if (!told) return { lost: true }
    }
    return { end: 'done', message: notes.join(' ') }
  }

  const jobs = createExtensionJobs({
    db,
    host: options.handler,
    tell: options.tell,
    changed: options.changed,
    ...(options.asks === undefined ? {} : { asks: options.asks }),
    ...(options.paused ? { paused: options.paused } : {}),
    ...options.times,
    parts: {
      async before(job, hold) {
        const carried = carriedOf(job)
        const pkg = job.kind === 'remove' && !carried.off ? find(job.extensionId) : undefined
        if (!pkg) return
        const state = bundleGrants.state(pkg)
        const turning: Carried = { ...carried, wasOn: carried.wasOn ?? state.on }
        if (!(await hold.change({ carried: turning }))) return
        const actor = actorOf(job)
        const alreadyOff = state.grant?.disabledAt && !turning.wasOn
        if (!alreadyOff) await bundleGrants.disable(pkg, actor.email ?? actor.name)
        await shared.startedNow(pkg.id)
        await db.transaction(async () => {
          if (!(await hold.change({ carried: { ...turning, off: true } })) || alreadyOff) return
          await audit(actor, 'Disable', `${pkg.packageName}@${pkg.version}`, 'disabled; it is off')
        })
      },
      after: (job, hold) => (job.kind === 'remove' ? removed(job, hold) : installed(job, hold)),
      async here(job) {
        options.reload()
        const pkg = find(job.extensionId)
        if (job.kind === 'remove' ? pkg : pkg?.version !== job.version) return false
        if (job.kind === 'remove' && (job.agreed as AgreedRemoval).dropData)
          rmSync(homeOf(job.extensionId), { recursive: true, force: true })
        await options.settle(job.extensionId)
        return true
      },
    },
  })

  /** Starts the job and answers with how the host took it. */
  const begun = async (
    actor: BundleActor,
    job: Pick<
      ExtensionJobRow,
      'kind' | 'extensionId' | 'packageName' | 'title' | 'version' | 'fromVersion'
    > & { agreed: AgreedInstall | AgreedRemoval },
  ): Promise<InstallOutcome> => {
    const row = await jobs.start({
      ...job,
      key: crypto.randomUUID(),
      askedByKey: actor.id,
      askedByName: actor.name,
      askedByEmail: actor.email,
      askedAt: new Date(),
    })
    if (!row) {
      const other =
        (await repository.underWay(job.extensionId)) ?? (await repository.underWay(job.packageName))
      return { ok: false, message: underWayMessage(other ?? job) }
    }
    const view = jobView(row, Date.now(), options.times?.silentMs)
    if (view.state === 'refused') return { ok: false, job: view, message: view.reasons.join(' ') }
    const doing = { install: 'installing', upgrade: 'upgrading', remove: 'removing' }[row.kind]
    return {
      ok: true,
      job: view,
      message: `The host is ${doing} ${row.title}${row.kind === 'remove' ? '' : ` ${row.version}`}.`,
    }
  }
  const busy = async (name: string): Promise<InstallOutcome | undefined> => {
    const other = await repository.underWay(name)
    return other ? { ok: false, message: underWayMessage(other) } : undefined
  }

  return {
    jobs,

    async install(actor, request) {
      const locked = await shared.lock?.install(request)
      if (locked && !locked.ok) return { ok: false, message: locked.message }
      const delegateTo = request.delegateTo ?? actor.id ?? null
      const checked = await shared.marketplace.check(
        request.name,
        locked?.version ?? request.version,
        { grant: request.grant ?? [], isAdmin: actor.isAdmin },
      )
      if (!checked.ok) return checked
      const { declared, provenance } = checked
      const { version, dist, id, title } = declared
      const not = (why: string): InstallOutcome => ({
        ok: false,
        message: `${request.name} was not installed: ${why}.`,
      })
      if (!id) return not('it is not an extension for this site')
      if (!dist?.integrity) return not('the package registry gives no integrity for it')
      const permissions = declared.permissions.map((entry) => entry.permission)
      if (permissions.includes(USER_DELEGATE) && !delegateTo) return not(DELEGATE_NEEDS_PERSON)
      const settings = request.settings ?? {}
      const key = usableSecretKey(config.secretKey)
      if (!key && Object.keys(settings).some((name) => declared.secrets?.includes(name)))
        return {
          ok: false,
          message: 'Keeping a secret setting needs CROMBOLO_SECRET_KEY set on the server.',
        }
      options.reload()
      const here = find(id)
      const from =
        here?.packageName === request.name && bundleGrants.state(here).grant?.recorded
          ? here.version
          : undefined
      return begun(actor, {
        kind: from !== undefined && from !== version ? 'upgrade' : 'install',
        extensionId: id,
        packageName: request.name,
        title: title ?? request.name,
        version,
        fromVersion: from !== undefined && from !== version ? from : null,
        agreed: {
          permissions,
          origins: declared.permissions.flatMap((entry) => entry.origins ?? []),
          integrity: dist.integrity,
          delegateTo,
          applyContent: request.applyContent !== false,
          provenance: describeProvenance(provenance),
          by: agreedActor(actor),
          ...(Object.keys(settings).length > 0
            ? {
                settings: key ? { sealed: sealSecret(JSON.stringify(settings), key) } : settings,
              }
            : {}),
        },
      })
    },

    async uninstall(actor, name, { dropData, dropContent }) {
      const locked = await shared.lock?.uninstall(name)
      if (locked && !locked.ok) return { ok: false, message: locked.message }
      if (!isValidPackageName(name))
        return { ok: false, message: `'${name}' is not a package name npm would accept.` }
      const pkg = extensions.bundles().bundles.find((one) => one.packageName === name)
      const other = await busy(name)
      if (other) return other
      // Its files may have gone in a removal that then failed: the rest of it can still go.
      const before = pkg
        ? undefined
        : (await repository.all()).find((job) => job.packageName === name)
      const left = before?.kind === 'remove' && before.state !== 'done' ? before : undefined
      if (!pkg && !left)
        return { ok: false, message: `No installed extension is called "${name}".` }
      if (pkg && !pkg.root && config.bundles.some((bundle) => bundle.id === pkg.id))
        return {
          ok: false,
          message: `${name} is wired in the site's crombolo.config.ts, as the site's own code: take it out of \`bundles\` and deploy that first.`,
        }
      const run = dropContent
        ? await new TransferRunRepository(db).appliedForPackage(name)
        : undefined
      const mayOpen = openableBy(actor)
      if (run) {
        const root = pkg ? await rootSummary(db, pkg.id) : undefined
        const alongside = root ? [root.key] : []
        const asked = await askOfRevert(db, config, run.id, KEEPING_WORDS, alongside)
        const { outstanding } = await checkRevert(db, run.id, {
          ...asked,
          mayOpen,
          ...(root ? { alongside } : {}),
        })
        if (outstanding.length > 0)
          return {
            ok: false,
            message: `${name}'s content could not be put back, so it was not removed: ${outstanding.map((finding) => finding.message).join('; ')}`,
          }
      }
      const used = pkg && !run ? await rootInUse(db, pkg.id, mayOpen) : undefined
      if (used) return { ok: false, message: `${name} was not removed. ${used}` }
      return begun(actor, {
        kind: 'remove',
        extensionId: (pkg?.id ?? left?.extensionId) as string,
        packageName: name,
        title: (pkg?.name ?? left?.title) as string,
        version: (pkg?.version ?? left?.version) as string,
        fromVersion: null,
        agreed: { dropData, dropContent, by: agreedActor(actor) },
      })
    },
  }
}
