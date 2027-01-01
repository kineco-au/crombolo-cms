/**
 * Story 938: the site pairs and sequences begin from, made once for each process and copied for
 * each of them, so that none sees what another left.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { connect, type Db, type DialectName, NodeRepository } from '@crombolo/data'
import { encodePng, installBundleContent, revertImport, VERSION } from '@crombolo/server'
import { exportBundle, writeBundle, writeBundlePackage } from '@crombolo/transfer'
import { someone } from './content-site.ts'
import { BACKOFFICE, V1 } from './harness.ts'
import type { Item, ItemKind, State } from './operation-rules.ts'
import type { Done } from './operations.ts'
import {
  ACCEPT,
  type ContentKind,
  type OperationsSite,
  operationsSite,
  type SavedSite,
  WORKSPACES,
} from './workspace-operations.ts'

export const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

export type Tree = 'pages' | 'media' | 'library'
export const TREES: readonly Tree[] = ['pages', 'media', 'library']
const KIND: Record<Tree, 'document' | 'media' | 'folder'> = {
  pages: 'document',
  media: 'media',
  library: 'folder',
}

/** What stands on the site, by name; each is called what it is. */
export type Name =
  | 'above'
  | 'item'
  | 'below'
  | 'target'
  | 'spare'
  | 'within'
  | 'theirs'
  | 'deep'
  | 'before'
type Keys = Readonly<Record<Name, string>>

/** What an import brings, parents first. */
export interface Brought {
  key: string
  name: string
  /** Null for what goes where the import does. */
  parent: string | null
}

export const CONFIG = {
  deliveryApi: { enabled: true, publicAccess: true },
  // One site takes another's changes (story 1043).
  remote: {
    enabled: true,
    environment: 'production',
    protected: false,
    approvals: false,
    maxUploadBytes: 16 * 1024 ** 2,
    access: 'all' as const,
  },
}

export type SequenceSite = OperationsSite & {
  tree: Tree
  keys: Keys
  labels: Map<string, string>
  label(key: string, says: string): void
  /** The other workspace, with work of its own. */
  other: string
  workspaces: string
  bringBack: string
  /** What the workspace being worked in made. */
  madeThere: Set<string>
  /** What was binned or deleted there by itself, so that undoing what it was in leaves it so. */
  removedThere: Set<string>
  /** What it made in something it then deleted, by that. */
  wentThere: Map<string, readonly string[]>
  /** The place of each it put in order. */
  sortedThere: Map<string, number>
  /** What was moved in the workspace: it goes last where it goes, whatever Main does with it since. */
  movedThere: Set<string>
  /** What was set to go live there. */
  liveThere: Set<string>
  /** What was taken down there by itself. */
  downThere: Set<string>
  /** What was moved out of the bin there: it and what is below it are drafts. */
  outOfBinThere: Set<string>
  /** What each thing in the bin was in. */
  binnedFrom: Map<string, string | null>
  /** Its place among the others there. */
  binnedAt: Map<string, number>
  /** What was deleted from the bin, as it was then. */
  goneAs: Map<string, Item>
  /** What was asked of it to make what it begins with. */
  beganWith: readonly Written[]
  /** The Library folder a workspace's import goes into, once it is published. */
  staged?: string
  brings(kind: ItemKind): readonly Brought[]
  importInto(kind: ItemKind, key: string, workspace?: string): Promise<Done>
}

/** A write a site took in Main, to be asked of another. */
export interface Written {
  method: string
  path: string
  body?: BodyInit | null
  /** The key of what it made. */
  made?: string
}

/** Each write a site takes in Main from here on; empty it to begin again. */
export function writesOf(s: OperationsSite): Written[] {
  const out: Written[] = []
  const { call } = s.h
  s.h.call = async (path, init = {}) => {
    const answer = await call(path, init)
    const method = (init.method ?? 'GET').toUpperCase()
    if (method === 'GET' || !answer.ok || new Headers(init.headers).has('crombolo-workspace'))
      return answer
    // What is done to a change that waits is no write to Main, and a second site has no such change.
    if (path.startsWith(`${WORKSPACES}/`)) return answer
    // Asking for an undo makes such a change; one done at once is in a change it takes.
    if (/\/changes\/[^/]+\/revert$/.test(path)) return answer
    const made = answer.headers.get('umb-generated-resource')
    out.push({
      method,
      path,
      ...(init.body === undefined ? {} : { body: init.body }),
      ...(made ? { made: decodeURIComponent(made) } : {}),
    })
    return answer
  }
  return out
}

