/**
 * A workspace's files held against Main's with each type known by its key (story 996): one Main
 * moved or renamed since is where Main has it, and one the workspace moved or renamed is told from
 * one it deleted and another it made. The plan, the update and the publish all ask here.
 * docs/workspaces.md, "A type is known by its key".
 */
import {
  type Db,
  LostTextError,
  type WorkspaceFileChange,
  WorkspaceFileRepository,
  workspaceHolds,
} from '@crombolo/data'
import {
  back,
  follower,
  goingAlong,
  type HeldFile,
  identitiesOf,
  isChanged,
  type Moves,
  mayHaveMoved,
  placesBetween,
  strayImports,
  whereMainHas,
} from './definition-identity.ts'
import { type DefinitionTree, definedKindOfKey, isMainOnlyKey } from './definition-tree.ts'
import { answersMoved, holdsStillStand, marksMoved } from './workspace-remembered.ts'

type Follow = (path: string, text: string) => string

export interface Placed {
  /** What the workspace changed, each file where Main has it unless the workspace moved it. */
  changes: WorkspaceFileChange[]
  /** Where each file Main moved is now, by where the workspace's list has it. */
  moved: ReadonlyMap<string, string>
  /** Where the workspace itself moved or renamed a type, by its place in Main. */
  own: Moves
  /** The workspace's text as it would be had it moved nothing. */
  toMain: Follow
  /** Main's text as it is with the workspace's own moves made. */
  toOwn: Follow
  /** Every file, where Main moved any. */
  files?: readonly HeldFile[]
  close(): void
}

export interface PlacesOf {
  /** Definitions laid out and loaded, with Main's member types and workflows. */
  open(files: ReadonlyMap<string, string>): DefinitionTree
  /** Main's definitions now. */
  definitions(handle: Db): Promise<Map<string, string>>
  /** Every file Main has now, of those a workspace copies, and its member types. */
  paths(handle: Db): Promise<ReadonlySet<string>>
}

const same: Follow = (_, text) => text
const NONE = new Map<string, never>()
const isHeld = (path: string) =>
  (path.startsWith('schema/') || path.startsWith('components/')) && !isMainOnlyKey(path)

export function createPlaces(site: PlacesOf) {
  /** `unchanged`: also of a workspace that has changed no file. */
  async function placed(handle: Db, workspaceId: number, unchanged = false): Promise<Placed> {
    const store = new WorkspaceFileRepository(handle)
    const all = await store.changes(workspaceId)
    const plain: Placed = {
      changes: all,
      moved: NONE,
      own: NONE,
      toMain: same,
      toOwn: same,
      close() {},
    }
    const changes = all.filter((c) => isHeld(c.path))
    if ((changes.length === 0 && !unchanged) || changes.some((c) => c.lost)) return plain
    const hashes = await store.hashes(workspaceId)
    const main = await site.definitions(handle)
    const began = [...hashes].flatMap(([path, { base }]) => (isHeld(path) ? [{ path, base }] : []))
    const may =
      mayHaveMoved(began, (path) => main.has(path)) ||
      strayImports(
        changes,
        new Set(main.keys()),
        // Main's own are in its list, and in none of the workspace's files.
        (path) => isHeld(path) && (hashes.get(path)?.now ?? null) !== null,
      ).size > 0
    const typed = changes.filter((c) => definedKindOfKey(c.path))
    const mine = typed.some((c) => c.now === null) && typed.some((c) => c.base === null)
    if (!may && !mine) return plain

    let texts: Map<string, string>
    try {
      texts = await store.files(workspaceId, isHeld)
    } catch (error) {
      if (error instanceof LostTextError) return plain
      throw error
    }
    const known = new Map(changes.map((c) => [c.path, c]))
    let held: HeldFile[] = [
      ...changes,
      ...[...texts].flatMap(([path, text]) =>
        known.has(path) ? [] : [{ path, base: text, now: text, class: null }],
      ),
    ]
    const trees: DefinitionTree[] = []
    const open = (files: ReadonlyMap<string, string>) => {
      const tree = site.open(files)
      trees.push(tree)
      return tree
    }
    const close = () => {
      for (const tree of trees.splice(0)) tree.close()
    }
    try {
      const mains = open(main)
      const found = may ? whereMainHas(held, mains, site.open, await site.paths(handle)) : undefined
      if (found) held = found.files
      const out: Placed = {
        ...plain,
        changes: [...held.filter(isChanged), ...all.filter((c) => !isHeld(c.path))].sort((a, b) =>
          a.path < b.path ? -1 : 1,
        ),
        ...(found ? { moved: found.moved, files: held } : {}),
        close,
      }
      if (!mine) return out
      const side = (which: 'base' | 'now') =>
        new Map(
          held.flatMap((f) => (f[which] === null ? [] : [[f.path, f[which] as string] as const])),
        )
      const [was, now] = [side('base'), side('now')]
      const theirs = open(now)
      const own = placesBetween(identitiesOf(open(was)), identitiesOf(theirs))
      for (const [from, to] of goingAlong(was, own, new Set(now.keys()))) own.set(from, to)
      for (const [from, to] of [...own])
        if (!was.has(from) || now.has(from) || !now.has(to.path) || was.has(to.path))
          own.delete(from)
      if (own.size === 0) return out
      const toMain = follower(theirs, back(own))
      const arrived = new Set([...own.values()].map(({ path }) => path))
      const made = [...now].filter(([path]) => !was.has(path) && !arrived.has(path))
      const both = open(
        new Map([...made.map(([path, text]) => [path, toMain(path, text)] as const), ...main]),
      )
      return { ...out, own, toMain, toOwn: follower(both, own) }
    } catch (error) {
      close()
      throw error
    }
  }

  return {
    placed,

    /**
     * Writes a workspace's list with each type where Main has it, its template with it, also
     * before the workspace has changed any: the types follow Main then, and templates don't
     * (story 1205). It is nobody's work: what the
     * workspace was approved as, scheduled with or turned down for still stands.
     */
    async settle(tx: Db, workspaceId: number): Promise<boolean> {
      const { files, moved, close } = await placed(tx, workspaceId, true)
      close()
      if (!files) return false
      const store = new WorkspaceFileRepository(tx)
      const before = await workspaceHolds(tx, workspaceId)
      const old = await store.changes(workspaceId)
      await store.place(workspaceId, moved.keys(), files)
      await holdsStillStand(tx, workspaceId, before, await workspaceHolds(tx, workspaceId))
      const now = new Map((await store.changes(workspaceId)).map((c) => [c.path, c]))
      await marksMoved(
        tx,
        workspaceId,
        old.flatMap((was) => {
          const is = now.get(moved.get(was.path) ?? was.path)
          return is ? [{ was, is }] : []
        }),
      )
      await answersMoved(tx, workspaceId, moved)
      return true
    },
  }
}

export type Places = ReturnType<typeof createPlaces>
