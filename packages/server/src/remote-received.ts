/**
 * Story 548: the files this site received, for the working copy that names it as its live
 * site: files sent with form entries (kept in the media store, linked from the entry) and
 * media a member made here, newest first. GET only, capability `received-files`, for a
 * person, never CI: Form entries for an entry's files (and sensitive answers for a sensitive
 * field's), Media for media. Reading a file `for=library` records who copied it.
 * docs/remote-protocol.md, "What the live site received".
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { hasPathAccess, normaliseUuid, ObjectTypes } from '@crombolo/core'
import {
  currentAuditContext,
  type Db,
  type FormEntry,
  FormEntryRepository,
  MemberRepository,
  NodeRepository,
} from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import { type EntryForm, type EntryForms, formsWithEntries, heldBack } from './entry-forms.ts'
import { entryAccess } from './form-entries-api.ts'
import type { MediaFileStore } from './media-files.ts'
import { contentTypeFor } from './media-store.ts'
import type { RemoteContext } from './remote-context.ts'
import { publishedPaging } from './remote-published.ts'
import { type Params, read, routeTable } from './route-table.ts'

export const RECEIVED_FILES = 'received-files'

interface Problem {
  code: string
  title: string
  detail?: string
}

export interface ReceivedRouteOptions {
  db: Db
  /** The forms its entries may be of; absent where this site keeps no entries. */
  forms?(): Promise<EntryForms>
  files(): Promise<MediaFileStore>
  problem(status: number, body: Problem): Response
}

export type ReceivedFrom =
  | { kind: 'form'; form: { key: string; name: string }; entry: { id: string } }
  | { kind: 'member'; name: string }
  | { kind: 'extension'; name: string; member?: string }

export interface ReceivedFile {
  id: string
  name: string
  bytes: number
  mime: string
  at: string
  from: ReceivedFrom
  sensitive: boolean
  mediaKey?: string
  /** A media item's ancestors' keys, the top first, for the asking site's own rights. */
  chain?: string[]
}

/** Where a list draws from: `forms`, `media`, or both. */
export type ReceivedKind = 'forms' | 'media'

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const ENTRY_ID = new RegExp(`^e-(${UUID})-(\\d+)$`, 'i')
const MEDIA_ID = new RegExp(`^m-(${UUID})$`, 'i')

/** A received file's id: an entry's nth file, or a media item. Pure. */
export const entryFileId = (entryId: string, n: number) => `e-${entryId.toLowerCase()}-${n}`
export const mediaFileId = (key: string) => `m-${key.toLowerCase()}`

/** What an id names; undefined for anything else. Pure. */
export function parseReceivedId(
  id: string,
): { kind: 'entry'; entryId: string; n: number } | { kind: 'media'; key: string } | undefined {
  const entry = ENTRY_ID.exec(id)
  if (entry)
    return { kind: 'entry', entryId: (entry[1] as string).toLowerCase(), n: Number(entry[2]) }
  const media = MEDIA_ID.exec(id)
  return media ? { kind: 'media', key: normaliseUuid(media[1] as string) } : undefined
}

/** The extension a media item's Create entry names ("A member, through Gallery (…)"). Pure. */
export function extensionOfDetail(detail: string | null | undefined): string | undefined {
  return /^A member, through (.+) \([^)]*\)$/.exec(detail ?? '')?.[1]
}

/** The file name a stored address ends in. Pure. */
export const fileNameOf = (src: string) => {
  const last = src.split('/').pop() ?? ''
  try {
    return decodeURIComponent(last)
  } catch {
    return last
  }
}

/** One file an entry was sent with, before its size is read. */
interface EntryFile {
  id: string
  at: Date
  src: string
  form: EntryForm
  entry: FormEntry
  sensitive: boolean
}

/** Each file the entry holds, in its form's field order, numbered within the entry. Pure. */
export function entryFiles(form: EntryForm, entry: FormEntry): EntryFile[] {
  const out: EntryFile[] = []
  let n = 0
  for (const field of form.fields ?? []) {
    if (field.shows !== 'file') continue
    const value = entry.values.find((v) => v.fieldAlias.toLowerCase() === field.alias.toLowerCase())
    for (const src of value?.values ?? []) {
      if (!src.startsWith('/')) continue
      out.push({
        id: entryFileId(entry.id, n++),
        at: entry.createDate,
        src,
        form,
        entry,
        sensitive: value !== undefined && heldBack(form, value),
      })
    }
  }
  return out
}

