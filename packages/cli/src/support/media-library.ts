/**
 * The media library from the command line (story 355): list, find and show
 * items, change them, make folders, and say who may see them, on this site's
 * database through the core the remote protocol uses, or, with --profile, on a
 * hosted site through those routes. Changes go through the media operations as
 * the person signed in, and are audited as them.
 */
import { basename } from 'node:path'
import type { Refusal } from '@crombolo/content'
import type { RollbackPlan } from '@crombolo/core'
import { type Db, SETTINGS_MEDIA_ACCESS_FILE } from '@crombolo/data'
import {
  bootstrapDatabase,
  type Compared,
  compareMedia,
  FILE_NAME_HEADER,
  type FocalPoint,
  type FoldersMade,
  findMedia,
  listMedia,
  type MediaAccessChange,
  type MediaAccessView,
  MediaFileStore,
  type MediaHistory,
  type MediaItem,
  MediaLibraryError,
  type MediaPage,
  type MediaQuery,
  type MediaStorage,
  type MediaUpdated,
  makeFolders,
  mediaAccess,
  mediaHistory,
  mediaLanguage,
  mediaNode,
  mediaStorage,
  mediaStoreFor,
  type ReferencePage,
  runInWorkspace,
  setMediaAccess,
  showMedia,
  siteMediaOperations,
  updateMedia,
} from '@crombolo/server'
import { MEDIA_LANGUAGES } from '@crombolo/transfer'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { type HostedSite, hostedOrHere, type ProfileFlagValues } from '../profiles/choose.ts'
import { commandActor as actingAs, approvalHint } from './acting.ts'
import { laterPlace, type PlaceOptions } from './hosted-workspace.ts'
import { workspaceHere, workspaceUnopened } from './in-workspace.ts'
import { type KindFlags, settingWhere } from './kinds.ts'
import { connectSite, needEnvironment } from './remote.ts'
import { siteConfig } from './site.ts'

export type { MediaAccessView, MediaHistory, MediaItem, MediaPage, MediaUpdated, ReferencePage }

/** What `media update` asks for: a new file by its path here. */
export interface MediaEdit {
  culture?: string
  remove?: boolean
  set?: ReadonlyArray<readonly [string, string]>
  name?: string
  alt?: string
  focal?: FocalPoint
  file?: string
}

export interface MediaSite {
  hosted: boolean
  list(query: MediaQuery): Promise<MediaPage>
  find(query: MediaQuery & { name: string }): Promise<MediaPage>
  show(
    ref: string,
    references: boolean,
    paging?: { skip?: number; take?: number; culture?: string | undefined },
  ): Promise<MediaItem>
  update(ref: string, edit: MediaEdit, dryRun: boolean): Promise<MediaUpdated>
  folders(path: string): Promise<FoldersMade>
  access(ref: string): Promise<MediaAccessView>
  setAccess(ref: string, change: MediaAccessChange): Promise<MediaAccessView>
  /** Story 846: an item's versions, each with its files. */
  history(ref: string, culture?: string): Promise<MediaHistory>
  compare(key: string, from: string, to?: string, culture?: string): Promise<Compared>
  plan(key: string, version: string, cultures: readonly string[]): Promise<RollbackPlan>
  rollback(key: string, version: string, cultures: readonly string[]): Promise<void>
  /** The files a version shows that the site still has, and whether each goes with it. */
  versionFiles(key: string, version: string): Promise<VersionFiles>
  /** Deletes one earlier version for good, saying which files went. */
  deleteVersion(key: string, version: string): Promise<string[]>
  storage(): Promise<MediaStorage>
}

export type VersionFiles = Array<{ src: string; goes: boolean }>

/** What each part needs of a hosted site, in the words its refusal uses. */
const CAPABILITIES = {
  'media-library': 'list, show and change its media',
  'media-access': 'show and set who may see its media',
  'media-history': 'show and roll back the history of its media',
} as const

export const refusal = (error: MediaLibraryError): CliError =>
  new CliError(
    error.kind === 'forbidden' || error.kind === 'covered' ? 'refused' : error.kind,
    error.message,
    error.hint ? { hint: error.hint } : undefined,
  )

const refusedAs = (result: Refusal): CliError =>
  new CliError(
    result.kind === 'notFound' ? 'not_found' : 'refused',
    result.kind === 'needsApproval' ? approvalHint(result.reason) : result.reason,
  )

