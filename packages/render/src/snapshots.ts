/**
 * Content-addressed snapshots of the views tree.
 *
 * A view is a module, and `import()` caches modules in the runtime keyed on the
 * resolved path. There is no eviction, a query string does not bust it on Bun,
 * and the graph beneath a re-imported file stays pinned on every runtime. So a
 * template edited under a running node keeps rendering as it did at first
 * import, and no cache this codebase owns can change that.
 *
 * Only a new path is read fresh. A structure-preserving copy of the whole tree
 * at a new path therefore re-resolves the whole graph — which is why the unit of
 * versioning is the tree and not the file: `homePage.tsx` can be byte-identical
 * while the layout it imports has changed.
 *
 *   alias  →  <cacheDir>/<hash>/<alias>.tsx
 *
 * `sourceDir` stays the truth, for the template editor, `listComponents` and
 * `views check`. A snapshot is only ever an import target.
 */
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { quotedPath } from '@crombolo/core'

export interface SnapshotLimits {
  /** How long a stat gate's answer is trusted before another render re-checks. */
  gateTtlMs: number
  /** How long after an announced write a node keeps checking eagerly. */
  eagerWindowMs: number
  /** The floor between eager checks, so eagerness is frequent rather than per render. */
  eagerGateMs: number
  /** The floor between swaps; a burst of writes collapses to the latest tree. */
  minSwapIntervalMs: number
  /** Distinct generations this process will load before it freezes. */
  maxGenerations: number
  /** Previous generations left on disk, for an instant return to one. */
  keep: number
  maxFiles: number
  maxBytes: number
}

/** The least time between two looks nothing asked for, where `eagerGateMs` is less. */
const MIN_LOOK_MS = 100

export const SNAPSHOT_LIMITS: SnapshotLimits = {
  gateTtlMs: 5_000,
  eagerWindowMs: 20_000,
  eagerGateMs: 500,
  minSwapIntervalMs: 10_000,
  // At ~88 KB of registry per generation on a small tree, a budget of 250 is
  // about 22 MB — enough that nobody reaches it by working, low enough that a
  // runaway writer is bounded. A bigger tree leaks proportionally more.
  maxGenerations: 250,
  keep: 3,
  maxFiles: 2_000,
  maxBytes: 20 * 1024 * 1024,
}

/** Generations left on disk by a process beside a running site, whose own is among the newest. */
const KEPT_BESIDE = 20

/**
 * Development wants to see an edit at once and does not need the burst floor.
 *
 * It evicts nothing at runtime: deleting a file `bun --watch` has imported
 * restarts the process, which is the very thing a snapshot exists to avoid.
 * `prepare` clears the lot at boot instead.
 */
export const DEVELOPMENT_LIMITS: Partial<SnapshotLimits> = {
  gateTtlMs: 500,
  eagerGateMs: 0,
  minSwapIntervalMs: 0,
  keep: Number.POSITIVE_INFINITY,
}

export interface SnapshotStatus {
  /** The generation being rendered, or undefined before the first is taken. */
  hash: string | undefined
  /** Distinct generations loaded by this process. */
  generations: number
  /** The budget is spent: the current generation keeps serving, new ones are refused. */
  frozen: boolean
  /** Why the last snapshot was refused, if one was. */
  refused: string | undefined
}

export interface SnapshotOptions {
  /** Where the views really live; read, never imported. */
  sourceDir: string
  /** Where snapshots are written. Must be outside `sourceDir`. */
  cacheDir: string
  /** Where the views are on the site, when `sourceDir` is a copy of them such as a workspace's. */
  componentsDir?: string
  limits?: Partial<SnapshotLimits>
  /** Reported once per distinct problem, not per render. */
  onProblem?: (message: string) => void
  /**
   * A generation came into use, with the one it replaced. Undefined on the first,
   * which is every boot and not an event worth reporting.
   */
  onSwap?: (hash: string, previous: string | undefined) => void
  /**
   * What a file is written as instead of its own bytes, or undefined for those:
   * a `'use client'` module becomes its island stub (story 209). The hash still
   * covers the source, and the source is kept under `.islands/src/`.
   */
  transform?: (key: string, bytes: Uint8Array) => SnapshotTransform | undefined
  /**
   * A generation is in place and about to be rendered: its browser code is
   * built here, from the files the transform rewrote. A failure is reported,
   * and the generation still serves.
   */
  beforeSwap?: (generation: { dir: string; hash: string; transformed: string[] }) => Promise<void>
  /**
   * What stops a generation from serving, read from it in place: its server
   * actions (story 644) and routes (story 767). With any, it is not swapped in, the
   * current one keeps serving, and each is reported. Asked again of one returned to.
   */
  check?: (generation: { dir: string; hash: string }) => Promise<string[]>
  now?: () => number
  /**
   * Whether an unchanged file is hard-linked from the current generation, or copied
   * from it. Linking is the faster on Linux and the slower on macOS (story 528).
   */
  link?: boolean
  /**
   * Whether a site may be running from the same `cacheDir`, as beside a command run in its
   * folder: what is there may be what it serves, so a start clears nothing and more is kept.
   */
  beside?: boolean
}

