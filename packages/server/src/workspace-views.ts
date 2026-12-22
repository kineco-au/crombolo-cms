/**
 * Rendering with a workspace's views (story 377), inside the workspace's own
 * process (story 378). A workspace that changed a component has a tree of its
 * own: its full copy of the components, written from its file list into a folder
 * of its own, with a snapshot over it, so each save is read fresh at a new path,
 * as Main's views are. One that changed none renders with Main's, on the node.
 * Its tree holds its own actions (story 722), so a template importing one it made or
 * changed compiles and the generation's checks run on them; a post from its site runs them
 * (story 724).
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import {
  type Db,
  fileHash,
  isPlainKey,
  WorkspaceFileRepository,
  type WorkspaceScope,
} from '@crombolo/data'
import { type PublishedCache, Renderer, ViewSnapshots } from '@crombolo/render'
import { type ActionRegistry, actionGenerations } from './actions.ts'
import type { CromboloConfig } from './config.ts'

const PREFIX = 'components/'

interface Tree {
  renderer: Renderer
  snapshots: ViewSnapshots
  root: string
  written: Map<string, string>
  usedAt: number
}

/** Whether a workspace changed any view: only then does it render in a process of its own. */
export async function changedViews(db: Db, workspace: number): Promise<boolean> {
  return (await new WorkspaceFileRepository(db).changes(workspace, PREFIX)).length > 0
}

/** Where a key's file goes in a tree, or undefined for one that names no one place inside it. */
export function insideTree(root: string, rel: string): string | undefined {
  if (!isPlainKey(rel)) return undefined
  const target = resolve(root, ...rel.split('/'))
  const from = relative(resolve(root), target)
  return from && !from.startsWith('..') && !from.includes(`..${sep}`) ? target : undefined
}

export function createWorkspaceViews(options: {
  db: Db
  config: CromboloConfig
  cache: PublishedCache
  /** The stylesheet its pages link (story 452). */
  stylesheet?: () => string | undefined
}) {
  const trees = new Map<string, Tree>()
  // Story 724: each generation's actions, kept as its check loads them, for a post to run.
  const actions = actionGenerations({ warn: () => {}, error: () => {} })
  const base = resolve(`${options.config.componentsCacheDir}-workspaces`)
  const store = new WorkspaceFileRepository(options.db)

  const drop = (key: string) => {
    const tree = trees.get(key)
    if (!tree) return
    trees.delete(key)
    rmSync(tree.root, { recursive: true, force: true })
  }

  /**
   * The workspace's renderer, its tree brought up to its files; undefined when it
   * changed no view. `cache` is what it renders from: the workspace's site's own
   * (story 379), or Main's.
   */
  async function rendererFor(
    workspace: WorkspaceScope,
    cache: PublishedCache = options.cache,
  ): Promise<Renderer | undefined> {
    if ((await store.changes(workspace.id, PREFIX)).length === 0) return undefined
    const files = await store.files(workspace.id, PREFIX)
    let tree = trees.get(workspace.key)
    const created = !tree
    if (!tree) {
      const root = join(base, workspace.key)
      const src = join(root, 'src')
      mkdirSync(src, { recursive: true })
      const snapshots = new ViewSnapshots({
        sourceDir: src,
        cacheDir: join(root, 'gen'),
        // Story 644: its pages' forms name their actions by id, its own (story 722), run by its posts (724).
        check: (generation) => actions.check(generation),
        onSwap: (_hash, previous) => {
          if (previous) void actions.retire(join(root, 'gen', previous))
        },
      })
      tree = {
        root,
        snapshots,
        written: new Map(),
        usedAt: 0,
        renderer: new Renderer({
          cache,
          componentsDir: src,
          snapshots,
          ...(options.stylesheet ? { stylesheet: options.stylesheet } : {}),
          renderTimeoutMs: options.config.renderTimeoutMs,
        }),
      }
      trees.set(workspace.key, tree)
    }
    const src = join(tree.root, 'src')
    let changed = false
    for (const [key, text] of files) {
      const hash = fileHash(text)
      if (tree.written.get(key) === hash) continue
      // Story 654: a key that names no one place inside the tree is never written; the merge names it.
      const target = insideTree(src, key.slice(PREFIX.length))
      if (!target) continue
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, text)
      tree.written.set(key, hash)
      changed = true
    }
    for (const key of [...tree.written.keys()])
      if (!files.has(key)) {
        rmSync(join(src, ...key.slice(PREFIX.length).split('/')), { force: true })
        tree.written.delete(key)
        changed = true
      }
    if (created) await tree.snapshots.prepare()
    else if (changed) await tree.snapshots.refresh()
    tree.usedAt = Date.now()
    return tree.renderer
  }

  return {
    rendererFor,

    /**
     * Story 724: the actions of the generation the workspace's pages are drawn with now, its
     * tree brought up to its files; undefined when it changed no view, or has none yet.
     */
    async actionsFor(
      workspace: WorkspaceScope,
      cache: PublishedCache = options.cache,
    ): Promise<ActionRegistry | undefined> {
      if (!(await rendererFor(workspace, cache))) return undefined
      return actions.of(trees.get(workspace.key)?.snapshots.directory())
    },

    /** Forgets a workspace's tree: it was merged or discarded. */
    forget(key: string): void {
      drop(key)
    },

    /** How many trees this process holds now. */
    get size(): number {
      return trees.size
    },

    /** Removes every tree, as the process stops. */
    clear(): void {
      for (const key of [...trees.keys()]) drop(key)
      if (existsSync(base)) rmSync(base, { recursive: true, force: true })
    },
  }
}

export type WorkspaceViews = ReturnType<typeof createWorkspaceViews>