interface MediaFile {
  id: string
  at: Date
  key: string
  name: string
  src: string
  path: string
  member: string | null
}

const PAGE = 1000

export function createReceivedRoutes(options: ReceivedRouteOptions) {
  const { db, problem } = options
  const nodes = new NodeRepository(db)

  /** What the person may list: entry files, media, both or neither. */
  function mayList(principal: Principal, url: URL) {
    const access = entryAccess(principal)
    return {
      forms: access.read && options.forms !== undefined,
      // The asking site may see less than its account may here, never more.
      sensitive: access.sensitive && url.searchParams.get('sensitive') !== 'false',
      media: hasSection(principal, 'media'),
    }
  }

  function refusal(principal: Principal, url: URL): Response | undefined {
    if (principal.ci)
      return problem(403, {
        code: 'needs-person',
        title: 'Received files need a person',
        detail: 'Sign in as yourself: CI cannot do this.',
      })
    const may = mayList(principal, url)
    if (!may.forms && !may.media)
      return problem(403, { code: 'forbidden', title: 'You may not see received files here' })
    return undefined
  }

  /** Every file sent with an entry of a form that has file fields, `form` alone if named. */
  async function allEntryFiles(formKey: string | null, sensitive: boolean): Promise<EntryFile[]> {
    const repo = new FormEntryRepository(db)
    const out: EntryFile[] = []
    const known = await options.forms?.()
    for (const form of known ? await formsWithEntries(known, repo) : []) {
      const { key } = form
      if (formKey && key.toLowerCase() !== formKey.toLowerCase()) continue
      if (!form.fields?.some((field) => field.shows === 'file')) continue
      for (let skip = 0; ; skip += PAGE) {
        const page = await repo.list({ formKey: key, skip, take: PAGE })
        for (const entry of page.items)
          out.push(...entryFiles(form, entry).filter((file) => sensitive || !file.sensitive))
        if (page.items.length < PAGE) break
      }
    }
    return out
  }

  const mediaRows = () =>
    db.q
      .selectFrom('node as n')
      .innerJoin('content as c', 'c.node_id', 'n.id')
      .select([
        'n.unique_id',
        'n.text',
        'n.create_date',
        'n.path',
        'c.file_url',
        'c.creator_member_key',
      ])
      .where('n.node_object_type', '=', ObjectTypes.Media)
      .where('n.trashed', '=', db.dialect.boolValue(false))
      .where('n.workspace_id', 'is', null)
      .where('c.creator_member_key', 'is not', null)
      .where('c.file_url', 'is not', null)

  const toMediaFile = (row: {
    unique_id: unknown
    text: unknown
    create_date: unknown
    path: unknown
    file_url: unknown
    creator_member_key: unknown
  }): MediaFile => {
    const key = normaliseUuid(String(row.unique_id))
    const at = row.create_date instanceof Date ? row.create_date : new Date(String(row.create_date))
    return {
      id: mediaFileId(key),
      at,
      key,
      name: String(row.text ?? ''),
      src: String(row.file_url),
      path: String(row.path),
      member: row.creator_member_key ? normaliseUuid(String(row.creator_member_key)) : null,
    }
  }

  /** The media a member made here, within the person's start nodes. */
  async function allMedia(principal: Principal): Promise<MediaFile[]> {
    const files = (await mediaRows().execute()).map(toMediaFile)
    if (principal.startNodes.media.root) return files
    const chains = await chainsOf(files)
    return files.filter((file) =>
      hasPathAccess(principal.startNodes.media, [...(chains.get(file.key) ?? []), file.key], false),
    )
  }

  /** Ancestors' keys of each, the top first, of media only. */
  async function chainsOf(files: readonly MediaFile[]): Promise<Map<string, string[]>> {
    const idsOf = (file: MediaFile) =>
      file.path
        .split(',')
        .map(Number)
        .filter((id) => id > 0)
    const all = [...new Set(files.flatMap(idsOf))]
    const byId = new Map((await nodes.byIds(all)).map((row) => [row.id, row]))
    return new Map(
      files.map((file) => [
        file.key,
        idsOf(file).flatMap((id) => {
          const row = byId.get(id)
          return row && row.objectType === ObjectTypes.Media && row.key !== file.key
            ? [row.key]
            : []
        }),
      ]),
    )
  }

  /** Member names by key, and the extension each item's Create entry names. */
  async function makers(files: readonly MediaFile[]) {
    const keys = [...new Set(files.flatMap((file) => (file.member ? [file.member] : [])))]
    const members = keys.length
      ? new Map(
          (await new MemberRepository(db).items(keys)).map((m) => [normaliseUuid(m.key), m.name]),
        )
      : new Map<string, string>()
    const created = files.length
      ? await db.q
          .selectFrom('audit_entry')
          .select(['entity_key', 'detail'])
          .where('entity_type', '=', 'Media')
          .where('action', '=', 'Create')
          .where(
            'entity_key',
            'in',
            files.map((file) => file.key),
          )
          .execute()
      : []
    const via = new Map<string, string>()
    for (const row of created) {
      const named = extensionOfDetail(row.detail ? String(row.detail) : null)
      if (named && row.entity_key) via.set(normaliseUuid(String(row.entity_key)), named)
    }
    return { members, via }
  }

  async function describeMedia(files: readonly MediaFile[]): Promise<ReceivedFile[]> {
    const [store, chains, made] = await Promise.all([
      options.files(),
      chainsOf(files),
      makers(files),
    ])
    return Promise.all(
      files.map(async (file) => {
        const stored = await store.open(file.src).catch(() => undefined)
        const member = file.member ? made.members.get(file.member) : undefined
        const extension = made.via.get(file.key)
        const from: ReceivedFrom = extension
          ? { kind: 'extension', name: extension, ...(member ? { member } : {}) }
          : { kind: 'member', name: member ?? 'A member' }
        return {
          id: file.id,
          name: file.name || fileNameOf(file.src),
          bytes: stored?.size ?? 0,
          mime: stored?.contentType ?? contentTypeFor(fileNameOf(file.src)),
          at: file.at.toISOString(),
          from,
          sensitive: false,
          mediaKey: file.key,
          chain: chains.get(file.key) ?? [],
        }
      }),
    )
  }

  async function describeEntries(files: readonly EntryFile[]): Promise<ReceivedFile[]> {
    const store = await options.files()
    return Promise.all(
      files.map(async (file) => {
        const stored = await store.open(file.src).catch(() => undefined)
        const name = fileNameOf(file.src)
        return {
          id: file.id,
          name,
          bytes: stored?.size ?? 0,
          mime: stored?.contentType ?? contentTypeFor(name),
          at: file.at.toISOString(),
          from: {
            kind: 'form' as const,
            form: { key: file.form.key, name: file.form.name },
            entry: { id: file.entry.id },
          },
          sensitive: file.sensitive,
        }
      }),
    )
  }

  type Found = { kind: 'entry'; file: EntryFile } | { kind: 'media'; file: MediaFile }

  const newestFirst = (a: Found, b: Found) =>
    b.file.at.getTime() - a.file.at.getTime() || (a.file.id < b.file.id ? -1 : 1)

  async function describe(found: readonly Found[]): Promise<ReceivedFile[]> {
    const entries = await describeEntries(
      found.flatMap((f) => (f.kind === 'entry' ? [f.file] : [])),
    )
    const media = await describeMedia(found.flatMap((f) => (f.kind === 'media' ? [f.file] : [])))
    const byId = new Map([...entries, ...media].map((file) => [file.id, file]))
    return found.flatMap((f) => {
      const shown = byId.get(f.file.id)
      return shown ? [shown] : []
    })
  }

  async function list({ url, principal }: RemoteContext): Promise<Response> {
    const refused = refusal(principal, url)
    if (refused) return refused
    const may = mayList(principal, url)
    const from = url.searchParams.get('from')
    const formKey = url.searchParams.get('form') || null
    const wantForms = may.forms && from !== 'media'
    const wantMedia = may.media && from !== 'forms' && !formKey
    const { skip, take } = publishedPaging(url)
    const found: Found[] = [
      ...(wantForms ? await allEntryFiles(formKey, may.sensitive) : []).map(
        (file): Found => ({ kind: 'entry', file }),
      ),
      ...(wantMedia ? await allMedia(principal) : []).map(
        (file): Found => ({ kind: 'media', file }),
      ),
    ].sort(newestFirst)
    return Response.json(
      { total: found.length, items: await describe(found.slice(skip, skip + take)) },
      { headers: { 'cache-control': 'no-store' } },
    )
  }

  const notFound = () =>
    problem(404, { code: 'not-found', title: 'There is no such received file here' })

  /** The file an id names, if the person may see it. */
  async function one(principal: Principal, url: URL, id: string): Promise<Found | undefined> {
    const named = parseReceivedId(id)
    if (!named) return undefined
    const may = mayList(principal, url)
    if (named.kind === 'media') {
      if (!may.media) return undefined
      const row = await mediaRows().where('n.unique_id', '=', named.key).executeTakeFirst()
      if (!row) return undefined
      const file = toMediaFile(row)
      const chain = (await chainsOf([file])).get(file.key) ?? []
      return hasPathAccess(principal.startNodes.media, [...chain, file.key], false)
        ? { kind: 'media', file }
        : undefined
    }
    if (!may.forms) return undefined
    const entry = await new FormEntryRepository(db).byId(named.entryId)
    if (!entry || entry.spam) return undefined
    const form = (await options.forms?.())?.of(entry)
    const file = form && entryFiles(form, entry).find((f) => f.id === id)
    if (!file || (file.sensitive && !may.sensitive)) return undefined
    return { kind: 'entry', file }
  }

  async function item({ url, principal }: RemoteContext, { id }: Params): Promise<Response> {
    const refused = refusal(principal, url)
    if (refused) return refused
    const found = await one(principal, url, (id ?? '').toLowerCase())
    if (!found) return notFound()
    const [shown] = await describe([found])
    return shown ? Response.json(shown, { headers: { 'cache-control': 'no-store' } }) : notFound()
  }

  async function file({ url, principal }: RemoteContext, { id }: Params): Promise<Response> {
    const refused = refusal(principal, url)
    if (refused) return refused
    const found = await one(principal, url, (id ?? '').toLowerCase())
    if (!found) return notFound()
    const store = await options.files()
    const source = await store.open(found.file.src)
    if (!source) return problem(404, { code: 'not-found', title: 'That file is not here' })
    const name = fileNameOf(found.file.src)
    if (url.searchParams.get('for') === 'library') await copied(principal, url, found, name)
    const body = source.localPath
      ? Bun.file(source.localPath)
      : source.stream
        ? await source.stream()
        : ((await source.bytes()) as Uint8Array<ArrayBuffer>)
    return new Response(body, {
      headers: {
        'content-type': source.contentType,
        'content-disposition': `attachment; filename="${name.replace(/["\\\r\n]/g, '')}"`,
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy': 'sandbox',
      },
    })
  }

  /** Who copied a file to their Media, from which site: "Jo on Staging added a file to their Media". */
  async function copied(principal: Principal, url: URL, found: Found, name: string) {
    const person =
      currentAuditContext()?.actingFor?.actor.name ??
      currentAuditContext()?.actingFor?.actor.id ??
      principal.name
    const site = url.searchParams.get('site')?.trim().slice(0, 100) || 'another site'
    const entry = found.kind === 'entry' ? found.file : undefined
    // A file's name is an answer: the audit is read without See sensitive answers, and outlives the entry.
    const said = entry ? (entry.sensitive ? 'a sensitive file' : 'a file') : name
    await recordAudit(db, {
      category: entry ? 'content' : 'media',
      action: 'Received file added to Media',
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: entry ? 'FormEntry' : 'Media',
      entityKey: entry ? entry.entry.id : (found.file as MediaFile).key,
      entityName: entry ? entry.form.name : name,
      detail: `${person} on ${site} added ${said} to their Media`,
    })
  }

  const routes = routeTable<RemoteContext>([
    read('received/files', list),
    read('received/files/:id', item),
    read('received/files/:id/file', file),
  ])

  return {
    /** The capability these routes add to discovery. */
    capabilities: [RECEIVED_FILES],
    routes,
  }
}
