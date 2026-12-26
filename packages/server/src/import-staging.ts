/**
 * Story 695: an import that carries what a workflow covers, or any import while Main takes
 * changes only from a workspace, is staged whole into a locked workspace and sent for approval,
 * rather than written to Main. Every path that imports comes through here. `docs/workflows.md`,
 * "Imports go through the workflows".
 */
import type { Principal } from '@crombolo/api-management/domain'
import { normaliseUuid } from '@crombolo/core'
import {
  ChangeSourceRepository,
  type Db,
  type Workspace,
  WorkspaceRepository,
} from '@crombolo/data'
import { ApprovalRefused } from './approvals.ts'
import { codeFilesOf } from './change-code.ts'
import type { ChangeTransfer, StagedContent } from './change-transfer.ts'
import type { CromboloConfig } from './config.ts'
import type { FilesDeleted, FileToDelete } from './import-deletes.ts'
import { letGo } from './let-go.ts'
import { RequestRefused, type WorkspaceRequests } from './workspace-requests.ts'

export type { StagedContent }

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
  /** Pages its answers leave out. */
  leave?: ReadonlySet<string>
  /** Fields its answers keep as this site has them, by page: `alias` or `alias@culture`. */
  keep?: ReadonlyMap<string, ReadonlySet<string>>
  /** The workspace by name or key; a new one named after the import when absent. */
  workspace?: string
  /** Opened to work in at once, rather than locked. */
  editable?: boolean
  /** Story 700: where Main takes changes only from a workspace, published at once as its importer when nothing covers it. */
  toMain?: boolean
  /** Story 837: the files it deletes. It is then staged whether or not a workflow covers it. */
  deleteFiles?: readonly FileToDelete[]
  /** Story 837: only what it would delete, staging nothing. */
  check?: boolean
}

/** Story 837: nothing was left staged; what became of the files it named to be deleted. */
export interface NothingStaged {
  workspace: null
  deletes: FilesDeleted
}

/**
 * Story 695: what a person asked of an import's workspace; story 700: and whether it is
 * merged at once when nothing covers it.
 */
export interface ImportAsked {
  workspace?: string
  editable?: boolean
  toMain?: boolean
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
  /** Story 837: what became of the files it named to be deleted. */
  deletes?: FilesDeleted
}

/**
 * Story 695: staged, no workflow asks to approve any of it after all, as a workspace's
 * coverage reads it: set aside again, and the import is written as one nothing covers.
 */
export const NOT_COVERED = 'not-covered' as const

/** What staging an import came to: staged, not covered after all, or nothing to change. */
export type ImportStageOutcome = StagedImport | NothingStaged | typeof NOT_COVERED | undefined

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
export const importSource = (bundleId: string) => `import:${bundleId}`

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
   * Sends a staged workspace for approval, as its import's sender. Under Main merge-only one
   * nothing covers is left for its owner to merge, or with `toMain` (story 700) merged at once.
   * A refusal to send or merge leaves it waiting.
   */
  async function sendOrLeave(
    principal: Principal,
    workspace: Workspace,
    note: string,
    toMain?: boolean,
  ): Promise<Pick<StagedImport, 'request' | 'notSent' | 'publishedToMain'>> {
    const requests = options.requests()
    if (!requests) return { request: null }
    const coverage = await requests.coverage(workspace)
    if (coverage.workflows.length === 0) {
      if (!toMain || !options.config.mainWorkspaceOnly) return { request: null }
      try {
        const merged = await requests.mergeImported(principal, workspace, {
          accept: await options.findings(workspace),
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
    let into = importWorkspaceName(input.name)
    let existing = false
    if (input.workspace) {
      const asked = input.workspace.trim()
      const named = /^[0-9a-f-]{36}$/i.test(asked)
        ? await workspaces.byKey(asked)
        : (await workspaces.forUser(principal.id, principal.groupKeys)).find(
            (w) => w.state === 'open' && w.name === asked,
          )
      if (named) {
        const yours = named.ownerKey === normaliseUuid(principal.id)
        if (
          !yours ||
          named.state !== 'open' ||
          !named.stagedAsCame ||
          !named.stagedChanges ||
          named.sent
        )
          throw new ImportStagingRefused(
            `"${named.name}" is not a staged workspace of yours: name a new one, or one of yours still staged.`,
            409,
          )
        into = named.key
        existing = true
      } else into = asked
    }
    const staged = await transfer.stageSite(
      {
        dir: input.payloadDir,
        opened: input.opened,
        source: importSource(input.bundleId),
        into,
        prune: input.replace === true,
        asImport: {
          publish: input.publish,
          under: input.under ?? null,
          leave: input.leave,
          keep: input.keep,
          deleteFiles,
        },
        check: input.check === true,
      },
      principal,
      (change) =>
        codeFilesOf(change, options.config).length === 0 || options.mayInstallCode(principal),
    )
    if (!staged.ok)
      throw new ImportStagingRefused(
        staged.detail
          ? `${staged.title}. ${staged.detail}`
          : staged.items
            ? `${staged.title}.`
            : staged.title,
        staged.status,
        staged.items,
      )
    letGo(staged.pages.length)
    const notStaged = [...staged.leftOut]
    const said = {
      ...(staged.notes?.length ? { notes: staged.notes.map((n) => n.says) } : {}),
      ...(staged.deletes ? { deletes: staged.deletes } : {}),
    }
    const nothing = staged.deletes ? { workspace: null, deletes: staged.deletes } : undefined
    if (staged.conflicts.length > 0 && !staged.workspace && (!input.check || staged.refused))
      throw new ImportStagingRefused(
        'It cannot be staged here.',
        409,
        staged.conflicts.map((c) => c.says),
      )
    if (!staged.workspace) return nothing
    let workspace = (await workspaces.byId(staged.workspace.id)) ?? staged.workspace
    if (staged.pages.length === 0 && staged.files.length === 0 && !existing) {
      await workspaces.discard(workspace.id, principal.id, { quiet: true })
      return nothing
    }
    const requests = options.requests()
    if (
      !options.config.mainWorkspaceOnly &&
      !existing &&
      deleteFiles.length === 0 &&
      requests &&
      (await requests.coverage(workspace)).workflows.length === 0
    ) {
      await workspaces.discard(workspace.id, principal.id, { quiet: true })
      return NOT_COVERED
    }
    const where = { key: workspace.key, name: workspace.name }
    const editable = async () => {
      if (!input.editable) return
      await workspaces.setStaged(workspace.id, workspace.stagedChanges, false)
      workspace = (await workspaces.byId(workspace.id)) ?? workspace
    }
    if (staged.conflicts.length > 0) {
      await editable()
      return {
        workspace: where,
        request: null,
        notSent: { message: 'It holds conflicts to settle first.', items: [] },
        notStaged,
        ...said,
      }
    }
    // Story 700: merged while still locked, on the import's rights; opened only if it waits.
    const merging =
      input.toMain === true &&
      options.config.mainWorkspaceOnly &&
      requests !== undefined &&
      (await requests.coverage(workspace)).workflows.length === 0
    if (!merging) await editable()
    const outcome = await sendOrLeave(principal, workspace, importNote(input.name), merging)
    if (merging && !outcome.publishedToMain) await editable()
    return { workspace: where, ...outcome, notStaged, ...said }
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