/** The one version `previous` or its key names. Pure. */
export function pickMediaVersion(
  history: MediaHistory,
  ref: string,
): MediaHistory['versions'][number] {
  const { versions } = history
  const wanted = ref.trim().toLowerCase()
  const now = versions.findIndex((v) => v.draft)
  const found = wanted === 'previous' ? versions[now + 1] : versions.find((v) => v.id === wanted)
  if (found) return found
  throw new CliError(
    'not_found',
    wanted === 'previous'
      ? `"${history.page.name}" has no version before its current one.`
      : `"${history.page.name}" has no version ${ref}.`,
    { hint: '`crombolo media history <item>` lists its versions.' },
  )
}

/** A file to send, read from its path here; refused when there is none. */
async function fileAt(path: string): Promise<File> {
  const file = Bun.file(path)
  if (!(await file.exists())) throw new CliError('not_found', `There is no file at ${path}.`)
  return new File([await file.bytes()], basename(path))
}

/** A language of this site, as it codes it, or none asked for. */
export async function languageOf(db: Db, culture: string | undefined): Promise<string | null> {
  try {
    return await mediaLanguage(db, culture)
  } catch (error) {
    throw error instanceof MediaLibraryError ? refusal(error) : error
  }
}

/** Runs `work` on the site chosen: this one, a folder profile's, or a hosted one. */
export async function withMediaLibrary<T>(
  flags: ProfileFlagValues & KindFlags & { 'dry-run'?: boolean },
  needs: keyof typeof CAPABILITIES,
  work: (site: MediaSite) => Promise<T>,
  { reading = false }: { reading?: boolean } = {},
): Promise<T> {
  const dryRun = flags['dry-run'] === true
  const hosted = hostedOrHere(flags)
  try {
    if (hosted) {
      return await work(await hostedMedia(hosted, needs, flags.workspace, { reading, dryRun }))
    }
    const config = await siteConfig()
    const { db } = await bootstrapDatabase(config)
    // Story 684: a workflow naming media holds its changes in Main; --workspace makes them there.
    const commandActor = () =>
      actingAs({
        withoutApproval: flags['without-approval'],
        ...(flags.reason !== undefined ? { reason: flags.reason } : {}),
      })
    const placeOf = async (options: { reading?: boolean } = {}) =>
      flags.workspace === undefined
        ? undefined
        : dryRun && !options.reading
          ? (await workspaceUnopened(db, config, flags.workspace)).workspace
          : workspaceHere(db, config, flags.workspace, options)
    const files = async () => new MediaFileStore(await mediaStoreFor(config))
    const writer = async (options: { reading?: boolean } = {}) => {
      const workspace = await placeOf(options)
      return {
        db,
        media: await siteMediaOperations(db, config, { workspace }),
        files: await files(),
        workspace,
      }
    }
    const access = { db, nodeId: `cli:${config.nodeId}` }
    try {
      return await work({
        hosted: false,
        list: async (query) =>
          listMedia(db, commandActor(), query, (await placeOf({ reading: true }))?.id),
        find: async (query) =>
          findMedia(db, commandActor(), query, (await placeOf({ reading: true }))?.id),
        show: async (ref, references, paging) =>
          showMedia(db, commandActor(), ref, {
            references,
            ...paging,
            workspace: await placeOf({ reading: true }),
          }),
        update: async (ref, edit, dryRun) =>
          updateMedia(
            await writer(),
            commandActor(),
            ref,
            {
              ...(edit.culture ? { culture: edit.culture } : {}),
              ...(edit.remove ? { remove: true } : {}),
              ...(edit.set ? { set: edit.set } : {}),
              ...(edit.name !== undefined ? { name: edit.name } : {}),
              ...(edit.alt !== undefined ? { alt: edit.alt } : {}),
              ...(edit.focal ? { focal: edit.focal } : {}),
              ...(edit.file ? { file: await fileAt(edit.file) } : {}),
            },
            { dryRun },
          ),
        folders: async (path) => makeFolders(await writer(), commandActor(), path),
        access: async (ref) => {
          const workspace = await placeOf({ reading: true })
          const read = () => mediaAccess(access, commandActor(), ref)
          return workspace ? runInWorkspace(workspace, read) : read()
        },
        setAccess: async (ref, change) =>
          (
            await settingWhere(
              db,
              config,
              flags,
              { key: SETTINGS_MEDIA_ACCESS_FILE, name: ref },
              () => setMediaAccess(access, commandActor(), ref, change),
            )
          ).value,
        history: async (ref, culture) => {
          const workspace = await placeOf({ reading: true })
          const node = await mediaNode(db, commandActor(), ref, workspace?.id)
          const found = await mediaHistory(db, await files(), node.key, {
            workspace: workspace?.id,
            ...(culture ? { show: culture } : {}),
          })
          if (!found) throw new CliError('not_found', `"${ref}" is not a media item.`)
          return found
        },
        compare: async (key, from, to, culture) => {
          const workspace = await placeOf({ reading: true })
          const found = await compareMedia(
            db,
            await files(),
            key,
            from,
            to,
            culture ?? 'all',
            workspace?.id,
          )
          if (!found) throw new CliError('not_found', 'There is no such version.')
          return found
        },
        plan: async (key, version, cultures) => {
          const { media } = await writer({ reading: true })
          const planned = await media.rollbackPlan(commandActor(), key, version, scopeOf(cultures))
          if (!planned.ok) throw refusedAs(planned)
          return planned.plan
        },
        rollback: async (key, version, cultures) => {
          const { media } = await writer()
          const done = await media.rollback(commandActor(), key, version, scopeOf(cultures))
          if (!done.ok) throw refusedAs(done)
        },
        versionFiles: async (key, version) => {
          const { media } = await writer({ reading: true })
          const found = await media.versionFiles(key, version)
          if (!found) throw new CliError('not_found', 'There is no such version.')
          return found
        },
        deleteVersion: async (key, version) => {
          const { media } = await writer()
          const done = await media.deleteVersion(commandActor(), key, version)
          if (!done.ok) throw refusedAs(done)
          return done.removed
        },
        storage: async () => mediaStorage(db, await files()),
      })
    } finally {
      await db.close()
    }
  } catch (error) {
    throw error instanceof MediaLibraryError ? refusal(error) : error
  }
}

