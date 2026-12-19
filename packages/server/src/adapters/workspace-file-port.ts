/**
 * A workspace's components, stylesheets or scripts (story 377), as the Management
 * API sees them with the `Crombolo-Workspace` header: the workspace's own copy,
 * taken from Main's files as it opened, read and written in its file list.
 * Folders are the paths' own; making or removing one is done in Main.
 */
import type { FileEntry, FileResult, FileSystemPort } from '@crombolo/api-management/domain'
import { type Db, isPlainKey, WorkspaceFileRepository } from '@crombolo/data'

/** The most a workspace keeps of one file. */
export const WORKSPACE_FILE_LIMIT = 1024 * 1024

export interface WorkspaceFileAreaOptions {
  /** Where the area's files sit in the workspace's list: `components/`, `stylesheets/`, `scripts/`. */
  prefix: string
  extension: string
  also?: readonly string[]
  rewrites?: readonly string[]
  /** A component must compile before it is kept. */
  compiles?: boolean
  /** The site keeps these files read-only (story 337): a workspace may not change them either. */
  readOnly?: boolean
  /**
   * Story 645: a folder of the area a workspace holds no copy of, `actions/`: changed in
   * Main only, so the workspace neither lists nor writes anything under it.
   */
  mainOnly?: string
}

/** What a workspace is told when it tries to change an action (story 645). */
export const MAIN_ONLY_DETAIL = 'Actions are changed in Main.'