const live = async (s: OperationsSite, kind: 'document' | 'element', key: string) => {
  await s.ok('PUT', `/${kind}/${key}/publish`, { publishSchedules: [{ culture: null }] })
}
const folder = async (s: OperationsSite, name: string, parent: string | null) => {
  const key = crypto.randomUUID()
  await s.ok('POST', '/element/folder', { id: key, name, parent: parent ? { id: parent } : null })
  return key
}
const PNG = encodePng({ width: 2, height: 2, data: new Uint8Array(16).fill(9) })
export const picture = async (
  s: OperationsSite,
  name: string,
  parent: string | null,
  workspace?: string,
) => {
  const temporaryFileId = crypto.randomUUID()
  const form = new FormData()
  form.set('Id', temporaryFileId)
  form.set('File', new File([PNG as Uint8Array<ArrayBuffer>], `${name}.png`))
  const sent = await s.h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
  if (sent.status !== 201) throw new Error(`The file was answered ${sent.status}.`)
  const value = { src: '', temporaryFileId, crops: [], focalPoint: null }
  return s.keyOf(
    await s.ok(
      'POST',
      '/media',
      {
        mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
        parent: parent ? { id: parent } : null,
        values: [{ alias: 'umbracoFile', culture: null, segment: null, value }],
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    ),
  )
}

/** Each change is closed, so that what is done next is a change of its own. */
export const closeChanges = (s: OperationsSite) =>
  s.db.exec('UPDATE content_transfer_run SET closed_at = started_at WHERE closed_at IS NULL')

/**
 * Above holds Before, Item and After. Item holds Below, with Deep in it, and one in each standing
 * an item has: live, taken down, and for members only.
 */
export async function fill(s: OperationsSite, tree: Tree) {
  const labels = new Map<string, string>()
  const kind = KIND[tree]
  const put = async (name: string, parent: string | null, isLive = true) => {
    let key: string
    if (tree === 'pages') {
      key = await s.make('document', name, parent)
      if (isLive) await live(s, 'document', key)
    } else if (tree === 'media') key = await s.make('media', name, parent)
    else key = await folder(s, name, parent)
    labels.set(key, name)
    return key
  }
  /** A Library item, or a page, or a picture: what a folder holds. */
  const leaf = async (name: string, parent: string) => {
    if (tree === 'media') {
      const key = await picture(s, name, parent)
      labels.set(key, name)
      return key
    }
    if (tree === 'pages') return put(name, parent)
    const key = await s.make('element', name, parent)
    await live(s, 'element', key)
    labels.set(key, name)
    return key
  }
  const signIn = tree === 'pages' ? await put('Sign in', null) : undefined
  const theirs = await put('Theirs', null)
  const target = await put('Target', null)
  const within = await put('Within', target)
  const spare = await put('Spare', null)
  const above = await put('Above', null)
  const before = await put('Before', above)
  const item = await put('Item', above)
  await put('After', above)
  const below = await put('Below', item)
  const deep = await leaf('Deep', below)
  if (tree !== 'media') {
    const of = tree === 'pages' ? 'document' : 'element'
    await leaf('Newer', item)
    await leaf('Never', item)
    const down = await leaf('Down', item)
    await s.ok('PUT', `/${of}/${down}/unpublish`, { cultures: null })
  } else await leaf('Picture', item)
  if (signIn) {
    const members = await put('Members', item)
    await s.ok('POST', '/member-group', { name: 'Friends' })
    await s.ok('POST', `/document/${members}/public-access`, {
      memberUserNames: [],
      memberGroupNames: ['Friends'],
      loginDocument: { id: signIn },
      errorDocument: { id: signIn },
    })
  }
  const other = await s.opened('Other')
  if (tree === 'library') {
    const own = await s.make('element', 'Theirs made', theirs, other)
    labels.set(own, 'what the other workspace made')
  } else {
    await s.change(kind as ContentKind, theirs, 'Theirs changed', other)
    const own = await s.make(kind as ContentKind, 'Theirs made', theirs, other)
    labels.set(own, 'what the other workspace made')
  }
  await closeChanges(s)
  return {
    keys: { above, item, below, target, spare, within, theirs, deep, before },
    labels,
    other,
  }
}

/** A package holding one item with another in it, of keys the site hasn't got. */
async function packaged(tree: Tree) {
  const s = await operationsSite({ config: CONFIG })
  try {
    const kind = KIND[tree]
    const top =
      tree === 'library'
        ? await folder(s, 'Imported', null)
        : await s.make(kind as ContentKind, 'Imported', null)
    const of = tree === 'library' ? 'element' : (kind as ContentKind)
    const under = await s.make(of, 'Imported under it', top)
    const node = await new NodeRepository(s.db).byKey(top)
    const { set } = await exportBundle(s.db, {
      roots: [node as never],
      asGiven: [top],
      descendants: true,
      snapshot: 'drafts',
      blueprints: false,
      withBlobs: false,
      siteName: 'source',
      nodeId: 'source',
    })
    const dir = mkdtempSync(join(tmpdir(), 'crombolo-imported-'))
    for (const file of writeBundlePackage(writeBundle(set, undefined, []), {
      name: '@acme/imported',
      version: '1.0.0',
      id: 'acme-imported',
      label: 'Imported',
      peerRange: `^${VERSION}`,
      bundleType: 'site',
      private: true,
    })) {
      const path = join(dir, file.path)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, file.bytes ?? (file.text as string))
    }
    return {
      bundle: dir,
      brought: [
        { key: top, name: 'Imported', parent: null },
        { key: under, name: 'Imported under it', parent: top },
      ],
    }
  } finally {
    await s.close()
  }
}

