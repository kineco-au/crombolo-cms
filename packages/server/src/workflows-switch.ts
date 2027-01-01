/**
 * Turning workflows off, for the whole site or one at a time, and on again (story 687).
 * Every workspace waiting or sent back on what is turned off is decided first, accepted or
 * rejected; then the switch turns, or the workflow's file says `enabled: false`. Off, the
 * workflows read by everything that covers, refuses or asks are none. docs/workflows.md,
 * "Turning workflows off".
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { Principal } from '@crombolo/api-management/domain'
import { reached } from '@crombolo/core'
import {
  ApprovalRepository,
  type Db,
  holdWorkflows,
  readAllWorkflows,
  readWorkflowsSwitch,
  setWorkflowsToggle,
  type WorkflowSyncReport,
  type WorkflowsSwitch,
  WorkspaceRepository,
  WorkspaceRequestRepository,
} from '@crombolo/data'
import { loadSchemaDirectory, setupPlacesOf, setupText } from '@crombolo/schema'
import { recordAudit } from './adapters/audit.ts'
import { ApprovalRefused } from './approvals.ts'
import type { DefinitionDirs } from './synced-save.ts'
import { RequestRefused, type SwitchWaiting, type WorkspaceRequests } from './workspace-requests.ts'

export interface WorkflowsSwitchOptions {
  db: Db
  /** Why a workflow's file cannot be written here, in words, or undefined. */
  readOnly?: () => string | undefined
  /** Workspaces sent for approval, where workspaces are on. */
  requests?: () => WorkspaceRequests | undefined
  /** Changes the workflows' files, level with Settings, with the workflows synced from them. */
  change: ChangeWorkflows
}

/** `kept` runs in the transaction the workflows are synced in. */
export type ChangeWorkflows = (
  edit: (copy: DefinitionDirs) => void | Promise<void>,
  kept?: (tx: Db) => Promise<unknown>,
) => Promise<WorkflowSyncReport>

/** What a workspace waiting on what is turned off becomes. */
export type SwitchDecision = 'accept' | 'reject'

export interface TurnOff {
  /** By the workspace's name or key. */
  accept: readonly string[]
  reject: readonly string[]
  /** All of them: whether their files stay, to be used again when turned on, or go. */
  configuration?: 'keep' | 'remove'
}

export interface TurnedOff {
  published: string[]
  sentBack: string[]
  carriedOn: string[]
}

export const SWITCH_WORDS = {
  admin: 'Only an administrator turns workflows off or on.',
  change:
    "Changing a workflow needs the Code section as well as Settings, which your groups don't give you.",
  fixed: "Workflows are turned on or off by the site's configuration, so it can't be changed here.",
  configuration: 'Choose whether to keep the workflow configuration or remove it.',
  allOff: 'Workflows are off.',
  undecided: (names: readonly string[]) =>
    `Accept or reject each workspace waiting for approval first: ${names.map((n) => `"${n}"`).join(', ')}.`,
  unknown: (name: string) => `No workspace called "${name}" waits on what is turned off.`,
  blocked: (name: string) => `"${name}" cannot be published as it is, so nothing was turned off.`,
  reasonAll: 'Workflows were turned off.',
  reasonOne: (name: string) => `The workflow "${name}" was turned off.`,
} as const

const match = (row: SwitchWaiting, ref: string) =>
  row.key.toLowerCase() === ref.trim().toLowerCase() ||
  row.name.toLowerCase() === ref.trim().toLowerCase()