const INVALID = /[<>:"|?*\\/]/

/** Why a component's source does not compile, with its line, or undefined when it does. */
export function compileFailure(
  source: string,
  loader: 'tsx' | 'ts' = 'tsx',
): { message: string; line?: number } | undefined {
  try {
    new Bun.Transpiler({ loader }).transformSync(source)
    return undefined
  } catch (error) {
    const at = (error as { position?: { line?: number; lineText?: string } }).position
    const where = at?.line ? ` on line ${at.line}` : ''
    const text = at?.lineText?.trim()
    return {
      message: `${(error as Error).message.trim()}${where}${text ? `: ${text}` : ''}`,
      ...(at?.line ? { line: at.line } : {}),
    }
  }
}

/** Why a component's source does not compile, or undefined when it does. */
export const compileProblem = (source: string, loader: 'tsx' | 'ts' = 'tsx'): string | undefined =>
  compileFailure(source, loader)?.message

const loaderFor = (name: string) => (name.toLowerCase().endsWith('.ts') ? 'ts' : 'tsx')

/** Main's components, refusing a file that does not compile as a workspace does (story 501). */
export function compilingFilePort(port: FileSystemPort): FileSystemPort {
  const refused = (name: string, content: string): FileResult | undefined => {
    const problem = compileProblem(content, loaderFor(name))
    return problem ? { ok: false, status: 'DoesNotCompile', detail: problem } : undefined
  }
  return {
    children: (parentPath) => port.children(parentPath),
    entry: (path) => port.entry(path),
    read: (path) => port.read(path),
    create: async (parentPath, name, content, by) =>
      refused(name, content) ?? port.create(parentPath, name, content, by),
    update: async (path, content, by) => refused(path, content) ?? port.update(path, content, by),
    rename: (path, name, by) => port.rename(path, name, by),
    delete: (path, by) => port.delete(path, by),
    createFolder: (parentPath, name) => port.createFolder(parentPath, name),
    deleteFolder: (path) => port.deleteFolder(path),
  }
}

export function createWorkspaceFilePort(
  db: Db,
  workspaceId: number,
  options: WorkspaceFileAreaOptions,
): FileSystemPort {
  const store = new WorkspaceFileRepository(db)
  const accepted = [options.extension, ...(options.also ?? [])].map((e) => e.toLowerCase())
  const keyOf = (path: string) => `${options.prefix}${path.replace(/^\/+/, '')}`
  const toPath = (key: string) => `/${key.slice(options.prefix.length)}`
  const mainOnly = options.mainOnly ? `${options.prefix}${options.mainOnly}` : undefined
  const inMainOnly = (path: string) => mainOnly !== undefined && keyOf(path).startsWith(mainOnly)
  const files = async () => {
    const all = await store.files(workspaceId, options.prefix)
    return new Map(
      [...all].filter(
        ([key]) =>
          accepted.some((e) => key.toLowerCase().endsWith(e)) &&
          !(mainOnly && key.startsWith(mainOnly)),
      ),
    )
  }
  const folderOf = (path: string) => {
    const parts = path.split('/').filter(Boolean)
    return parts.length > 1 ? `/${parts.slice(0, -1).join('/')}` : null
  }
  const nameOf = (name: string): string | 'InvalidName' | 'InvalidFileExtension' => {
    const trimmed = name.trim()
    if (!trimmed || trimmed.startsWith('.') || INVALID.test(trimmed)) return 'InvalidName'
    const lower = trimmed.toLowerCase()
    if (accepted.some((e) => lower.endsWith(e))) return trimmed
    const rewrite = options.rewrites?.find((r) => lower.endsWith(r.toLowerCase()))
    if (rewrite) return `${trimmed.slice(0, -rewrite.length)}${options.extension}`
    return 'InvalidFileExtension'
  }
  const refusedRead: FileResult = { ok: false, status: 'ReadOnly' }
  const refusedMainOnly: FileResult = { ok: false, status: 'ReadOnly', detail: MAIN_ONLY_DETAIL }
  const checked = (content: string): FileResult | undefined => {
    if (Buffer.byteLength(content) > WORKSPACE_FILE_LIMIT)
      return { ok: false, status: 'TooLarge', detail: 'A file of up to a megabyte is kept.' }
    const problem = options.compiles ? compileProblem(content) : undefined
    return problem ? { ok: false, status: 'DoesNotCompile', detail: problem } : undefined
  }
  const entriesUnder = async (parentPath: string | null): Promise<FileEntry[]> => {
    const parent = parentPath ? parentPath.replace(/\/+$/, '') : ''
    const out = new Map<string, FileEntry>()
    for (const key of (await files()).keys()) {
      const path = toPath(key)
      if (parent && !path.startsWith(`${parent}/`)) continue
      const rest = path.slice(parent.length + 1).split('/')
      const name = rest[0] as string
      const own = `${parent}/${name}`
      const isFolder = rest.length > 1
      if (!out.has(own))
        out.set(own, {
          path: own,
          name,
          parentPath: parent || null,
          isFolder,
          hasChildren: isFolder,
        })
    }
    return [...out.values()].sort(
      (a, b) =>
        Number(b.isFolder) - Number(a.isFolder) ||
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    )
  }
  return {
    async children(parentPath) {
      return entriesUnder(parentPath)
    },
    async entry(path) {
      const parent = folderOf(path)
      return (await entriesUnder(parent)).find((e) => e.path === `/${path.replace(/^\/+/, '')}`)
    },
    async read(path) {
      const content = (await files()).get(keyOf(path))
      if (content === undefined) return undefined
      const at = `/${path.replace(/^\/+/, '')}`
      return { path: at, name: at.split('/').pop() as string, parentPath: folderOf(at), content }
    },
    async create(parentPath, name, content) {
      if (options.readOnly) return refusedRead
      if (inMainOnly(`${parentPath ?? ''}/${name}`)) return refusedMainOnly
      const stored = nameOf(name)
      if (stored === 'InvalidName' || stored === 'InvalidFileExtension')
        return { ok: false, status: stored }
      const path = `${parentPath ? parentPath.replace(/\/+$/, '') : ''}/${stored}`
      // Story 654: a file is kept only in one place inside the workspace's area.
      if (!isPlainKey(keyOf(path))) return { ok: false, status: 'InvalidName' }
      if ((await files()).has(keyOf(path))) return { ok: false, status: 'AlreadyExists' }
      const refused = checked(content)
      if (refused) return refused
      await store.write(workspaceId, keyOf(path), content, 'additive')
      return { ok: true, path }
    },
    async update(path, content) {
      if (options.readOnly) return refusedRead
      if (inMainOnly(path)) return refusedMainOnly
      if (!isPlainKey(keyOf(path)) || !(await files()).has(keyOf(path)))
        return { ok: false, status: 'NotFound' }
      const refused = checked(content)
      if (refused) return refused
      await store.write(workspaceId, keyOf(path), content, 'none')
      return { ok: true, path: `/${path.replace(/^\/+/, '')}` }
    },
    async rename(path, name) {
      if (options.readOnly) return refusedRead
      if (
        inMainOnly(path) ||
        inMainOnly(`${folderOf(`/${path.replace(/^\/+/, '')}`) ?? ''}/${name}`)
      )
        return refusedMainOnly
      const all = await files()
      const content = all.get(keyOf(path))
      if (content === undefined) return { ok: false, status: 'NotFound' }
      const stored = nameOf(name)
      if (stored === 'InvalidName' || stored === 'InvalidFileExtension')
        return { ok: false, status: stored }
      const target = `${folderOf(`/${path.replace(/^\/+/, '')}`) ?? ''}/${stored}`
      if (!isPlainKey(keyOf(target))) return { ok: false, status: 'InvalidName' }
      if (target !== `/${path.replace(/^\/+/, '')}` && all.has(keyOf(target)))
        return { ok: false, status: 'AlreadyExists' }
      await store.write(workspaceId, keyOf(target), content, 'breaking')
      await store.write(workspaceId, keyOf(path), null, 'breaking')
      return { ok: true, path: target }
    },
    async delete(path) {
      if (options.readOnly) return refusedRead
      if (inMainOnly(path)) return refusedMainOnly
      if (!(await files()).has(keyOf(path))) return { ok: false, status: 'NotFound' }
      await store.write(workspaceId, keyOf(path), null, 'breaking')
      return { ok: true, path: `/${path.replace(/^\/+/, '')}` }
    },
    async createFolder() {
      return { ok: false, status: 'ReadOnly' }
    },
    async deleteFolder() {
      return { ok: false, status: 'ReadOnly' }
    },
  }
}
