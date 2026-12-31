/**
 * Story 831: the commands that change content, on the remote protocol. Each route asks for the
 * section its command does, reads what it was sent and hands it to the operation the command runs
 * in a site's own folder. docs/remote-protocol.md, "Changing content".
 */
import type { Principal } from '@crombolo/api-management/domain'
import { hasSection } from '@crombolo/api-management/domain'
import type { Actor } from '@crombolo/content'
import {
  type AppAlias,
  normaliseUuid,
  PROBLEM_TYPE,
  type ProblemDetails,
  problemResponse,
} from '@crombolo/core'
import { type AuditEntryInput, type Db, looksLikeKey, REPAIRS } from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import { openNamed } from './command-place.ts'
import { CommandRefusal, refusalResponse } from './command-refusal.ts'
import type { CromboloConfig } from './config.ts'
import * as commands from './content-commands/index.ts'
import type { NodeOperations } from './node-operations.ts'
import type { RemoteContext } from './remote-context.ts'
import { type Route, type RouteTable, read, routeTable, write } from './route-table.ts'
import { BIN_KINDS } from './undo.ts'

/** Offered by a site that opens a workspace for a command only where it says `new` (story 1120). */
export const WORKSPACE_NEW = 'workspace-new'

/** What a site offers these under, a group of commands each. */
export const CONTENT_CAPABILITIES = [
  'content-changes',
  'content-publish',
  'content-blocks',
  // Story 862: `culture` with `publish` publishes that language alone.
  'content-one-language',
  'content-menus',
  'content-blueprints',
  'content-check',
  // Story 940: `findings` beside `items`, and the repairs.
  'content-repair',
  'media-changes',
  'dictionary',
  'recycle-bin-empty',
  // Story 944: the kind `library`.
  'recycle-bin-empty-library',
  // Story 1120: a workspace is opened only for `new`.
  WORKSPACE_NEW,
  // Story 943: `permanently` deletes the files of media at once.
  'recycle-bin-permanently',
] as const

const NO_STORE = { 'cache-control': 'no-store' }

const problem = (status: number, code: string, title: string, detail?: string) =>
  problemResponse(
    {
      type: PROBLEM_TYPE,
      status,
      code,
      title,
      ...(detail ? { detail } : {}),
    } as ProblemDetails,
    NO_STORE,
  )

const answer = (value: unknown) => Response.json(value, { headers: NO_STORE })

const isBinKind = (kind: unknown) => BIN_KINDS.some((one) => one === kind)

/** The most pages or media one request names: a selection is made by a person. */
const MOST_ITEMS = 10_000

class TooLarge extends Error {}

/** A request's body, read no further than `most` bytes. */
async function bodyOf(request: Request, most: number): Promise<Asked> {
  const chunks: Uint8Array[] = []
  let size = 0
  if (Number(request.headers.get('content-length') ?? 0) > most) throw new TooLarge()
  const reader = request.body?.getReader()
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > most) {
      await reader.cancel()
      throw new TooLarge()
    }
    chunks.push(value)
  }
  let body: unknown
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    body = undefined
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    throw new CommandRefusal('usage', 'Send a JSON object.')
  return new Asked(body as Record<string, unknown>)
}