export function createWorkflowsSwitch(options: WorkflowsSwitchOptions) {
  const { db } = options
  const audit = (principal: Principal, action: string, detail: string) =>
    recordAudit(db, {
      category: 'settings',
      action,
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: 'Workflow',
      entityKey: null,
      entityName: null,
      detail,
    })

  /** The workflow an alias, name or key names, from every one kept, on or off. */
  async function workflowNamed(ref: string) {
    const wanted = ref.trim().toLowerCase()
    const found = (await readAllWorkflows(db)).find(
      ({ workflow }) =>
        workflow.alias.toLowerCase() === wanted ||
        workflow.name.toLowerCase() === wanted ||
        workflow.key?.toLowerCase() === wanted,
    )?.workflow
    if (!found) throw new ApprovalRefused(`There is no workflow called "${ref}".`, 404)
    return found
  }

  /** Who may turn one workflow off or on: what changing a workflow needs (story 674). */
  function mayChangeOne(principal: Principal, mayChange: boolean) {
    if (!mayChange) throw new ApprovalRefused(SWITCH_WORDS.change, 403)
    const readOnly = options.readOnly?.()
    if (readOnly) throw new ApprovalRefused(readOnly, 409)
    return principal
  }

  /**
   * Story 1306: refuses turning off while something waits on it that was sent since each was
   * decided. A send waits for this transaction, and then finds the workflows off.
   */
  async function refuseSentSince(tx: Db, alias?: string): Promise<void> {
    await holdWorkflows(tx, 'update')
    const [parts, workspaces] = [new ApprovalRepository(tx), new WorkspaceRepository(tx)]
    const names: string[] = []
    for (const request of await new WorkspaceRequestRepository(tx).waiting()) {
      const workspace = await workspaces.byId(request.workspaceId)
      if (workspace?.state !== 'open') continue
      const waits = (await parts.ofWorkspaceRequest(request.id)).some(
        (p) => p.state === 'waiting' && (alias === undefined || p.workflow.alias === alias),
      )
      if (waits) names.push(workspace.name)
    }
    if (names.length > 0) throw new ApprovalRefused(SWITCH_WORDS.undecided(names), 409)
  }

  /** A workflow's file written again with `enabled` as asked. */
  const writeEnabled = (alias: string, enabled: boolean, kept?: (tx: Db) => Promise<unknown>) =>
    options.change((copy) => {
      const set = loadSchemaDirectory(copy.schemaDir, { componentsDir: copy.componentsDir })
      const workflow = (set.set.workflows ?? []).find((w) => w.alias === alias)
      const file = set.files.get(`workflow:${alias}`)
      if (!workflow || !file || !existsSync(file))
        throw new ApprovalRefused(`There is no workflow called "${alias}".`, 404)
      const next = { ...workflow }
      if (enabled) delete next.enabled
      else next.enabled = false
      const text = setupText(
        file,
        readFileSync(file, 'utf8'),
        { kind: 'workflow', workflow: next },
        setupPlacesOf(set),
      )
      writeFileSync(file, text, 'utf8')
    }, kept)

  /** Workflows turned off with every workflow's file removed, and the store synced to none. */
  const removeAll = () =>
    options.change(
      (copy) => {
        const set = loadSchemaDirectory(copy.schemaDir, { componentsDir: copy.componentsDir })
        for (const workflow of set.set.workflows ?? []) {
          const file = set.files.get(`workflow:${workflow.alias}`)
          if (file) rmSync(file, { force: true })
        }
      },
      (tx) => setWorkflowsToggle(tx, false),
    )

  /**
   * Each waiting workspace decided: refused, and nothing changed, while one is not named or
   * any accepted one cannot be merged; then each is decided in turn.
   */
  async function decideEach(
    principal: Principal,
    waiting: readonly SwitchWaiting[],
    asked: TurnOff,
    aliases: readonly string[] | undefined,
    reason: string,
  ): Promise<TurnedOff> {
    const requests = options.requests?.()
    for (const ref of [...asked.accept, ...asked.reject])
      if (!waiting.some((w) => match(w, ref)))
        throw new ApprovalRefused(SWITCH_WORDS.unknown(ref), 404)
    const decisions = new Map<string, SwitchDecision>()
    for (const row of waiting) {
      const accept = asked.accept.some((ref) => match(row, ref))
      const reject = asked.reject.some((ref) => match(row, ref))
      if (accept !== reject) decisions.set(row.key, accept ? 'accept' : 'reject')
    }
    const undecided = waiting.filter((w) => !decisions.has(w.key))
    if (undecided.length > 0)
      throw new ApprovalRefused(SWITCH_WORDS.undecided(undecided.map((w) => w.name)), 409)
    const done: TurnedOff = { published: [], sentBack: [], carriedOn: [] }
    if (!requests || waiting.length === 0) return done
    const workspaces = new WorkspaceRepository(db)
    const each = async (rehearse: boolean) => {
      for (const row of waiting) {
        const workspace = await workspaces.byKey(row.key)
        if (!workspace) continue
        try {
          const outcome = await requests.decideTurningOff(principal, workspace, {
            decision: decisions.get(row.key) as SwitchDecision,
            ...(aliases ? { aliases } : {}),
            reason,
            rehearse,
          })
          if (rehearse) continue
          if (outcome === 'published') done.published.push(row.name)
          else if (outcome === 'sent-back') done.sentBack.push(row.name)
          else if (outcome === 'carried-on') done.carriedOn.push(row.name)
        } catch (error) {
          if (error instanceof RequestRefused)
            throw new RequestRefused(SWITCH_WORDS.blocked(row.name), error.status, error.items)
          throw error
        }
      }
    }
    // Every merge rehearsed first, so one that cannot go ahead changes nothing.
    await each(true)
    await each(false)
    return done
  }

  /** The workspaces to decide before turning off every workflow, or `workflow` alone. */
  async function waiting(principal: Principal, workflow?: string): Promise<SwitchWaiting[]> {
    const requests = options.requests?.()
    if (!requests) return []
    if (!workflow) {
      if (!(await readWorkflowsSwitch(db)).on) return []
      return requests.waitingOn(principal)
    }
    const found = await workflowNamed(workflow)
    if (found.enabled === false || !(await readWorkflowsSwitch(db)).on) return []
    return requests.waitingOn(principal, [found.alias])
  }

  return {
    async state(): Promise<WorkflowsSwitch> {
      return readWorkflowsSwitch(db)
    },

    waiting,

    /** Every workflow turned off, by an administrator, each waiting workspace decided. */
    async allOff(principal: Principal, asked: TurnOff): Promise<TurnedOff> {
      if (!principal.isAdmin) throw new ApprovalRefused(SWITCH_WORDS.admin, 403)
      const now = await readWorkflowsSwitch(db)
      if (now.fixed !== null) throw new ApprovalRefused(SWITCH_WORDS.fixed, 409)
      if (asked.configuration !== 'keep' && asked.configuration !== 'remove')
        throw new ApprovalRefused(SWITCH_WORDS.configuration, 400)
      if (asked.configuration === 'remove') {
        const readOnly = options.readOnly?.()
        if (readOnly) throw new ApprovalRefused(readOnly, 409)
      }
      const listed = now.on ? await waiting(principal) : []
      const done = await decideEach(principal, listed, asked, undefined, SWITCH_WORDS.reasonAll)
      await reached('workflows:decided')
      if (asked.configuration === 'remove') await removeAll()
      else
        await db.transaction(async (tx) => {
          if (now.on) await refuseSentSince(tx)
          await setWorkflowsToggle(tx, false)
        })
      await audit(
        principal,
        'Workflows turned off',
        [
          `Turned workflows off; the workflow configuration was ${asked.configuration === 'remove' ? 'removed' : 'kept'}`,
          ...(done.published.length > 0 ? [`published ${done.published.join(', ')}`] : []),
          ...(done.sentBack.length > 0 ? [`sent back ${done.sentBack.join(', ')}`] : []),
        ].join('; '),
      )
      return done
    },

    /** Every kept workflow applies again, from now on; nothing waiting is revived. */
    async allOn(principal: Principal): Promise<void> {
      if (!principal.isAdmin) throw new ApprovalRefused(SWITCH_WORDS.admin, 403)
      if ((await readWorkflowsSwitch(db)).fixed !== null)
        throw new ApprovalRefused(SWITCH_WORDS.fixed, 409)
      await setWorkflowsToggle(db, true)
      await audit(principal, 'Workflows turned on', 'Turned workflows on')
    },

    /** One workflow turned off, each workspace waiting on it decided. */
    async oneOff(
      principal: Principal,
      ref: string,
      asked: TurnOff,
      mayChange: boolean,
    ): Promise<TurnedOff> {
      mayChangeOne(principal, mayChange)
      const workflow = await workflowNamed(ref)
      if (workflow.enabled === false) return { published: [], sentBack: [], carriedOn: [] }
      const listed = await waiting(principal, workflow.alias)
      const done = await decideEach(
        principal,
        listed,
        asked,
        [workflow.alias],
        SWITCH_WORDS.reasonOne(workflow.name),
      )
      await reached('workflows:decided')
      await writeEnabled(workflow.alias, false, (tx) => refuseSentSince(tx, workflow.alias))
      await audit(principal, 'Workflow turned off', `Turned off "${workflow.name}"`)
      return done
    },

    /** One workflow covering again, from now on. */
    async oneOn(principal: Principal, ref: string, mayChange: boolean): Promise<void> {
      mayChangeOne(principal, mayChange)
      const workflow = await workflowNamed(ref)
      if (workflow.enabled !== false) return
      await writeEnabled(workflow.alias, true)
      await audit(principal, 'Workflow turned on', `Turned on "${workflow.name}"`)
    },
  }
}

export type WorkflowsSwitchApi = ReturnType<typeof createWorkflowsSwitch>
