/**
 * Story 695: an import that carries what a workflow covers, or any import while Main takes
 * changes only from a workspace, is staged whole into a locked workspace and sent for approval,
 * rather than written to Main. Every path that imports comes through here. `docs/workflows.md`,
 * "Imports go through the workflows".
 */

import type { Principal } from '@crombolo/api-management/domain'
import { normaliseUuid, saidOnce } from '@crombolo/core'
import {
  ChangeSourceRepository,
  ContentAppliedRepository,
  changesOfWorkspaces,
  type Db,
  isStagedInto,
  isWorkspaceMember,
  LanguageRepository,
  NodeRepository,
  type Workspace,
  WorkspaceRepository,
} from '@crombolo/data'
import { type AnswersGiven, type NodePlan, PLACE_NOT_HERE_WORDS } from '@crombolo/transfer'
import { ApprovalRefused } from './approvals.ts'
import { codeFilesOf } from './change-code.ts'
import type { ChangeTransfer, KeptEdit, StagedContent } from './change-transfer.ts'
import { noSuchHint } from './command-place.ts'
import type { CromboloConfig } from './config.ts'
import type { FilesDeleted, FileToDelete } from './import-deletes.ts'
import { HELD_WORDS, languagesFirst, languagesLacked } from './import-held.ts'
import { letGo } from './let-go.ts'
import { IMPORT_SOURCE } from './staging-again.ts'
import { RequestRefused, type WorkspaceRequests } from './workspace-requests.ts'

export type { StagedContent }

const UUID_SHAPE = /^[0-9a-f-]{36}$/i

/** What an import is staged with: what it is, and how it is held. */
export interface ImportToStage {
  /** The bundle's payload directory, where its `bundle.json` is. */
  payloadDir: string
  /** Story 710: its content as the import opened it, a sealed one with its passphrase. */
  opened: StagedContent
  /** What the import is called: its file, or its package. */
  name: string
  /** The bundle's id, which the workspace remembers it came from. */
  bundleId: string
  /** A replace: what Main has and the import lacks is deleted. */
  replace?: boolean
  publish: boolean
  /** The page its top-level pages go under. */
  under?: string | null
  /** Story 979: what the import was answered. */
  answers?: AnswersGiven
  /** Story 980: what its check decided of each item. */
  plan?: readonly NodePlan[]
  /** Story 980: what its check says of it: `replaced`, what the workspace says too. */
  says?: ReadonlyArray<{ key: string; name: string; says: string; replaced?: true }>
  /** The workspace by name or key; a new one named after the import when absent. */
  workspace?: string
  /** Opened to work in at once, rather than locked. */
  editable?: boolean
  /** Story 1120: whether a name no open workspace has opens one; so where it isn't said. */
  opens?: boolean
  /** Published at once as its importer, unless a workflow covers it: a deploy's. */
  publishes?: boolean
  /** What keeps it from being published at once, a line each. */
  held?: readonly string[]
  /** Story 837: the files it deletes. It is then staged whether or not a workflow covers it. */
  deleteFiles?: readonly FileToDelete[]
  /**
   * Story 877: into the open workspace named, keeping what people changed there, or not at all. It
   * is then staged whether or not a workflow covers it.
   */
  keepEdits?: boolean
  /** Stories 837, 877: only what it would do, staging nothing. */
  check?: boolean
}

/** Story 877: what an import asked to keep edits did with its workspace, or would do. */
export interface KeepingEdits {
  /** Whether it is in a new workspace; false where it updated the one there, or left none. */
  opened: boolean
  /** Whether it replaced one nobody had opened. */
  replaced: boolean
  /** The pages and files edited in the workspace, which kept those edits. */
  kept: KeptEdit[]
  /** What the last import brought and this one doesn't, as Main has it again. */
  backToMain: KeptEdit[]
}

/** Nothing was left staged: what became of the files it named, or what `check` asked. */
export interface NothingStaged {
  workspace: null
  deletes?: FilesDeleted
  edits?: KeepingEdits
  /** Story 877: with `check`, the workspace it would go into. */
  into?: string | null
  /** What the import carries that no change does, by its path in the bundle. */
  notStaged?: string[]
  notes?: string[]
}