/**
 * Copies this run's own database, which Postgres does only while nobody else is in it: sessions
 * that earlier test files left open there are ended first, and again if one comes back.
 */
async function copiedFromRun(
  run: string,
  to: string,
  admin: (statement: string) => Promise<void>,
): Promise<void> {
  const own = Bun.env.CROMBOLO_TEST_RUN
  if (!own || !run.replace(/(_start_\w+)?$/, '').endsWith(`_${own}`))
    throw new Error(`${run} is not this run's own database, so nobody is put out of it.`)
  for (let tries = 1; ; tries++) {
    await admin(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${run}' AND pid <> pg_backend_pid()`,
    )
    try {
      return await admin(`CREATE DATABASE "${to}" TEMPLATE "${run}"`)
    } catch (error) {
      if (tries === 5 || !/accessed by other users/.test(String(error))) throw error
    }
  }
}

/** The databases on Postgres of the sites begun from a start, which go as each is closed. */
const copies = new WeakMap<Db, string>()

/** The database as it stands, and how a copy of it is opened. */
async function kept(s: OperationsSite, dir: string): Promise<() => Promise<typeof s.db>> {
  if (s.db.dialect.name === 'sqlite') {
    const file = join(dir, 'start.sqlite')
    // What the last write set going may be in a transaction still.
    for (let tries = 1; ; tries++)
      try {
        await s.db.exec(`VACUUM INTO '${file}'`)
        break
      } catch (error) {
        if (tries === 50 || !/within a transaction/.test(String(error))) throw error
        await Bun.sleep(20)
      }
    const image = new Uint8Array(readFileSync(file))
    return () => connect({ dialect: 'sqlite', file: ':memory:', image })
  }
  const base = new URL(Bun.env.CROMBOLO_POSTGRES_URL as string)
  const start = `${base.pathname.slice(1)}_start_${crypto.randomUUID().slice(0, 8)}`
  const { SQL } = await import('bun')
  const admin = async (statement: string) => {
    const other = new URL(base)
    other.pathname = '/postgres'
    const sql = new SQL({ url: other.toString(), max: 1 })
    try {
      await sql.unsafe(statement)
    } finally {
      await sql.close()
    }
  }
  const copy = copies.get(s.db)
  if (!copy) await s.h.db.close()
  await copiedFromRun(copy ?? base.pathname.slice(1), start, admin)
  return async () => {
    const name = `${start}_${crypto.randomUUID().slice(0, 8)}`
    await admin(`CREATE DATABASE "${name}" TEMPLATE "${start}"`)
    const url = new URL(base)
    url.pathname = `/${name}`
    const db = await connect({ dialect: 'postgres', url: url.toString() })
    const close = db.close.bind(db)
    db.close = async () => {
      await close()
      await admin(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
    }
    copies.set(db, name)
    return db
  }
}

interface Begun<T> {
  saved: SavedSite
  more: T
}
const starts = new Map<string, Promise<Begun<unknown>>>()

/** A site made once for each process, by name, then saved; `make` leaves it open. */
export function savedStart<T>(
  name: string,
  make: () => Promise<{ s: OperationsSite; more: T }>,
): Promise<Begun<T>> {
  const made =
    starts.get(name) ??
    (async () => {
      const { s, more } = await make()
      const dir = mkdtempSync(join(tmpdir(), 'crombolo-start-'))
      process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
      const cookie = s.h.cookie()
      const openDatabase = await kept(s, dir)
      const site = join(dir, 'site')
      cpSync(s.root, site, { recursive: true })
      await s.h.db.close()
      rmSync(s.root, { recursive: true, force: true })
      return { saved: { dir: site, cookie, openDatabase }, more }
    })()
  starts.set(name, made)
  return made as Promise<Begun<T>>
}

export const startOf = (tree: Tree, dialect?: DialectName) =>
  savedStart(dialect ? `${tree} on ${dialect}` : tree, async () => {
    const { bundle, brought } = await packaged(tree)
    process.on('exit', () => rmSync(bundle, { recursive: true, force: true }))
    const s = await operationsSite({
      config: CONFIG,
      ...(dialect ? { dialect } : {}),
    })
    const writes = writesOf(s)
    const filled = await fill(s, tree)
    return { s, more: { ...filled, bundle, brought, writes: [...writes] } }
  })

export async function sequenceSite(
  tree: Tree,
  more: Record<string, unknown> = {},
  dialect?: DialectName,
): Promise<SequenceSite> {
  const { saved, more: start } = await startOf(tree, dialect)
  const s = await operationsSite({
    from: saved,
    config: { ...CONFIG, ...more },
    ...(dialect ? { dialect } : {}),
  })
  const labels = new Map([
    ...start.labels,
    ...start.brought.map(({ key, name }) => [key, name] as const),
  ])
  const administrator = async () => {
    const { id } = await s.read<{ id: string }>('/user/current')
    return { ...someone({ id }), isAdmin: true }
  }
  const site: SequenceSite = {
    ...s,
    tree,
    keys: start.keys,
    labels,
    label: (key, says) => void labels.set(key, says),
    other: start.other,
    workspaces: WORKSPACES,
    bringBack: `${BACKOFFICE}/crombolo/api/publishing/bring-back`,
    madeThere: new Set(),
    removedThere: new Set(),
    wentThere: new Map(),
    sortedThere: new Map(),
    movedThere: new Set(),
    liveThere: new Set(),
    downThere: new Set(),
    outOfBinThere: new Set(),
    binnedFrom: new Map(),
    binnedAt: new Map(),
    goneAs: new Map(),
    beganWith: start.writes,
    brings: () => start.brought,
    async importInto(kind, key, workspace) {
      const { db, config } = s.h.server
      const result = await installBundleContent(db, config, {
        bundle: start.bundle,
        under: key,
        backupTaken: true,
        by: 'Administrator',
        mayOpen: async () => true,
        stage: s.h.server.importStaging.stager(
          await administrator(),
          workspace ? { editable: true } : {},
        ),
      }).catch((error: Error) => {
        // What it goes into is gone: the command says so and stops.
        if (!/no node with that key here|isn’t here\./.test(error.message)) throw error
        return error.message
      })
      if (typeof result === 'string')
        return { answer: Response.json({ message: result }, { status: 409 }) }
      s.h.server.cache.invalidate()
      const staged = result.staged?.workspace?.key
      if (staged && workspace && kind === 'folder') site.staged = key
      const said = [
        ...result.problems,
        ...result.check.outstanding.map((f) => f.message),
        ...result.publishFailures.map((f) => JSON.stringify(f)),
        ...(result.notes ?? []),
      ]
      // With nothing said it is all here already, so there was nothing to do.
      const done = staged !== undefined || said.length === 0
      if (staged && !workspace) {
        // Of Main it makes a change that waits (story 1119), which is published at once.
        const answer = await waitingPublished(s, staged)
        if (!answer.ok) await (await s.send('DELETE', `${WORKSPACES}/${staged}`)).text()
        return { answer, ...(answer.ok ? { made: start.brought[0]?.key } : {}) }
      }
      return {
        answer: Response.json(
          { message: said.join(' '), ...(staged ? { workspace: staged } : {}) },
          { status: done ? 200 : 409 },
        ),
        ...(done ? { made: start.brought[0]?.key } : {}),
      }
    },
  }
  return site
}

/** The changes recorded, newest first. */
export const changesOf = async (s: OperationsSite) =>
  (await s.read<{ items: Array<{ id: string }> }>(`${CHANGES}?skip=0&take=50`)).items.map(
    (i) => i.id,
  )

/** The change an undo made, which waits to be published; undefined for one done at once, or refused. */
export async function waitingUndo(undone: Response): Promise<string | undefined> {
  if (!undone.ok) return undefined
  return ((await undone.clone().json()) as { change?: { key: string } }).change?.key
}

/**
 * Publishes a change that waits, going ahead with all it asks about. Where it and Main changed the
 * same thing, its own side is kept on it (story 1333).
 */
export async function waitingPublished(s: OperationsSite, change: string): Promise<Response> {
  const at = `${WORKSPACES}/${change}`
  type Asked = {
    findings: Array<{ id: string }>
    conflicts: Array<{ key: string; field: string }>
    toAccept?: Array<{ accept: string }>
  }
  const view = async () => (await (await s.send('GET', `${at}/publish`)).json()) as Asked
  let plan = await view()
  for (const { key, field } of plan.conflicts)
    await (
      await s.send('POST', `${at}/conflicts`, { page: key, answers: { [field]: 'mine' } })
    ).text()
  if (plan.conflicts.length > 0) plan = await view()
  const accept = [
    ...ACCEPT,
    ...plan.findings.map((f) => f.id),
    ...(plan.toAccept ?? []).map((a) => a.accept),
  ]
  return s.send('POST', `${at}/publish`, { accept })
}

/** Discards a workspace, as whoever opened it would once its work is refused. */
export const discarded = async (s: OperationsSite, workspace: string): Promise<void> =>
  void (await (await s.send('DELETE', `${WORKSPACES}/${workspace}`)).text())

/** Does it in a workspace of its own and publishes that, as one person's work; refused, nothing is left. */
export async function publishedAtOnce(
  s: OperationsSite,
  does: (workspace: string) => Promise<Done>,
): Promise<Done> {
  const workspace = await s.opened(`At once ${crypto.randomUUID().slice(0, 8)}`)
  const done = await does(workspace)
  const live = done.answer.ok ? await waitingPublished(s, workspace) : undefined
  if (live?.ok) return done
  await discarded(s, workspace)
  return live ? { answer: live } : done
}

/** Takes a page of Main down or brings it back in one step: a change with no workspace, published (story 1148). */
export async function publishedForPage(
  s: OperationsSite,
  action: 'unpublish' | 'bring-back',
  page: string,
): Promise<Response> {
  const answer = await s.send('POST', `${BACKOFFICE}/crombolo/api/publishing/${action}`, {
    page,
    asChange: true,
  })
  if (!answer.ok) return answer
  const { change, reasons = [] } = (await answer.json()) as {
    change?: { key: string }
    reasons?: string[]
  }
  if (!change) return Response.json({ message: reasons.join(' ') }, { status: 409 })
  const live = await waitingPublished(s, change.key)
  if (!live.ok) await discarded(s, change.key)
  return live
}

/** Asks to undo a change of Main's, which makes a change that waits (story 1119). */
export const reverted = (s: OperationsSite, change: string): Promise<Response> =>
  s.send('POST', `${CHANGES}/${change}/revert`, {})

/** Undoes an import of a site's first content at once, as `crombolo site revert` does. */
export async function importReverted(s: OperationsSite, change: string): Promise<Response> {
  const { config } = s.h.server
  const { nodeId, backOfficePath } = config
  // A file changed since stays, as whoever undoes it may answer.
  const done = await revertImport(
    s.db,
    config,
    change,
    { nodeId, backOfficePath, mayOpen: 'everyone' },
    { changedFiles: 'skip' },
  )
  if (!done.runId)
    return Response.json(
      { message: done.check.findings.map((f) => f.message).join(' ') },
      { status: 409 },
    )
  s.h.server.cache.invalidate()
  return Response.json({
    notBack: [],
    left: done.asDrafts,
    drafts: [],
  })
}

/** What an item is in, kept for when it is restored. */
export function noteBinned(s: SequenceSite, before: State, after: State): void {
  for (const [key, item] of before) if (item.binned && !after.has(key)) s.goneAs.set(key, item)
  for (const [key, item] of after) {
    const was = before.get(key)
    if (item.binned && item.parent === null && was && !(was.binned && was.parent === null)) {
      s.binnedFrom.set(key, was.parent)
      s.binnedAt.set(key, was.at)
    } else if (!item.binned) {
      s.binnedFrom.delete(key)
      s.binnedAt.delete(key)
    }
  }
}
