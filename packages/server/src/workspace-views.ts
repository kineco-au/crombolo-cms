/**
 * Rendering with a workspace's views (story 377), inside the workspace's own
 * process (story 378). A workspace that changed a component has a tree of its
 * own: its full copy of the components, written from its file list into a folder
 * of its own, with a snapshot over it, so each save is read fresh at a new path,
 * as Main's views are. One that changed none renders with Main's, on the node.
 * Its tree holds its own actions (story 722), so a template importing one it made or
 * changed compiles and the generation's checks run on them; a post from its site runs them
 * (story 724). Its islands are built with each generation, as Main's are (story 755), and its
 * routes and middleware are loaded with each, for its site to run (stories 769 and 771).
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import type { SiteForms } from '@crombolo/core'
import {
  type Db,
  fileHash,
  isPlainKey,
  textIfKept,
  WorkspaceFileRepository,
  type WorkspaceScope,
} from '@crombolo/data/store'
import {
  type ExtensionFieldsPort,
  type GenerationMiddleware,
  ISLANDS_PATH,
  islandTransform,
  type LoadedMiddleware,
  type PublishedCache,
  Renderer,
  ViewSnapshots,
} from '@crombolo/render'
import { type ActionRegistry, actionGenerations } from './action-generations.ts'
import type { CromboloConfig } from './config.ts'
import type { DeclaredRoute } from './declared-routes.ts'
import { builtIslandFile, changesBrowserCode, hasIslands } from './islands.ts'
import { formTransform, siteFormsReader } from './site-forms.ts'
import { middlewareGenerations } from './site-middleware.ts'
import { type CheckedRoutes, routeGenerations } from './site-routes.ts'

const PREFIX = 'components/'

interface Tree {
  renderer: Renderer
  snapshots: ViewSnapshots
  root: string
  written: Map<string, string>
  usedAt: number
  /** Whether its first generation was taken. */
  prepared: boolean
  /** Where Vite builds Main's islands: whether the workspace changed what runs in the browser. */
  ownBrowserCode: boolean
  /** The generations whose pages name their own islands, rather than Main's from Vite. */
  ownIslands: Set<string>
  /** Settled once its files, views and islands are what was last asked of them. */
  upToDate: Promise<unknown>
}

/** A workspace's own routes (story 769) and middleware (story 771), or why it has none to run. */
export type WorkspaceModules =
  | {
      generation: string
      routes: readonly DeclaredRoute[]
      middleware: readonly LoadedMiddleware[]
    }
  | { unloaded: string }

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

/** Where every workspace's tree is written on a node. */
const treesOf = (componentsCacheDir: string) => resolve(`${componentsCacheDir}-workspaces`)

/** Where a workspace's generations are written, each in a folder named by its hash. */
const generationsOf = (componentsCacheDir: string, key: string) =>
  join(treesOf(componentsCacheDir), key, 'gen')

/** A generation's folder, or undefined for a hash that is not one or names none here. */
export function workspaceGeneration(
  componentsCacheDir: string,
  key: string,
  hash: string,
): string | undefined {
  if (!/^[0-9a-f]{16}$/.test(hash)) return undefined
  const dir = join(generationsOf(componentsCacheDir, key), hash)
  return existsSync(dir) ? dir : undefined
}

/** A file of a workspace's own islands on this node; never one outside its folder. */
export const workspaceIslandFile = (
  componentsCacheDir: string,
  key: string,
  hash: string,
  path: string,
): string | undefined => builtIslandFile(generationsOf(componentsCacheDir, key), hash, path)