/**
 * Story 695: what a person asked of an import's workspace, and whether it is published at once
 * when nothing covers it.
 */
export interface ImportAsked {
  workspace?: string
  editable?: boolean
  opens?: boolean
  publishes?: boolean
}

/** Where an import went: its workspace, and the request it was sent as. */
export interface StagedImport {
  workspace: { key: string; name: string }
  /** Null when nothing a workflow covers is in it, under Main merge-only: left for its owner. */
  request: { key: string; workflows: string[] } | null
  /** Why it was not sent after all, when sending was refused: it waits in its workspace. */
  notSent?: { message: string; items: string[] }
  /** Story 700: merged into Main at once, as the change it made. */
  publishedToMain?: { changeId: string }
  /** What the import carries that no change does, by its path in the bundle. */
  notStaged: string[]
  /** Story 793: what arrives not live, and what is left as it is here. */
  notes?: string[]
  /** Story 1120: where it has no workspace, the change it is, by the id `changes` takes. */
  change?: { id: string; name: string }
  /** Story 1120: what it has live that is down here, and stays down. */
  staysDown?: Array<{ key: string; name: string }>
  /** Story 837: what became of the files it named to be deleted. */
  deletes?: FilesDeleted
  /** Story 877: with `keepEdits`. One updated is not sent: its people send it. */
  edits?: KeepingEdits
}

/** What staging an import came to: staged, or nothing to change. */
export type ImportStageOutcome = StagedImport | NothingStaged | undefined

/** A refusal: nothing was staged. */
export class ImportStagingRefused extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly items: string[] = [],
  ) {
    super(message)
  }
}

/** The source an import's workspace remembers, by the bundle it came from. */
export const importSource = (bundleId: string) => `${IMPORT_SOURCE}${bundleId}`

/** The day an import's workspace is named after: `20 Dec 2026`. */
const today = () =>
  new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

/** What an import's workspace is called when none is named. */
export const importWorkspaceName = (name: string) => `${name}, ${today()}`

/** A staged workspace's request note, naming the import. */
export const importNote = (name: string) => `Imported from ${name}`

export interface ImportStagingOptions {
  db: Db
  config: CromboloConfig
  transfer: () => ChangeTransfer | undefined
  requests: () => WorkspaceRequests | undefined
  /** Whether the person may stage a change that carries code. */
  mayInstallCode: (principal: Principal) => boolean
  /** What the workspace's merge would ask to be accepted, by id. */
  findings: (workspace: Workspace) => Promise<string[]>
  /** All that publishing a workspace takes away, by id: a replace has been told to. */
  losses: (workspace: Workspace) => Promise<string[]>
}

export type ImportStaging = ReturnType<typeof createImportStaging>

