/**
 * An open workspace as one side of a comparison (stories 730, 834): what it changed, and how it
 * reads the pages and files in question. docs/workspaces.md, "Linked to its copy on another site".
 */
import { normaliseUuid } from '@crombolo/core'
import {
  type Db,
  DocumentRepository,
  type DocumentRepositoryOptions,
  type LinkedState,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import type { ChangeBundlePage } from '@crombolo/transfer'
import { type ChangeTransfer, PAGE_KINDS, stateOf } from './change-transfer.ts'
import { heldOnceChanged } from './database-files.ts'
import { type End, linkedStateOf, type Reading } from './linked-state.ts'
import { atMainsVersion } from './mains-version.ts'

export function createEnds(options: {
  db: Db
  repository: DocumentRepositoryOptions
  transfer: () => Pick<ChangeTransfer, 'accessIn' | 'exportWorkspace'>
  /** A file as Main has it now. */
  textNow: (key: string) => Promise<string | null>
  /** False where the media its pages name is not wanted. */
  media?: boolean
}) {
  const { db, transfer } = options
  const pagesIn = (kind: ChangeBundlePage['kind'], workspace: Workspace) =>
    new DocumentRepository(db, { ...options.repository, workspace: workspace.id }).ofKind(kind)

  /** A page as the workspace reads it now. */
  async function readingOf(
    workspace: Workspace,
    key: string,
    kind: string | undefined,
    own: ChangeBundlePage | undefined,
    binned: ReadonlySet<string>,
  ): Promise<Reading | undefined> {
    for (const one of PAGE_KINDS) {
      if (kind && kind !== one) continue
      const pages = pagesIn(one, workspace)
      const doc = await pages.byKey(key)
      if (!doc) continue
      const node = await pages.nodes.byKey(key)
      const waits = binned.has(key)
      return {
        exists: !waits && node?.trashed !== true,
        binned: waits,
        kind: one,
        contentTypeKey: doc.contentTypeKey,
        contentTypeAlias: doc.contentTypeAlias,
        place: own ? own.parentKey : doc.parentKey,
        standing: doc.parentKey,
        state: {
          ...stateOf(doc),
          ...(one === 'document' ? { access: await transfer().accessIn(workspace, key) } : {}),
        },
      }
    }
    return undefined
  }

  /** This end as it stands: what its workspace changed, and how it reads what `also` names. */
  async function endOf(
    workspace: Workspace,
    ...also: LinkedState[]
  ): Promise<End & { media: Map<string, Uint8Array> }> {
    const { change, media } = await transfer().exportWorkspace(
      workspace,
      true,
      options.media !== false,
    )
    // Story 616: what waits in no folder until the merge makes it stands in that folder.
    for (const filed of (workspace.stagedChanges ?? []).flatMap((c) => c.filed ?? [])) {
      const page = change.pages.find((p) => normaliseUuid(p.key) === filed.key)
      const folder = filed.folders.at(-1)
      if (page && folder && (page.parentKey ?? null) === filed.from) page.parentKey = folder.key
    }
    const state = linkedStateOf(change)
    const binned = new Set(
      (await new WorkspaceRepository(db).pending(workspace.id)).flatMap((p) =>
        (p.kind === 'trash' || p.kind === 'delete') && p.key ? [normaliseUuid(p.key)] : [],
      ),
    )
    const kinds = new Map<string, string>()
    for (const one of [state, ...also])
      for (const [key, page] of Object.entries(one.pages)) kinds.set(key, page.kind)
    const read = new Map<string, Reading>()
    for (const [key, kind] of kinds) {
      const own = change.pages.find((p) => normaliseUuid(p.key) === key)
      const reading = await readingOf(workspace, key, kind, own, binned)
      if (reading) read.set(key, reading)
    }
    const store = new WorkspaceFileRepository(db)
    const versioned = await atMainsVersion(options.textNow)
    const texts = new Map<string, string | null>()
    for (const path of new Set([state, ...also].flatMap((one) => Object.keys(one.files)))) {
      const held = await store.held(workspace.id, path)
      const text = held ? held.text : heldOnceChanged(path) ? await options.textNow(path) : null
      texts.set(path, versioned.text(path, text))
    }
    return { change, state, read, texts, media }
  }

  return { endOf }
}