export function createWorkspaceViews(options: {
  db: Db
  config: Pick<
    CromboloConfig,
    'componentsCacheDir' | 'componentsDir' | 'schemaDir' | 'backOfficePath' | 'componentMiddleware'
  > & {
    renderTimeoutMs?: number
  }
  cache: PublishedCache
  /** The stylesheet its pages link (story 452). */
  stylesheet?: () => string | undefined
  /** The manifest Main's pages name where Vite builds its islands (story 755). */
  viteIslands?: string
  /** Builds the islands of a generation of a workspace's; it reports its own failures. */
  buildIslands: (workspace: WorkspaceScope, hash: string) => Promise<void>
  /** What draws and checks the fields its forms have from extensions (story 750). */
  extensionFields?: ExtensionFieldsPort
}) {
  const trees = new Map<string, Tree>()
  // Story 724: each generation's actions, kept as its check loads them, for a post to run.
  const actions = actionGenerations({ warn: () => {}, error: () => {} })
  // Story 769: and its routes, which the node checks beside the extensions'.
  const routes = routeGenerations({
    warn: () => {},
    error: () => {},
    backOfficePath: options.config.backOfficePath,
    beside: () => [],
  })
  const middleware = middlewareGenerations({
    on: options.config.componentMiddleware,
    warn: () => {},
    error: () => {},
  })
  const base = treesOf(options.config.componentsCacheDir)
  const store = new WorkspaceFileRepository(options.db)
  // Member types are Main's (story 540); every other type a form is over is among its files.
  const siteForms = siteFormsReader(options.config.schemaDir)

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
    return (await treeOf(workspace, cache)).renderer
  }

  /** The workspace's tree, brought up to its files whether or not it changed any. */
  async function treeOf(workspace: WorkspaceScope, cache: PublishedCache): Promise<Tree> {
    const tree = trees.get(workspace.key) ?? plant(workspace, cache)
    // One at a time: a page asked for while the views or their islands are made waits for them.
    const updated = tree.upToDate.then(() => bringUpToDate(workspace, tree))
    tree.upToDate = updated.catch(() => {})
    await updated
    tree.usedAt = Date.now()
    return tree
  }

  /** A workspace's tree, nothing in it yet. */
  function plant(workspace: WorkspaceScope, cache: PublishedCache): Tree {
    const root = join(base, workspace.key)
    const src = join(root, 'src')
    // What an earlier process left may hold files the workspace has removed since.
    rmSync(src, { recursive: true, force: true })
    mkdirSync(src, { recursive: true })
    const ownIslands = new Set<string>()
    const snapshots = new ViewSnapshots({
      sourceDir: src,
      cacheDir: generationsOf(options.config.componentsCacheDir, workspace.key),
      componentsDir: options.config.componentsDir,
      // Story 644: its pages' forms name their actions by id, its own (story 722), run by its posts (724).
      check: async (generation) => [
        ...(await actions.check(generation)),
        ...(await routes.check(generation)),
        ...(await middleware.check(generation)),
      ],
      onSwap: (_hash, previous) => {
        if (!previous) return
        void actions.retire(join(root, 'gen', previous))
        void routes.retire(join(root, 'gen', previous))
        void middleware.retire(join(root, 'gen', previous))
      },
      transform: (key, bytes) => islandTransform(key, bytes) ?? formTransform(key, bytes),
      beforeSwap: async ({ dir, hash, transformed }) => {
        if (options.viteIslands && !tree.ownBrowserCode) return
        ownIslands.add(hash)
        if (hasIslands(dir, transformed)) await options.buildIslands(workspace, hash)
      },
    })
    const tree: Tree = {
      root,
      snapshots,
      written: new Map(),
      usedAt: 0,
      prepared: false,
      ownBrowserCode: false,
      ownIslands,
      upToDate: Promise.resolve(),
      renderer: new Renderer({
        cache,
        componentsDir: src,
        shownAs: basename(options.config.componentsDir),
        snapshots,
        siteForms,
        ...(options.extensionFields ? { extensionFields: options.extensionFields } : {}),
        ...(options.stylesheet ? { stylesheet: options.stylesheet } : {}),
        renderTimeoutMs: options.config.renderTimeoutMs,
        islandsManifest: (generation) =>
          options.viteIslands && !(generation && ownIslands.has(generation))
            ? options.viteIslands
            : generation && `${ISLANDS_PATH}/${generation}/manifest.json`,
      }),
    }
    trees.set(workspace.key, tree)
    return tree
  }

  /** Writes what changed of the workspace's files into its tree, and takes its views again. */
  async function bringUpToDate(workspace: WorkspaceScope, tree: Tree): Promise<void> {
    const files = await store.files(workspace.id, PREFIX)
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
    if (!changed && tree.prepared) return
    if (options.viteIslands)
      tree.ownBrowserCode = changesBrowserCode(
        new Map([...files].map(([key, text]) => [key.slice(PREFIX.length), text])),
        new Map(
          (await store.changes(workspace.id, PREFIX)).map((one) => [
            one.path.slice(PREFIX.length),
            textIfKept(one, 'base') ?? null,
          ]),
        ),
      )
    if (tree.prepared) await tree.snapshots.refresh()
    else await tree.snapshots.prepare()
    tree.prepared = true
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

    /** What the forms of the generation its pages are drawn with now say (story 741). */
    async formsFor(
      workspace: WorkspaceScope,
      cache: PublishedCache = options.cache,
    ): Promise<SiteForms | undefined> {
      if (!(await rendererFor(workspace, cache))) return undefined
      const dir = trees.get(workspace.key)?.snapshots.directory()
      return dir === undefined ? undefined : siteForms(dir)
    },

    /**
     * The routes and middleware of the generation its pages are drawn with now; undefined when it
     * changed no view. `unloaded` says why there are none to run.
     */
    async modulesFor(
      workspace: WorkspaceScope,
      cache: PublishedCache = options.cache,
    ): Promise<WorkspaceModules | undefined> {
      if (!(await rendererFor(workspace, cache))) return undefined
      const snapshots = trees.get(workspace.key)?.snapshots
      const dir = snapshots?.directory()
      const found = routes.of(dir)
      const chain = middleware.of(dir)
      return dir !== undefined && found && chain
        ? { generation: basename(dir), routes: found, middleware: chain }
        : { unloaded: snapshots?.status().refused ?? 'They could not be read.' }
    },

    /** A route of a generation taken since this process began, by its file and name. */
    routeIn(
      workspace: WorkspaceScope,
      generation: string,
      file: string,
      name: string,
    ): DeclaredRoute | undefined {
      return routes
        .of(join(base, workspace.key, 'gen', generation))
        ?.find((one) => one.file === file && one.name === name)
    },

    /** The same of a middleware, by its file and export. */
    middlewareIn(
      workspace: WorkspaceScope,
      generation: string,
      file: string,
      exported: string,
    ): LoadedMiddleware | undefined {
      return middleware
        .of(join(base, workspace.key, 'gen', generation))
        ?.find((one) => one.file === file && one.exported === exported)
    },

    /** Its routes and middleware with these files changed, by path under `components/`. */
    async tryModules(
      workspace: WorkspaceScope,
      changes: ReadonlyMap<string, string | null>,
      cache: PublishedCache = options.cache,
    ): Promise<{
      routes: CheckedRoutes
      middleware: Pick<GenerationMiddleware, 'middleware' | 'problems'>
    }> {
      const { snapshots } = await treeOf(workspace, cache)
      return snapshots.trial(changes, async ({ dir }) => ({
        routes: await routes.read(dir),
        middleware: await middleware.read(dir),
      }))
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