export function createImportStaging(options: ImportStagingOptions) {
  const workspaces = new WorkspaceRepository(options.db)

  /** A refusal to send or merge, said as why it waits in its workspace. */
  const waits = (error: unknown): Pick<StagedImport, 'request' | 'notSent'> => {
    if (!(error instanceof ApprovalRefused)) throw error
    return {
      request: null,
      notSent: {
        message: error.message,
        items: error instanceof RequestRefused ? error.items : [],
      },
    }
  }

  /**
   * Sends a staged workspace for approval, as its import's sender. One nothing covers is left
   * for its owner to publish, or with `publishes` published at once.
   * A refusal to send or merge leaves it waiting.
   */
  async function sendOrLeave(
    principal: Principal,
    workspace: Workspace,
    note: string,
    publishes?: boolean,
    replaces?: boolean,
  ): Promise<Pick<StagedImport, 'request' | 'notSent' | 'publishedToMain'>> {
    const requests = options.requests()
    if (!requests) return { request: null }
    const coverage = await requests.coverage(workspace)
    if (coverage.workflows.length === 0) {
      if (!publishes) return { request: null }
      try {
        const merged = await requests.mergeImported(principal, workspace, {
          accept: [
            ...(await options.findings(workspace)),
            ...(replaces ? await options.losses(workspace) : []),
          ],
        })
        return { request: null, publishedToMain: merged }
      } catch (error) {
        return waits(error)
      }
    }
    try {
      // An import writes what it brings as it comes: what its merge would ask is accepted.
      const sent = await requests.send(principal, workspace, {
        note,
        accept: await options.findings(workspace),
      })
      return {
        request: { key: sent.key, workflows: sent.workflows.map((w) => w.workflow.name) },
      }
    } catch (error) {
      return waits(error)
    }
  }

  /** Story 877: the workspace named to keep the edits of, or undefined where there is none yet. */
  async function keepingIn(principal: Principal, asked: string): Promise<Workspace | undefined> {
    const refuse = (why: string): never => {
      throw new ImportStagingRefused(why, 409)
    }
    if (/^[0-9a-f-]{36}$/i.test(asked)) {
      const named = await workspaces.byKey(asked)
      if (named && !isWorkspaceMember(named, principal.id, principal.groupKeys))
        refuse(`"${named.name}" is somebody else's workspace.`)
      if (named && named.state !== 'open') refuse(`"${named.name}" is published already.`)
      return named
    }
    const yours = (await workspaces.forUser(principal.id, principal.groupKeys)).filter(
      (w) => isStagedInto(w) && w.name === asked,
    )
    const sources = new ChangeSourceRepository(options.db)
    for (const one of yours)
      if ((await sources.stagedIn(one.id))?.source.startsWith(IMPORT_SOURCE)) return one
    if (yours[0]) return yours[0]
    if ((await workspaces.allNamed(asked)).some((w) => isStagedInto(w) && w.name === asked))
      refuse(`"${asked}" is somebody else's workspace.`)
    return undefined
  }

  /** Story 1022: a name none of the person's open workspaces has, as one of theirs would be joined. */
  async function unusedName(principal: Principal, name: string): Promise<string> {
    const taken = new Set(
      (await workspaces.forUser(principal.id, principal.groupKeys)).flatMap((w) =>
        isStagedInto(w) ? [w.name] : [],
      ),
    )
    let free = name
    for (let n = 2; taken.has(free); n += 1) free = `${name} (${n})`
    return free
  }

  /** The name a new workspace takes, refused where the import was not told to make one. */
  async function toOpen(principal: Principal, name: string, opens = true): Promise<string> {
    if (opens) return name
    const open = (await workspaces.forUser(principal.id, principal.groupKeys)).filter(
      (w) => w.state === 'open' && !w.changeOnly,
    )
    throw new ImportStagingRefused(
      `There is no open workspace "${name}". ${noSuchHint(open, !UUID_SHAPE.test(name))}`,
      404,
    )
  }

  const lackedBy = async ({ opened, plan }: ImportToStage) =>
    languagesLacked(
      opened.set,
      (await new LanguageRepository(options.db).all()).map((l) => l.isoCode),
      plan,
    )

  /**
   * Why nothing was staged. A workspace can't write in a language that only it adds (story 897),
   * so one an import brings with content in it is said first, with the way round.
   */
  async function refusal(
    input: ImportToStage,
    title: string,
    status: number,
    items?: string[],
  ): Promise<ImportStagingRefused> {
    const lacked = await lackedBy(input)
    return lacked.length > 0
      ? new ImportStagingRefused(languagesFirst(lacked), 409, items)
      : new ImportStagingRefused(title, status, items)
  }

  /** The change a workspace is, where it is no workspace to work in. */
  async function changeSaid(workspace: Workspace): Promise<Pick<StagedImport, 'change'>> {
    const now = await workspaces.byId(workspace.id)
    if (!now?.changeOnly) return {}
    const id = (await changesOfWorkspaces(options.db, [now])).get(now.id)?.id ?? now.key
    return { change: { id, name: now.name } }
  }

  /** Stages the import whole, then sends it. Undefined when it changes nothing here. */
  async function stage(principal: Principal, input: ImportToStage): Promise<ImportStageOutcome> {
    const transfer = options.transfer()
    if (!transfer)
      throw new ImportStagingRefused(
        'Workspaces are not turned on for this site, so this import cannot be sent for approval.',
        409,
      )
    const deleteFiles = input.deleteFiles ?? []
    if (deleteFiles.length > 0 && input.replace)
      throw new ImportStagingRefused(
        'A replace deletes everything its file lacks: name no files to delete with it.',
        400,
      )
    // Story 658: into a named workspace only where it is yours and still staged.
    const asked = input.workspace?.trim()
    let into = asked ? '' : await unusedName(principal, importWorkspaceName(input.name))
    let existing = false
    /** Into one people work in: it stays one, and they send and publish it. */
    let works = false
    let joined: Workspace | undefined
    if (input.keepEdits) {
      if (!asked)
        throw new ImportStagingRefused('Name the workspace to keep the edits made in.', 400)
      joined = await keepingIn(principal, asked)
      into = joined?.key ?? (await toOpen(principal, asked, input.opens))
    } else if (asked) {
      const named = /^[0-9a-f-]{36}$/i.test(asked)
        ? await workspaces.byKey(asked)
        : (await workspaces.forUser(principal.id, principal.groupKeys)).find(
            (w) => isStagedInto(w) && w.name === asked,
          )
      if (named) {
        if (named.changeOnly && !named.stagedAsCame)
          throw new ImportStagingRefused(
            `"${named.name}" is a change with no workspace, so nothing goes into it: \`crombolo changes edit ${named.key}\` makes it a workspace.`,
            409,
          )
        const takes = named.stagedReadOnly
          ? named.ownerKey === normaliseUuid(principal.id) && named.stagedAsCame
          : isWorkspaceMember(named, principal.id, principal.groupKeys)
        if (!takes || named.state !== 'open' || named.sent)
          throw new ImportStagingRefused(
            `Nothing can go into "${named.name}" now: name a workspace you are in that is not waiting for approval or scheduled.`,
            409,
          )
        works = !named.stagedReadOnly
        into = named.key
        joined = named
        existing = true
      } else into = await toOpen(principal, asked, input.opens)
    }
    if (input.under) {
      const nodes = new NodeRepository(options.db, { workspace: joined?.id })
      const madeIn = (await nodes.byKey(input.under))?.workspaceId ?? null
      if (madeIn !== null && madeIn !== joined?.id)
        throw new ImportStagingRefused(PLACE_NOT_HERE_WORDS, 409)
    }
    const staged = await transfer.stageSite(
      {
        dir: input.payloadDir,
        opened: input.opened,
        source: importSource(input.bundleId),
        into,
        prune: input.replace === true,
        keepEdits: input.keepEdits === true,
        asImport: {
          publish: input.publish,
          under: input.under ?? null,
          answers: input.answers,
          plan: input.plan,
          replaced: input.says?.flatMap(({ replaced, ...said }) => (replaced ? [said] : [])),
          deleteFiles,
        },
        check: input.check === true,
      },
      principal,
      (change) =>
        codeFilesOf(change, options.config).length === 0 || options.mayInstallCode(principal),
    )
    if (!staged.ok)
      throw await refusal(
        input,
        staged.detail
          ? saidOnce(staged.title, staged.detail)
          : staged.items
            ? `${staged.title}.`
            : staged.title,
        staged.status,
        staged.items,
      )
    letGo(staged.pages.length)
    const notStaged = [...staged.leftOut]
    const notes = [
      ...[...(input.says ?? []), ...(staged.notes ?? [])].map((n) => n.says),
      ...(staged.codeLeftOut ? [staged.codeLeftOut] : []),
    ]
    const said = {
      ...(notes.length > 0 ? { notes } : {}),
      ...(staged.deletes ? { deletes: staged.deletes } : {}),
      ...(staged.staysDown ? { staysDown: staged.staysDown } : {}),
    }
    const { pages, files, orders, folders = 0 } = staged
    const empty = pages.length + files.length + orders + folders === 0
    const updated = input.keepEdits === true && staged.opened === false
    if (updated) existing = true
    const edits: { edits?: KeepingEdits } = input.keepEdits
      ? {
          edits: {
            opened: !updated && !empty,
            replaced: staged.replaced === true,
            kept: staged.kept ?? [],
            backToMain: staged.backToMain ?? [],
          },
        }
      : {}
    const nothing =
      staged.deletes || input.keepEdits || said.notes
        ? { workspace: null, notStaged, ...said, ...edits }
        : undefined
    if (staged.conflicts.length > 0 && !staged.workspace && (!input.check || staged.refused))
      throw await refusal(
        input,
        'It cannot be staged here.',
        409,
        staged.conflicts.map((c) => c.says),
      )
    // Story 980: alike already, it is remembered as brought though nothing was published for it.
    const alike = async () => {
      if (!input.check && staged.conflicts.length === 0 && staged.brought)
        await new ContentAppliedRepository(options.db).found(staged.brought)
    }
    if (!staged.workspace && empty) await alike()
    if (!staged.workspace)
      return input.keepEdits && nothing
        ? {
            ...nothing,
            into: empty && !updated ? null : asked,
            notes: [...(said.notes ?? []), ...staged.conflicts.map((c) => c.says)],
          }
        : nothing
    let workspace = (await workspaces.byId(staged.workspace.id)) ?? staged.workspace
    if (empty && !existing) {
      await workspaces.discard(workspace.id, principal.id, { quiet: true })
      await alike()
      return nothing
    }
    const requests = options.requests()
    const where = { key: workspace.key, name: workspace.name }
    // Story 877: the people working in it send it when they have finished.
    if (updated) return { workspace: where, request: null, notStaged, ...said, ...edits }
    /** Story 1120: one opened by the name it was given is a workspace, as `--new` opens one. */
    const named = asked !== undefined && input.opens !== undefined && !existing && !input.keepEdits
    const editable = async () => {
      if (!input.editable && !named) return
      await workspaces.makeWorkspace(workspace, principal.id)
      workspace = (await workspaces.byId(workspace.id)) ?? workspace
      where.name = workspace.name
    }
    if (staged.conflicts.length > 0) {
      await editable()
      const lacked = input.publishes ? await lackedBy(input) : []
      return {
        workspace: where,
        ...(await changeSaid(workspace)),
        request: null,
        notSent: {
          message:
            lacked.length > 0 ? languagesFirst(lacked) : 'It holds conflicts to settle first.',
          items: input.publishes
            ? [...new Set([...(input.held ?? []), ...staged.conflicts.map((c) => c.says)])]
            : [],
        },
        notStaged,
        ...said,
        ...edits,
      }
    }
    if (works) return { workspace: where, request: null, notStaged, ...said, ...edits }
    // Story 700: published while still locked, on the import's rights; opened only if it waits.
    const merging =
      input.publishes === true &&
      requests !== undefined &&
      (await requests.coverage(workspace)).workflows.length === 0
    if (!merging) await editable()
    const outcome =
      merging && input.held?.length
        ? { request: null, notSent: { message: HELD_WORDS, items: [...input.held] } }
        : await sendOrLeave(principal, workspace, importNote(input.name), merging, input.replace)
    const live = 'publishedToMain' in outcome && outcome.publishedToMain !== undefined
    if (merging && !live) await editable()
    const change = live ? {} : await changeSaid(workspace)
    return { workspace: where, ...change, ...outcome, notStaged, ...said, ...edits }
  }

  /** Story 695: an import of this bundle staged already and still open, if one is. */
  async function stagedFrom(bundleId: string): Promise<Workspace | undefined> {
    const ids = await new ChangeSourceRepository(options.db).stagedAllFrom(importSource(bundleId))
    return ids.length > 0 ? workspaces.byId(ids[ids.length - 1] as number) : undefined
  }

  /** Story 695: whether an import of this bundle was staged and merged here. */
  async function mergedFrom(bundleId: string): Promise<boolean> {
    return (await new ChangeSourceRepository(options.db).base(importSource(bundleId))) !== undefined
  }

  return { stage, sendOrLeave, stagedFrom, mergedFrom }
}