/**
 * What a file is written as: an island's stub, its source kept for the browser
 * build; or a deferred part's stub, its source written beside it under
 * `beside`, where the stub imports it (story 263).
 */
export type SnapshotTransform = Uint8Array | { bytes: Uint8Array; beside: string }

/** Beside a generation's views: the client sources and their built browser code. */
export const ISLANDS_DIR = '.islands'

interface FileEntry {
  /** Path relative to the source root, `/`-separated so a hash is portable. */
  key: string
  absolute: string
  size: number
  mtimeMs: number
  /** What a trial reads in place of the file's own bytes. */
  bytes?: Uint8Array
}

/**
 * A file of the current generation, as it was read (story 528): what a later one
 * links in place of reading it again, while its size and mtime are unchanged.
 */
interface Taken {
  size: number
  mtimeMs: number
  /** The hash of its bytes. */
  hash: string
  /** Where it and what its transform wrote sit in a generation, `/`-separated. */
  outputs: string[]
  /** Its transform made it an island's stub, so the islands build takes it. */
  client: boolean
}

const PARTIAL = '.partial-'

/** What a filesystem that will not hard-link answers: the views are copied instead. */
const NO_LINKS = new Set(['EXDEV', 'EPERM', 'ENOTSUP', 'EOPNOTSUPP'])

/** `/`-separated, whatever the host platform writes. */
const toKey = (path: string) => path.split(sep).join('/')

function walk(dir: string, root = dir, out: FileEntry[] = []): FileEntry[] {
  // Sorted, so two nodes reading the same tree hash it the same way.
  for (const name of readdirSync(dir).sort()) {
    const absolute = join(dir, name)
    const stats = statSync(absolute)
    if (stats.isDirectory()) walk(absolute, root, out)
    else
      out.push({
        key: toKey(relative(root, absolute)),
        absolute,
        size: stats.size,
        mtimeMs: stats.mtimeMs,
      })
  }
  return out
}

/** The order `walk` lists files in: each folder's names sorted, a folder among its files. */
function inWalkOrder(a: string, b: string): number {
  const [left, right] = [a.split('/'), b.split('/')]
  for (let at = 0; ; at++) {
    const [one, other] = [left[at], right[at]]
    if (one === other && one !== undefined) continue
    if (one === undefined || other === undefined) return left.length - right.length
    return one < other ? -1 : 1
  }
}

export class ViewSnapshots {
  #sourceDir: string
  #componentsDir: string
  #cacheDir: string
  #limits: SnapshotLimits
  #onProblem: (message: string) => void
  #onSwap: (hash: string, previous: string | undefined) => void
  #transform: SnapshotOptions['transform']
  #beforeSwap: SnapshotOptions['beforeSwap']
  #accept: SnapshotOptions['check']
  #now: () => number

  #current: { hash: string; dir: string } | undefined
  /** The current generation's files, kept in memory only: a start reads every file. */
  #taken: Map<string, Taken> | undefined
  /** Unchanged files are copied rather than linked: chosen, or the filesystem will not link. */
  #copy: boolean
  #beside: boolean
  /** Every hash this process has imported from: returning to one costs nothing. */
  #loaded = new Set<string>()
  #gateHash: string | undefined
  #gateAt = 0
  #swappedAt = 0
  #eagerUntil = 0
  #announced: string | undefined
  #checking: Promise<void> | undefined
  #looking: Promise<void> | undefined
  #forceNext = false
  #frozen = false
  #refused: string | undefined
  #reported = new Set<string>()