/** What a request asks, each part read as what it should be and refused as anything else. */
class Asked {
  constructor(readonly body: Record<string, unknown>) {}
  #part<T>(name: string, is: (value: unknown) => value is T, what: string): T | undefined {
    const value = this.body[name]
    if (value === undefined || value === null) return undefined
    if (!is(value)) throw new CommandRefusal('usage', `"${name}" is not ${what}.`)
    return value
  }
  #needed<T>(name: string, value: T | undefined): T {
    if (value === undefined) throw new CommandRefusal('usage', `"${name}" is missing.`)
    return value
  }
  maybe(name: string): string | undefined {
    return this.#part(name, (v): v is string => typeof v === 'string', 'text')
  }
  text(name: string): string {
    return this.#needed(name, this.maybe(name))
  }
  flag(name: string): boolean {
    return this.#part(name, (v): v is boolean => typeof v === 'boolean', 'true or false') === true
  }
  days(name: string): number | undefined {
    return this.#part(
      name,
      (v): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0,
      'a whole number of days',
    )
  }
  texts(name: string): string[] {
    return (
      this.#part(
        name,
        (v): v is string[] =>
          Array.isArray(v) && v.length <= MOST_ITEMS && v.every((one) => typeof one === 'string'),
        'a list of text',
      ) ?? []
    )
  }
  /** At least one. */
  some(name: string): string[] {
    const texts = this.texts(name)
    return this.#needed(name, texts.length > 0 ? texts : undefined)
  }
  sets(name = 'sets'): Array<[string, string]> {
    return (
      this.#part(
        name,
        (v): v is Array<[string, string]> =>
          Array.isArray(v) &&
          v.every(
            (one) =>
              Array.isArray(one) &&
              one.length === 2 &&
              one.every((part) => typeof part === 'string'),
          ),
        'a list of names and values',
      ) ?? []
    )
  }
  one<T extends string>(name: string, of: readonly T[]): T | undefined {
    return this.#part(name, (v): v is T => of.includes(v as T), `one of ${of.join(', ')}`)
  }
  /** Which bins, or which items of them. */
  kinds(name: string): commands.BinKind[] {
    const kinds = this.some(name)
    if (kinds.some((kind) => !isBinKind(kind)))
      throw new CommandRefusal('usage', `"${name}" is not a list of content, media and library.`)
    return kinds as commands.BinKind[]
  }
  items(name: string): Array<{ key: string; kind: commands.BinKind }> {
    const is = (v: unknown): v is { key: string; kind: commands.BinKind } => {
      const { key, kind } = (v ?? {}) as Record<string, unknown>
      return typeof key === 'string' && isBinKind(kind)
    }
    return this.#needed(
      name,
      this.#part(
        name,
        (v): v is Array<{ key: string; kind: commands.BinKind }> => Array.isArray(v) && v.every(is),
        'a list of keys and kinds',
      ),
    ).map(({ key, kind }) => ({ key, kind }))
  }
  /** Where a block or menu item goes. */
  place(): commands.BlockPlace & commands.MenuPlace {
    const given = this.#part(
      'place',
      (v): v is Record<string, unknown> => typeof v === 'object' && !Array.isArray(v),
      'a place',
    )
    const at = new Asked(given ?? {})
    const texts = { under: at.maybe('under'), before: at.maybe('before'), after: at.maybe('after') }
    return {
      ...Object.fromEntries(Object.entries(texts).filter(([, value]) => value !== undefined)),
      ...(at.flag('top') ? { top: true } : {}),
      ...(at.flag('first') ? { first: true } : {}),
      ...(at.flag('last') ? { last: true } : {}),
    }
  }
}

/** Left out where it was not given, as the command leaves it out. */
const given = <K extends string, V>(name: K, value: V | undefined) =>
  (value === undefined ? {} : { [name]: value }) as { [P in K]?: V }

const updated = (a: Asked): commands.UpdateContent => ({
  ref: a.text('ref'),
  sets: a.sets(),
  unset: a.texts('unset'),
  ...given('name', a.maybe('name')),
  ...given('culture', a.maybe('culture')),
  publish: a.flag('publish'),
  dryRun: a.flag('dryRun'),
})

const published = (publishing: boolean) => (asked: commands.ContentAsked, a: Asked) =>
  commands.publishContent(asked, {
    ref: a.text('ref'),
    publishing,
    descendants: a.flag('descendants'),
    cultures: a.texts('cultures'),
    ...given('at', a.maybe('at')),
    ...given('until', a.maybe('until')),
    dryRun: a.flag('dryRun'),
  })