const scopeOf = (cultures: readonly string[]) => (cultures.length > 0 ? { cultures } : {})

async function hostedMedia(
  site: HostedSite,
  needs: keyof typeof CAPABILITIES,
  workspace: string | undefined,
  options: PlaceOptions,
): Promise<MediaSite> {
  const { discovery, client: connected, environment } = await connectSite(site)
  if (!discovery.capabilities?.includes(needs))
    throw new CliError('refused', `This site needs a newer crombolo to ${CAPABILITIES[needs]}.`, {
      hint: `${discovery.name} has to be upgraded first.`,
    })
  /** Asked of a site from before media in languages, it would change the one file there is. */
  const inLanguage = (culture: string | undefined) => {
    if (culture && !discovery.capabilities?.includes(MEDIA_LANGUAGES))
      throw new CliError('refused', 'This site needs a newer crombolo to hold media by language.', {
        hint: `${discovery.name} has to be upgraded first.`,
      })
  }
  const place = `environments/${needEnvironment(environment, discovery)}`
  const inIt = await laterPlace(
    discovery,
    (path, method, body) =>
      connected.json(`${place}/${path}`, {
        method,
        ...(body === undefined
          ? {}
          : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      }),
    workspace,
    options,
  )
  const client = {
    json: <T>(path: string, init: { method?: string; headers?: object; body?: BodyInit } = {}) =>
      connected.json<T>(path, { ...init, headers: { ...init.headers, ...inIt } }),
  }
  const env = `${place}/media-items`
  const item = (ref: string) => `${env}/${encodeURIComponent(ref)}`
  const send = <T>(path: string, method: string, body: unknown) =>
    client.json<T>(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const query = (asked: MediaQuery & { name?: string }) => {
    inLanguage(asked.culture)
    const out = new URLSearchParams()
    if (asked.culture) out.set('culture', asked.culture)
    if (asked.under) out.set('under', asked.under)
    if (asked.type) out.set('type', asked.type)
    if (asked.name !== undefined) out.set('name', asked.name)
    out.set('skip', String(asked.skip ?? 0))
    out.set('take', String(asked.take ?? 25))
    return out
  }
  return {
    hosted: true,
    list: (asked) => client.json(`${env}?${query(asked)}`),
    find: (asked) => client.json(`${env}?${query(asked)}`),
    async show(ref, references, paging = {}) {
      inLanguage(paging.culture)
      const asked = new URLSearchParams({
        ...(paging.culture ? { culture: paging.culture } : {}),
        ...(references
          ? {
              references: 'true',
              skip: String(paging.skip ?? 0),
              take: String(paging.take ?? 25),
            }
          : {}),
      }).toString()
      return client.json(`${item(ref)}${asked && `?${asked}`}`)
    },
    async update(ref, edit, dryRun) {
      const { file, culture, ...details } = edit
      inLanguage(culture)
      if (details.set?.length && !discovery.capabilities?.includes(MEDIA_LANGUAGES))
        throw new CliError('refused', 'This site needs a newer crombolo to take --set.', {
          hint: `${discovery.name} has to be upgraded first.`,
        })
      let updated: MediaUpdated | undefined
      if (Object.keys(details).length > 0)
        updated = await send<MediaUpdated>(item(ref), 'PATCH', {
          ...(culture ? { culture } : {}),
          ...(details.remove ? { remove: true } : {}),
          ...(details.set ? { set: Object.fromEntries(details.set) } : {}),
          ...(details.name !== undefined ? { name: details.name } : {}),
          ...(details.alt !== undefined ? { alt: details.alt } : {}),
          ...(details.focal ? { focal: `${details.focal.left},${details.focal.top}` } : {}),
          dryRun,
        })
      if (!file) return updated as MediaUpdated
      if (!(await Bun.file(file).exists()))
        throw new CliError('not_found', `There is no file at ${file}.`)
      const replaced = await client.json<MediaUpdated>(
        `${item(updated?.key ?? ref)}/file?${new URLSearchParams({
          ...(dryRun ? { dryRun: 'true' } : {}),
          ...(culture ? { culture } : {}),
        })}`,
        {
          method: 'PUT',
          headers: { [FILE_NAME_HEADER]: encodeURIComponent(basename(file)) },
          body: Bun.file(file),
        },
      )
      return updated
        ? { ...replaced, changed: [...new Set([...updated.changed, ...replaced.changed])] }
        : replaced
    },
    folders: (path) => send(`${env}/folders`, 'POST', { path }),
    access: (ref) => client.json(`${item(ref)}/access`),
    setAccess: (ref, change) => send(`${item(ref)}/access`, 'PUT', change),
    history: (ref, culture) =>
      client.json(
        `${item(ref)}/history${culture ? `?${new URLSearchParams({ show: culture })}` : ''}`,
      ),
    compare: (key, from, to, culture) =>
      client.json(
        `${item(key)}/compare?${new URLSearchParams({
          from,
          ...(to ? { to } : {}),
          ...(culture ? { show: culture } : {}),
        })}`,
      ),
    plan: (key, version, cultures) =>
      client.json(
        `${item(key)}/versions/${version}/plan?${new URLSearchParams(cultures.map((c) => ['culture', c]))}`,
      ),
    async rollback(key, version, cultures) {
      await send(`${item(key)}/versions/${version}/rollback`, 'POST', { cultures })
    },
    versionFiles: async (key, version) =>
      (await client.json<{ files: VersionFiles }>(`${item(key)}/versions/${version}`)).files,
    deleteVersion: async (key, version) =>
      (
        await client.json<{ removed: string[] }>(`${item(key)}/versions/${version}`, {
          method: 'DELETE',
        })
      ).removed,
    storage: () => client.json(`${place}/media-storage`),
  }
}

/** `--focal x,y`. */
export const focalFlag = Flags.string({
  summary: 'the point a crop keeps, each from 0 to 1',
  helpValue: '<x,y>',
})

export const cultureFlag = (summary: string) => Flags.string({ summary, helpValue: '<iso>' })

/** A size as people read it: 2.4 MB, 812 KB, 90 bytes. Pure. */
export function sizeWords(bytes: number | null): string {
  if (bytes === null) return ''
  if (bytes < 1024) return `${bytes} bytes`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`
}

/** "Showing 26–50 of 120", or nothing when there is one page. Pure. */
export function showingWords(skip: number, shown: number, total: number): string | undefined {
  if (shown === 0 || (skip === 0 && shown >= total)) return undefined
  return `Showing ${skip + 1}–${skip + shown} of ${total}`
}

/** One item of a list: what it is, its size and its place. Pure. */
export const mediaLine = (item: MediaPage['items'][number]): string =>
  `  ${(item.folder ? 'folder' : item.type).padEnd(14)} ${sizeWords(item.size).padEnd(10)} ${item.path}${item.languages?.length ? `  (${item.languages.join(', ')})` : ''}`

/** How many of what uses something are named: all but those the person may not open. Pure. */
export const namedOf = ({ total, hidden = 0 }: ReferencePage): number => total - hidden

/** What uses something, a line each. Pure. */
export function referenceLines(references: ReferencePage): string[] {
  const kind = {
    page: 'page',
    media: 'media',
    library: 'Library',
    member: 'member',
    other: 'other',
  }
  return references.items.map(
    (r) => `    ${kind[r.kind].padEnd(8)} ${r.path ?? r.name}${r.type ? `  (${r.type})` : ''}`,
  )
}

const listed = (parts: string[]) =>
  parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`

/** The parts of an item's permissions, a line each, as `media access show` gives them. Pure. */
export function accessLines(view: MediaAccessView): string[] {
  const { form, state } = view
  const readers = form.groups.filter((g) => g.read).map((g) => g.name)
  const writers = form.groups.filter((g) => g.write).map((g) => g.name)
  const see =
    form.read === 'public'
      ? 'anyone with the link'
      : form.read === 'private'
        ? 'only back-office users'
        : form.allMembers
          ? 'all signed-in members'
          : readers.length > 0
            ? listed(readers)
            : 'nobody chosen yet'
  const rule = state.own ?? state.inherited
  const members = form.members.length
  const lines = [
    `  who can see it     ${see}`,
    `  who can change it  ${form.write === 'custom' && writers.length > 0 ? listed(writers) : 'no members'}`,
    `  settings           ${form.inherit ? (state.inherited?.from ? `follows ${state.inherited.from.name}` : 'the defaults') : 'its own'}`,
  ]
  if (members > 0) lines.push(`  chosen members     ${members}`)
  if (rule && rule.memberTypes.length > 0)
    lines.push(
      `  member uploads     ${rule.memberTypes.join(', ')}${rule.memberMaxBytes ? `, up to ${sizeWords(rule.memberMaxBytes)}` : ''}`,
    )
  if (state.own?.newRead || state.own?.newWrite)
    lines.push(
      `  new files          ${[state.own.newRead && `seen by ${state.own.newRead}`, state.own.newWrite && `changed by ${state.own.newWrite}`].filter(Boolean).join(', ')}`,
    )
  return lines
}

export const listFields = [
  {
    name: 'items',
    type: 'array',
    items: {
      type: 'object',
      fields: [
        { name: 'key', type: 'string' },
        { name: 'name', type: 'string' },
        { name: 'path', type: 'string' },
        { name: 'type', type: 'string' },
        { name: 'folder', type: 'boolean' },
        { name: 'size', type: 'integer', nullable: true },
        {
          name: 'languages',
          type: 'array',
          items: { type: 'string' },
          description: 'the languages it is in; none where it is the same in every one',
        },
      ],
    },
  },
  { name: 'total', type: 'integer' },
] as const

export const referenceFields = {
  name: 'references',
  type: 'object',
  nullable: true,
  description: 'with --references: what uses it',
  fields: [
    { name: 'total', type: 'integer' },
    {
      name: 'items',
      type: 'array',
      items: {
        type: 'object',
        fields: [
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string' },
          { name: 'kind', type: 'string', enum: ['page', 'media', 'library', 'member', 'other'] },
          { name: 'path', type: 'string', nullable: true },
          { name: 'type', type: 'string', nullable: true },
        ],
      },
    },
  ],
} as const

export const accessFields = [
  { name: 'key', type: 'string' },
  { name: 'name', type: 'string' },
  { name: 'path', type: 'string' },
  { name: 'summary', type: 'string' },
  { name: 'form', type: 'object', description: 'the Permissions dialog’s form' },
  { name: 'state', type: 'object', description: 'everything the Permissions dialog reads' },
] as const