  constructor(options: SnapshotOptions) {
    this.#sourceDir = options.sourceDir
    this.#componentsDir = options.componentsDir ?? options.sourceDir
    this.#cacheDir = options.cacheDir
    this.#beside = options.beside === true
    this.#limits = { ...SNAPSHOT_LIMITS, ...options.limits }
    if (this.#beside) this.#limits.keep = Math.max(this.#limits.keep, KEPT_BESIDE)
    this.#onProblem = options.onProblem ?? (() => {})
    this.#onSwap = options.onSwap ?? (() => {})
    this.#transform = options.transform
    this.#beforeSwap = options.beforeSwap
    this.#accept = options.check
    this.#now = options.now ?? Date.now
    this.#copy = !(options.link ?? process.platform === 'linux')
    if (!relative(this.#sourceDir, this.#cacheDir).startsWith('..')) {
      throw new Error(
        `The views cache directory must sit outside the views directory; ${this.#cacheDir} is inside ${this.#sourceDir}.`,
      )
    }
  }

  /** Each distinct problem once: a render path must not fill the log. */
  #problem(message: string): void {
    this.#refused = message
    if (this.#reported.has(message)) return
    this.#reported.add(message)
    this.#onProblem(message)
  }

  /** Where generations are written; the renderer maps paths out of it for people. */
  get cacheDir(): string {
    return this.#cacheDir
  }

  status(): SnapshotStatus {
    return {
      hash: this.#current?.hash,
      generations: this.#loaded.size,
      frozen: this.#frozen,
      refused: this.#refused,
    }
  }

  /**
   * Clears what a previous process left and takes the first generation, so no
   * request pays for it and a crashed partial copy is never imported.
   */
  async prepare(): Promise<void> {
    mkdirSync(this.#cacheDir, { recursive: true })
    // Everything, not just the partials: a generation a previous process
    // imported is not in this one's registry, so keeping it buys nothing and a
    // fresh boot is the only safe moment to delete what `--watch` is watching.
    if (!this.#beside)
      for (const name of readdirSync(this.#cacheDir))
        rmSync(join(this.#cacheDir, name), { recursive: true, force: true })
    await this.#check()
    await this.settle()
  }

  /**
   * The directory to import from.
   *
   * Synchronous and cheap: it answers from the current generation and, when the
   * gate has gone stale, starts a check in the background. A render never waits
   * for one, and concurrent renders share the single check in flight.
   */
  directory(): string | undefined {
    const now = this.#now()
    // Eager means often, not every render: a stat walk is a ListObjects call on
    // a mounted bucket, and a render must not pay for one.
    const eager = now < this.#eagerUntil && now - this.#gateAt >= this.#limits.eagerGateMs
    const due = eager || now - this.#gateAt >= this.#limits.gateTtlMs
    if (due && !this.#checking) {
      this.#checking = this.#check()
        .catch((error: unknown) => {
          this.#problem(`Could not refresh the views snapshot: ${String(error)}`)
        })
        .finally(() => {
          this.#checking = undefined
        })
    }
    return this.#current?.dir
  }

  /**
   * Another node says a template was written.
   *
   * The hash is a hint for when to stop looking, never what to render: this node
   * always snapshots the bytes it reads, so it converges on whatever the tree
   * actually is even when the hash it was handed is already superseded. If it is
   * never reached, the window closing ends the eagerness.
   */
  announce(hash?: string): void {
    this.#announced = hash
    this.#eagerUntil = this.#now() + this.#limits.eagerWindowMs
    this.#gateAt = 0
    // A deliberate write, relayed from the node that made it. The floor exists
    // to absorb a flapping sync, which is by definition unannounced; applying it
    // here would make an editor's save take the floor's length to reach the
    // renderers even though somebody asked for it.
    this.#forceNext = true
  }

  /**
   * Looks now rather than when a page is next asked for, so the first visitor
   * after an announcement finds what it was about; and again until the hash
   * announced is reached or the window closes.
   */
  look(): void {
    this.#looking ??= this.#lookUntilReached().finally(() => {
      this.#looking = undefined
    })
  }

  async #lookUntilReached(): Promise<void> {
    for (;;) {
      await this.settle()
      this.directory()
      await this.settle()
      // Zero when something was announced since that look.
      if (this.#gateAt === 0) continue
      const reached = this.#announced === undefined || this.#announced === this.#current?.hash
      if (reached || this.#now() >= this.#eagerUntil) return
      await new Promise<void>((resolve) => {
        setTimeout(resolve, Math.max(this.#limits.eagerGateMs, MIN_LOOK_MS)).unref()
      })
    }
  }

  /**
   * A template was written *here*: take the snapshot now and report its hash.
   *
   * The coalescing floor is skipped, for two reasons. An editor must see their
   * own save rather than the previous template for the next ten seconds; and the
   * floor exists to absorb a flapping sync, which is by definition something no
   * node announced. A runaway announced writer is bounded by the generation
   * budget instead, which is what the budget is for.
   */
  async refresh(): Promise<string | undefined> {
    await this.settle()
    this.#checking = this.#check(true).finally(() => {
      this.#checking = undefined
    })
    await this.#checking
    return this.#current?.hash
  }

  /**
   * The tree as it would be with these files changed, by key, null for one gone: written as a
   * generation and handed to `look`, and never served. Taken once the files are written, it is
   * the same generation, so nothing `look` imported is imported twice.
   */
  async trial<T>(
    changes: ReadonlyMap<string, string | null>,
    look: (generation: { dir: string; hash: string }) => Promise<T>,
  ): Promise<T> {
    await this.settle()
    const run = this.#try(changes, look)
    this.#checking = run
      .then(
        () => {},
        () => {},
      )
      .finally(() => {
        this.#checking = undefined
      })
    return run
  }

  async #try<T>(
    changes: ReadonlyMap<string, string | null>,
    look: (generation: { dir: string; hash: string }) => Promise<T>,
  ): Promise<T> {
    const files = existsSync(this.#sourceDir)
      ? walk(this.#sourceDir).filter((file) => !changes.has(file.key))
      : []
    for (const [key, text] of changes)
      if (text !== null) {
        const bytes = new TextEncoder().encode(text)
        const absolute = join(this.#sourceDir, ...key.split('/'))
        files.push({ key, absolute, size: bytes.length, mtimeMs: 0, bytes })
      }
    files.sort((a, b) => inWalkOrder(a.key, b.key))
    const partial = this.#partial()
    try {
      mkdirSync(partial, { recursive: true })
      const { hash } = await this.#write(files, partial)
      const dir = join(this.#cacheDir, hash)
      if (!existsSync(dir)) renameSync(partial, dir)
      return await look({ dir, hash })
    } finally {
      rmSync(partial, { recursive: true, force: true })
    }
  }

  /** Waits for any check in flight; tests and `prepare` want the settled state. */
  async settle(): Promise<void> {
    while (this.#checking) await this.#checking
  }

  async #check(force = false): Promise<void> {
    const now = this.#now()
    this.#gateAt = now
    if (!existsSync(this.#sourceDir)) return

    const files = walk(this.#sourceDir)
    const gate = createHash('sha256')
    for (const file of files) gate.update(`${file.key}\0${file.size}\0${file.mtimeMs}\n`)
    const gateHash = gate.digest('hex')

    // Nothing the filesystem can see has moved.
    if (gateHash === this.#gateHash && this.#current) {
      if (this.#announced !== undefined && this.#announced === this.#current.hash)
        this.#eagerUntil = 0
      return
    }

    // A burst of unannounced changes collapses into one generation. The first
    // snapshot is never delayed, or a boot would serve nothing, and an announced
    // write is not a burst — see `refresh`.
    const forced = force || this.#forceNext
    this.#forceNext = false
    if (!forced && this.#current && now - this.#swappedAt < this.#limits.minSwapIntervalMs) return

    if (files.length > this.#limits.maxFiles) {
      this.#problem(
        `The views tree has ${files.length} files, over the ${this.#limits.maxFiles} a snapshot allows; the current views keep serving.`,
      )
      return
    }
    const bytes = files.reduce((total, file) => total + file.size, 0)
    if (bytes > this.#limits.maxBytes) {
      this.#problem(
        `The views tree is ${Math.round(bytes / 1024)} KB, over the ${Math.round(this.#limits.maxBytes / 1024)} KB a snapshot allows; the current views keep serving.`,
      )
      return
    }

    this.#gateHash = gateHash
    await this.#materialise(files)
  }

  /**
   * Copies the tree once, hashing what it holds.
   *
   * One pass, so the name always describes the content: hashing first and
   * copying second could name a directory after bytes it does not hold. The
   * copy lands in a partial directory and is renamed into place, so no render
   * can import a half-written tree.
   *
   * A file whose size and mtime are as the current generation took them is not
   * read again: it and what its transform wrote are hard-linked from that
   * generation, which never changes once in place (story 528). The name is a hash
   * of each file's key and the hash of its bytes, so it is the same whichever
   * files were read.
   */
  async #materialise(files: FileEntry[]): Promise<void> {
    const partial = this.#partial()
    try {
      const { hash, taken, transformed } = await this.#write(files, partial)

      // A deploy writing twenty files is not atomic, so a snapshot can catch a
      // half-synced tree. If anything moved while copying, leave it for the next
      // check rather than publish a generation nobody asked for.
      const after = walk(this.#sourceDir)
      if (!sameTree(files, after)) return

      // Already rendering this exact tree: the copy was wasted but harmless, and
      // what was read stands for the files touched without a change.
      if (hash === this.#current?.hash) {
        this.#taken = taken
        return
      }

      if (!this.#loaded.has(hash) && this.#loaded.size >= this.#limits.maxGenerations) {
        this.#frozen = true
        this.#problem(
          `This node has loaded ${this.#loaded.size} view generations, its limit. The views it is serving keep serving and newer ones are refused; restart the node to pick them up.`,
        )
        return
      }

      const dir = join(this.#cacheDir, hash)
      if (existsSync(dir)) rmSync(partial, { recursive: true, force: true })
      else renameSync(partial, dir)
      if (this.#accept) {
        const problems = await this.#accept({ dir, hash }).catch((error: unknown) => [
          String(error),
        ])
        if (problems.length > 0) {
          this.#problem(
            `${this.#current ? 'These views were not taken; the ones before keep serving' : 'These views cannot serve'}:\n- ${problems.join('\n- ')}`,
          )
          return
        }
      }
      if (this.#beforeSwap)
        await this.#beforeSwap({ dir, hash, transformed }).catch((error: unknown) =>
          this.#problem(`Could not build the islands for these views: ${String(error)}`),
        )

      const previous = this.#current?.hash
      this.#current = { hash, dir }
      this.#taken = taken
      this.#loaded.add(hash)
      this.#swappedAt = this.#now()
      this.#refused = undefined
      if (this.#announced === hash) this.#eagerUntil = 0
      this.#onSwap(hash, previous)
      this.#evict(hash)
    } finally {
      rmSync(partial, { recursive: true, force: true })
    }
  }

  #partial(): string {
    return join(this.#cacheDir, `${PARTIAL}${crypto.randomUUID().slice(0, 8)}`)
  }

  /** The tree as `partial` holds it, with the hash of what it holds. */
  async #write(files: FileEntry[], partial: string) {
    const hasher = createHash('sha256')
    const transformed: string[] = []
    const taken = new Map<string, Taken>()
    const from =
      this.#current && this.#taken ? { dir: this.#current.dir, taken: this.#taken } : undefined
    const made = new Set<string>()
    const at = (key: string) => {
      const target = join(partial, ...key.split('/'))
      const folder = dirname(target)
      if (!made.has(folder)) {
        mkdirSync(folder, { recursive: true })
        made.add(folder)
      }
      return target
    }
    mkdirSync(partial, { recursive: true })
    for (const file of files) {
      const known = from?.taken.get(file.key)
      if (
        from &&
        known &&
        !file.bytes &&
        known.size === file.size &&
        known.mtimeMs === file.mtimeMs &&
        this.#placeFrom(from.dir, known.outputs, at)
      ) {
        hasher.update(`${file.key}\0${known.hash}\n`)
        if (known.client) transformed.push(file.key)
        taken.set(file.key, known)
        continue
      }
      const bytes = file.bytes ?? (await Bun.file(file.absolute).bytes())
      const hash = createHash('sha256').update(bytes).digest('hex')
      hasher.update(`${file.key}\0${hash}\n`)
      const target = at(file.key)
      const written = this.#transform?.(file.key, bytes)
      const entry: Taken = {
        size: file.size,
        mtimeMs: file.mtimeMs,
        hash,
        outputs: [file.key],
        client: false,
      }
      taken.set(file.key, entry)
      if (written && !(written instanceof Uint8Array)) {
        writeFileSync(at(written.beside), withTypesOutside(file.key, bytes, this.#componentsDir))
        writeFileSync(target, written.bytes)
        entry.outputs.push(written.beside)
        continue
      }
      if (written) {
        transformed.push(file.key)
        const kept = `${ISLANDS_DIR}/src/${file.key}`
        writeFileSync(at(kept), bytes)
        entry.outputs.push(kept)
        entry.client = true
      }
      writeFileSync(target, written ?? withTypesOutside(file.key, bytes, this.#componentsDir))
    }
    return { hash: hasher.digest('hex').slice(0, 16), taken, transformed }
  }

  /**
   * A file's outputs linked from a generation into the partial one, or copied where
   * a link cannot be made. False where neither can, so the file is read afresh.
   */
  #placeFrom(dir: string, outputs: string[], at: (key: string) => string): boolean {
    const placed: string[] = []
    for (const output of outputs) {
      const source = join(dir, ...output.split('/'))
      const target = at(output)
      if (this.#place(source, target)) {
        placed.push(target)
        continue
      }
      // A link left behind would be written through when the file is read afresh,
      // changing the generation it came from.
      for (const done of placed) rmSync(done, { force: true })
      return false
    }
    return true
  }

  #place(source: string, target: string): boolean {
    try {
      if (this.#copy) copyFileSync(source, target)
      else linkSync(source, target)
      return true
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (this.#copy || !code || !NO_LINKS.has(code)) return false
      this.#copy = true
      this.#onProblem(
        `The views cache cannot hard-link files (${code}), so each new generation copies them.`,
      )
    }
    try {
      copyFileSync(source, target)
      return true
    } catch {
      return false
    }
  }

  /**
   * Drops the oldest generations on disk, newest kept.
   *
   * Deleting one is safe even while its modules are loaded — a module lives in
   * the registry, not on disk — and a return to that hash re-creates the path,
   * which `import()` answers from the registry without reading anything.
   */
  #evict(current: string): void {
    if (!Number.isFinite(this.#limits.keep)) return
    const generations = readdirSync(this.#cacheDir)
      .filter((name) => name !== current && !name.startsWith(PARTIAL))
      .map((name) => ({ name, at: statSync(join(this.#cacheDir, name)).mtimeMs }))
      .sort((a, b) => b.at - a.at)
    for (const stale of generations.slice(this.#limits.keep))
      rmSync(join(this.#cacheDir, stale.name), { recursive: true, force: true })
  }
}

const CODE = /\.[jt]sx?$/
const TYPE_IMPORT = /(\bfrom\s*|\bimport\s*)(['"])(\.\.\/(?:(?!\2)[^\n])+\.type(?:\.ts)?)\2/g

/**
 * A module with each type it imports from outside the components, as a member type is, named by
 * where its file is on the site (story 743): a snapshot has only the components.
 */
function withTypesOutside(key: string, bytes: Uint8Array, componentsDir: string): Uint8Array {
  if (!CODE.test(key)) return bytes
  const source = Buffer.from(bytes).toString('utf8')
  const root = resolve(componentsDir)
  const moved = source.replace(TYPE_IMPORT, (whole, from: string, quote: string, spec: string) => {
    const file = resolve(root, dirname(key), spec)
    return relative(root, file).startsWith('..')
      ? `${from}${quotedPath(file.split(sep).join('/'), quote)}`
      : whole
  })
  return moved === source ? bytes : Buffer.from(moved)
}

function sameTree(before: FileEntry[], after: FileEntry[]): boolean {
  if (before.length !== after.length) return false
  return before.every((file, index) => {
    const other = after[index] as FileEntry
    return file.key === other.key && file.size === other.size && file.mtimeMs === other.mtimeMs
  })
}