const blocksOf = (a: Asked) => ({
  page: a.text('page'),
  property: a.text('property'),
  ...given('culture', a.maybe('culture')),
  publish: a.flag('publish'),
  dryRun: a.flag('dryRun'),
})

const menuOf = (menu: string, a: Asked) => ({
  menu,
  publish: a.flag('publish'),
  dryRun: a.flag('dryRun'),
})

type Audited = Pick<AuditEntryInput, 'category' | 'action' | 'entityType' | 'entityKey'>

export interface RemoteContentOptions {
  db: Db
  config: CromboloConfig
  /** Whom the other servers are told a change came from. */
  nodeId: string
  operations: NodeOperations
  actorOf(request: Request, principal: Principal, past: boolean): Actor
  clientAddress(request: Request): Partial<Pick<AuditEntryInput, 'ipAddress' | 'forwardedFor'>>
  /** The dictionary was changed here, so this server reads it again. */
  dictionaryChanged(): void
}

export interface RemoteContentHost {
  /** The routes, for a remote that says what it does not take. */
  routes(levelRefusal: () => Response | undefined): RouteTable<RemoteContext>
}

type Context = RemoteContext
type Params = Record<string, string>

export function createRemoteContent(options: RemoteContentOptions): RemoteContentHost {
  const { db, config, operations } = options

  /** Whoever asks, on this site: its own operations, and a workspace opened as theirs. */
  function askedBy(
    { request, principal }: Context,
    workspace: string | undefined,
    opens = false,
  ): commands.ContentAsked {
    const from = { source: 'request' as const, ...options.clientAddress(request) }
    return {
      person: principal,
      principal,
      actor: () => options.actorOf(request, principal, true),
      libraryActor: () => options.actorOf(request, principal, false),
      ...given('workspace', workspace),
      opens,
      hosted: true,
      withSite: (work) =>
        work({
          db,
          config,
          by: options.nodeId,
          openWorkspace: (name) =>
            openNamed(db, config, name, { key: principal.id, name: principal.name }, from),
          mayOpenWorkspace() {
            if (!hasSection(principal, 'site'))
              throw new CommandRefusal(
                'refused',
                'Workspaces are for people who look after content.',
              )
          },
          unopened: async (name) => operations.unopened(name),
          tried: async (w) => operations.tried(w),
          documents: async (w) => (w ? operations.documentsIn(w) : operations.documents),
          media: async (w) => (w ? operations.mediaIn(w) : operations.media),
          library: async (w) => (w ? operations.elementsIn(w) : operations.elements),
        }),
    }
  }

  const record = ({ request, principal }: Context, entry: Audited) =>
    recordAudit(db, {
      ...entry,
      userKey: principal.id,
      userName: principal.name,
      source: 'request',
      ...options.clientAddress(request),
    })

  const needsSection = (principal: Principal, sections: readonly AppAlias[]) =>
    sections.some((section) => hasSection(principal, section))
      ? undefined
      : problem(403, 'needs-section', "This needs a section your groups don't give you.")

  const saying = async (work: () => Promise<unknown>): Promise<Response> => {
    try {
      return answer(await work())
    } catch (error) {
      if (error instanceof CommandRefusal) return refusalResponse(error)
      if (error instanceof TooLarge)
        return problem(413, 'too-large', 'The request is larger than this site takes')
      throw error
    }
  }

  return {
    routes(levelRefusal) {
      const reads = (
        path: string,
        sections: readonly AppAlias[] | ((url: URL) => readonly AppAlias[]),
        work: (asked: commands.ContentAsked, params: Params, url: URL) => Promise<unknown>,
      ): Route<Context> =>
        read(
          path,
          async (context, params) =>
            needsSection(
              context.principal,
              typeof sections === 'function' ? sections(context.url) : sections,
            ) ??
            saying(() => {
              const asked = context.url.searchParams
              const place = askedBy(
                context,
                asked.get('workspace') ?? undefined,
                asked.get('new') === 'true',
              )
              return work(place, params, context.url)
            }),
        )

      const changes = (
        method: 'POST' | 'DELETE',
        path: string,
        sections: readonly AppAlias[],
        work: (
          asked: commands.ContentAsked,
          body: Asked,
          context: Context,
          params: Params,
        ) => Promise<unknown>,
      ): Route<Context> =>
        write(method, path, 'content', async (context, params) => {
          const { request, principal } = context
          const refused = levelRefusal()
          if (refused) return refused
          if (principal.ci)
            return problem(
              403,
              'needs-person',
              'Changing content needs a person',
              'Sign in as yourself: CI cannot do this.',
            )
          return (
            needsSection(principal, sections) ??
            saying(async () => {
              const body =
                method === 'DELETE'
                  ? new Asked({
                      ...Object.fromEntries(context.url.searchParams),
                      new: context.url.searchParams.get('new') === 'true',
                    })
                  : await bodyOf(request, config.maxRequestBodyBytes)
              return work(
                askedBy(context, body.maybe('workspace'), body.flag('new')),
                body,
                context,
                params,
              )
            })
          )
        })
      const post = (
        path: string,
        sections: readonly AppAlias[],
        work: Parameters<typeof changes>[3],
      ) => changes('POST', path, sections, work)

      const CONTENT = ['site', 'library'] as const
      const DICTIONARY = ['translation'] as const
      const BIN = ['site', 'media', 'library'] as const

      /** A dictionary change, recorded and seen by this server where it changed anything. */
      const dictionary = async <T extends { changed: boolean; key?: string }>(
        context: Context,
        action: string,
        work: Promise<T>,
      ): Promise<T> => {
        const done = await work
        if (!done.changed) return done
        options.dictionaryChanged()
        await record(context, {
          category: 'settings',
          action,
          entityType: 'DictionaryItem',
          entityKey: done.key ?? null,
        })
        return done
      }

      return routeTable<Context>([
        post('content-changes/new', CONTENT, (asked, a) =>
          commands.newContent(asked, {
            ...given('key', a.maybe('key')),
            path: a.text('path'),
            ...given('type', a.maybe('type')),
            ...given('blueprint', a.maybe('blueprint')),
            sets: a.sets(),
            ...given('culture', a.maybe('culture')),
            publish: a.flag('publish'),
            dryRun: a.flag('dryRun'),
          }),
        ),
        post('content-changes/update', CONTENT, (asked, a) =>
          commands.updateContent(asked, updated(a)),
        ),
        post('content-changes/plan-update', CONTENT, (asked, a) =>
          commands.plannedUpdate(asked, updated(a)),
        ),
        post('content-changes/copy', CONTENT, (asked, a) =>
          commands.copyContent(asked, {
            ...given('key', a.maybe('key')),
            ref: a.text('ref'),
            to: a.text('to'),
            descendants: a.flag('descendants'),
            dryRun: a.flag('dryRun'),
          }),
        ),
        post('content-changes/move', CONTENT, (asked, a) =>
          commands.moveContent(asked, {
            refs: a.some('refs'),
            to: a.text('to'),
            dryRun: a.flag('dryRun'),
          }),
        ),
        post('content-changes/delete', CONTENT, (asked, a) =>
          commands.deleteContent(asked, { refs: a.some('refs'), dryRun: a.flag('dryRun') }),
        ),
        post('content-changes/sort', ['site'], (asked, a) =>
          commands.sortContent(asked, {
            parent: a.text('parent'),
            children: a.some('children'),
            dryRun: a.flag('dryRun'),
          }),
        ),
        post('content-changes/publish', CONTENT, published(true)),
        post('content-changes/unpublish', CONTENT, published(false)),
        post('content-changes/bring-back', CONTENT, (asked, a) =>
          commands.bringBack(asked, { ref: a.text('ref'), cultures: a.texts('cultures') }),
        ),
        post('content-changes/unschedule', ['site'], (asked, a) =>
          commands.unscheduleContent(asked, {
            ref: a.text('ref'),
            descendants: a.flag('descendants'),
            cultures: a.texts('cultures'),
            ...given('only', a.one('only', ['publish', 'unpublish'] as const)),
            dryRun: a.flag('dryRun'),
          }),
        ),

        post('content-blocks/add', ['site'], (asked, a) =>
          commands.addBlock(asked, {
            ...blocksOf(a),
            ...given('key', a.maybe('key')),
            type: a.text('type'),
            ...given('alias', a.maybe('alias')),
            sets: a.sets(),
            settings: a.sets('settings'),
            place: a.place(),
          }),
        ),
        post('content-blocks/move', ['site'], (asked, a) =>
          commands.moveBlock(asked, { ...blocksOf(a), block: a.text('block'), place: a.place() }),
        ),
        post('content-blocks/remove', ['site'], (asked, a) =>
          commands.removeBlock(asked, { ...blocksOf(a), block: a.text('block') }),
        ),
        post('content-blocks/update', ['site'], (asked, a) =>
          commands.updateBlock(asked, {
            ...blocksOf(a),
            block: a.text('block'),
            ...given('alias', a.maybe('alias')),
            sets: a.sets(),
            unset: a.texts('unset'),
            settings: a.sets('settings'),
          }),
        ),

        reads('menus/:alias', ['library'], (asked, { alias }) =>
          commands.showMenu(asked, { menu: alias ?? '' }),
        ),
        post('menus/:alias/add', ['library'], (asked, a, _, { alias }) =>
          commands.addMenuItem(asked, {
            ...menuOf(alias ?? '', a),
            ...given('key', a.maybe('key')),
            ...given('link', a.maybe('link')),
            ...given('label', a.maybe('label')),
            ...given('target', a.maybe('target')),
            place: a.place(),
          }),
        ),
        post('menus/:alias/move', ['library'], (asked, a, _, { alias }) =>
          commands.moveMenuItem(asked, {
            ...menuOf(alias ?? '', a),
            item: a.text('item'),
            place: a.place(),
          }),
        ),
        post('menus/:alias/remove', ['library'], (asked, a, _, { alias }) =>
          commands.removeMenuItem(asked, { ...menuOf(alias ?? '', a), item: a.text('item') }),
        ),

        // By name, one to be removed, for who may remove it.
        reads(
          'content-blueprints',
          (url) => (url.searchParams.has('name') ? ['settings'] : ['site', 'settings']),
          (asked, _, url) => {
            const name = url.searchParams.get('name')
            const type = given('type', url.searchParams.get('type') ?? undefined)
            return name === null
              ? commands.listBlueprints(asked, type)
              : commands.blueprintNamed(asked, { name, ...type })
          },
        ),
        post('content-blueprints', ['site'], async (asked, a, context) => {
          const { again, ...made } = await commands.newBlueprint(asked, {
            ...given('key', a.maybe('key')),
            name: a.text('name'),
            from: a.text('from'),
          })
          if (!again)
            await record(context, {
              category: 'content',
              action: 'Create',
              entityType: 'DocumentBlueprint',
              entityKey: made.key,
            })
          return made
        }),
        changes('DELETE', 'content-blueprints/:key', ['settings'], async (asked, _, context, p) => {
          const key = p.key ?? ''
          if (!looksLikeKey(key)) throw new CommandRefusal('usage', 'The key is not a uuid.')
          const { workspace } = await commands.removeBlueprint(asked, { key, named: key })
          await record(context, {
            category: 'content',
            action: 'Delete',
            entityType: 'DocumentBlueprint',
            entityKey: normaliseUuid(key),
          })
          return { key: normaliseUuid(key), workspace }
        }),

        reads('content-check', CONTENT, (asked) => commands.checkContent(asked)),
        post('content-check/repair', CONTENT, async (asked, a, context) => {
          const repair = a.one('repair', REPAIRS)
          if (!repair) throw new CommandRefusal('usage', '"repair" is missing.')
          const done = await commands.repairContent(asked, {
            repair,
            dryRun: a.flag('dryRun'),
            ...(a.body.shown === undefined ? {} : { shown: a.texts('shown') }),
          })
          if (done.changed)
            await record(context, {
              category: 'content',
              action: 'RepairContent',
              entityType: 'Document',
              entityKey: null,
            })
          return done
        }),

        post('media-changes/move', ['media'], (asked, a) =>
          commands.moveMedia(asked, {
            refs: a.some('refs'),
            to: a.text('to'),
            dryRun: a.flag('dryRun'),
          }),
        ),
        post('media-changes/delete', ['media'], (asked, a) =>
          commands.deleteMedia(asked, { refs: a.some('refs'), dryRun: a.flag('dryRun') }),
        ),

        reads('dictionary-items', DICTIONARY, (asked, _, url) =>
          commands.listDictionary(
            asked,
            given('missing', url.searchParams.get('missing') ?? undefined),
          ),
        ),
        reads('dictionary-items/export', DICTIONARY, (asked, _, url) =>
          commands.exportDictionary(
            asked,
            given('item', url.searchParams.get('item') ?? undefined),
          ),
        ),
        post('dictionary-items/set', DICTIONARY, (asked, a, context) =>
          dictionary(
            context,
            'Save',
            commands.setDictionaryItem(asked, {
              name: a.text('name'),
              culture: a.text('culture'),
              value: a.text('value'),
              ...given('parent', a.maybe('parent')),
              dryRun: a.flag('dryRun'),
            }),
          ),
        ),
        post('dictionary-items/rename', DICTIONARY, (asked, a, context) =>
          dictionary(
            context,
            'Save',
            commands.renameDictionaryItem(asked, {
              name: a.text('name'),
              to: a.text('to'),
              dryRun: a.flag('dryRun'),
            }),
          ),
        ),
        post('dictionary-items/move', DICTIONARY, (asked, a, context) =>
          dictionary(
            context,
            'Move',
            commands.moveDictionaryItem(asked, {
              name: a.text('name'),
              ...given('parent', a.maybe('parent')),
              dryRun: a.flag('dryRun'),
            }),
          ),
        ),
        post('dictionary-items/remove', DICTIONARY, (asked, a, context) =>
          dictionary(
            context,
            'Delete',
            commands.removeDictionaryItem(asked, {
              name: a.text('name'),
              children: a.flag('children'),
              dryRun: a.flag('dryRun'),
            }),
          ),
        ),
        post('dictionary-items/import', DICTIONARY, (asked, a, context) =>
          dictionary(
            context,
            'Import',
            commands.importDictionary(asked, {
              file: a.text('file'),
              text: a.text('text'),
              dryRun: a.flag('dryRun'),
            }),
          ),
        ),

        post('recycle-bin/plan-empty', BIN, (asked, a) =>
          commands.planEmptyBin(asked, {
            kinds: a.kinds('kinds'),
            ...given('olderThan', a.days('olderThan')),
            permanently: a.flag('permanently'),
          }),
        ),
        post('recycle-bin/empty', BIN, async (asked, a, context) => {
          const done = await commands.emptyBin(asked, {
            items: a.items('items'),
            ...given('olderThan', a.days('olderThan')),
            permanently: a.flag('permanently'),
          })
          if (done.deleted.length > 0 || (done.files ?? 0) > 0)
            await record(context, {
              category: 'content',
              action: 'EmptyRecycleBin',
              entityType: 'Document',
              entityKey: null,
            })
          return done
        }),
      ])
    },
  }
}
