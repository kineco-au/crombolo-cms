/** What a test needs in Main, put there as a site puts it: made in a workspace that is published (story 1126). */
import { AsyncLocalStorage } from 'node:async_hooks'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { DEFAULTS, type ServerHandle } from '@crombolo/server'
import { contentLocked } from '../../packages/server/src/config.ts'
import { type Harness, V1 } from './harness.ts'

const WORKSPACES = `${DEFAULTS.backOfficePath}/crombolo/api/workspaces`

export interface InMainOptions {
  /** The losses accepted as it is published, by id; `all` for whatever it asks about. */
  accept?: readonly string[] | 'all'
  /** Published without approval, saying why, where a workflow covers what is made. */
  reason?: string
  /** What the workspace is called, for a test that reads it: "Set up" otherwise. */
  name?: string
}

/** A client whose every request is made in `workspace`. */
export interface InWorkspace extends Harness {
  workspace: string
}

/** `h`, each request of whose is made in the workspace. */
export function inWorkspace(h: Harness, workspace: string): InWorkspace {
  const call = (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    headers.set('crombolo-workspace', workspace)
    return h.call(path, { ...init, headers })
  }
  const withBody = (method: string) => (path: string, body: unknown) =>
    call(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  return {
    ...h,
    workspace,
    call,
    async json<T>(path: string, init?: RequestInit): Promise<T> {
      const response = await call(path, init)
      if (!response.ok)
        throw new Error(`${path} responded ${response.status}: ${await response.text()}`)
      return (await response.json()) as T
    },
    post: withBody('POST'),
    put: withBody('PUT'),
    del: (path) => call(path, { method: 'DELETE' }),
  }
}

const done = async (response: Response, what: string): Promise<Response> => {
  if (response.ok) return response
  throw new Error(`${what} was refused with ${response.status}: ${await response.text()}`)
}

interface SetUp {
  server: ServerHandle
  workspace: string
  accept: string[]
  all: boolean
  reason?: string
}

/** The set-up being made, so that one within it joins it and one publish does for both. */
const making = new AsyncLocalStorage<SetUp>()

const opened = async (h: Harness, name = 'Set up'): Promise<string> => {
  const answer = await done(await h.post(WORKSPACES, { name }), 'Opening the workspace of a set-up')
  return ((await answer.json()) as { key: string }).key
}

/** The server takes up at once what a publish changed, as it does within seconds by itself. */
const taken = async (h: Harness): Promise<void> => {
  await h.server.poll()
}

/** A publish that waits on a scheduled one, which whoever asked is to say yes to (story 789). */
class InTheWay extends Error {
  constructor(readonly answer: Response) {
    super('A scheduled workspace changes the same')
  }
}

/** Publishes it as it is, and where that is refused, with what it takes away accepted or a reason. */
async function published(h: Harness, key: string, { accept, all, reason }: SetUp): Promise<void> {
  const at = `${WORKSPACES}/${key}`
  const first = await h.post(`${at}/publish`, { accept })
  if (first.ok) return taken(h)
  const answer = first.clone()
  const said = await first.text()
  if (first.status === 409 && said.includes('"operationStatus":"ScheduledChange"'))
    throw new InTheWay(answer)
  if (first.status !== 409 || (!all && reason === undefined))
    throw new Error(
      `Publishing the workspace of a set-up was refused with ${first.status}: ${said}`,
    )
  const { covered, toAccept } = await h.json<{ covered: boolean; toAccept: Array<{ id: string }> }>(
    `${at}/publish`,
  )
  const accepted = all ? [...accept, ...toAccept.map((loss) => loss.id)] : accept
  await done(
    covered && reason !== undefined
      ? await h.post(`${at}/without-approval`, { accept: accepted, reason })
      : await h.post(`${at}/publish`, { accept: accepted }),
    'Publishing the workspace of a set-up',
  )
  await taken(h)
}

/**
 * Runs `make` with a client that works in one new workspace, then publishes it. What `make`
 * makes is live once this returns, so it asks for no publish of its own. One run inside another
 * works in that one's workspace, which is published once, at the end.
 */
export async function inMain<T>(
  h: Harness,
  make: (main: InWorkspace) => Promise<T>,
  options: InMainOptions = {},
): Promise<T> {
  const { accept = [], reason } = options
  const outer = making.getStore()
  if (outer?.server === h.server) {
    if (accept === 'all') outer.all = true
    else outer.accept.push(...accept)
    outer.reason ??= reason
    return make(inWorkspace(h, outer.workspace))
  }
  const key = await opened(h, options.name)
  const setUp: SetUp = {
    server: h.server,
    workspace: key,
    accept: accept === 'all' ? [] : [...accept],
    all: accept === 'all',
    reason,
  }
  const made = await making.run(setUp, () => make(inWorkspace(h, key)))
  await published(h, key, setUp)
  return made
}

const UNDO = /\/crombolo\/api\/changes\/[0-9a-f-]{36}\/revert$/i

/**
 * Publishes what an undo made, for whoever undid it, on a site made with `undoesPublished`. One
 * that names its workspace is left; one a workflow covers, or not theirs to publish, throws.
 */
export async function undoPublished(
  h: Harness,
  path: string,
  init: RequestInit,
  answer: Response,
): Promise<'published' | undefined> {
  if (!answer.ok || !UNDO.test(path) || /"inWorkspace"/.test(String(init.body ?? '')))
    return undefined
  const { change } = (await answer.clone().json()) as { change?: { key: string } }
  if (!change) return undefined
  await publishedAsMade(h, change.key)
  return 'published'
}

/** Publishes a workspace as it is, with what it takes away accepted; a refusal throws, with its words. */
export const publishedAsMade = (h: Harness, key: string, reason?: string): Promise<void> =>
  published(h, key, { server: h.server, workspace: key, accept: [], all: true, reason })

const PUBLISH = /^(.*\/(?:document|element)\/([^/]+))\/publish$/i

/**
 * A publish by itself, as a workspace knows it: nothing where the page is live already, as what a
 * workspace made is once it is published, and otherwise the page brought back.
 */
async function asBroughtBack(
  h: Harness,
  path: string,
  init: RequestInit,
): Promise<{ path: string; init: RequestInit } | 'live' | undefined> {
  const [, item, key] = PUBLISH.exec(path) ?? []
  const body = String(init.body ?? '{}')
  if (!item || /"(?:un)?publishTime":\s*"/.test(body)) return undefined
  const read = await h.call(item)
  if (!read.ok) return undefined
  const { variants } = (await read.json()) as {
    variants: Array<{ culture: string | null; state: string }>
  }
  const { publishSchedules, cultures } = JSON.parse(body) as {
    publishSchedules?: Array<{ culture: string | null }>
    cultures?: string[] | null
  }
  const named = publishSchedules?.map((s) => s.culture) ?? cultures ?? []
  const asked = named.filter((culture) => culture !== null)
  const down = variants.filter(
    (v) =>
      !v.state.startsWith('Published') && (asked.length === 0 || asked.includes(v.culture ?? '')),
  )
  if (down.length === 0) return 'live'
  return {
    path: `${DEFAULTS.backOfficePath}/crombolo/api/publishing/bring-back`,
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ page: key, ...(asked.length > 0 ? { cultures: asked } : {}) }),
    },
  }
}

/**
 * One change asked of Main, made in a workspace of its own that is then published: what a site
 * made with `eachPublished` does with each. One that is refused is answered, and nothing published.
 * A site whose content is locked refuses it as it was `asked`.
 */
export async function publishedAlone(
  h: Harness,
  path: string,
  init: RequestInit,
  asked: () => Promise<Response>,
): Promise<Response> {
  if (contentLocked(h.server.config)) return asked()
  const outer = making.getStore()
  const there = outer?.server === h.server ? inWorkspace(h, outer.workspace) : undefined
  const back = await asBroughtBack(there ?? h, path, init)
  if (back === 'live') return new Response(null, { status: 200 })
  // A save that also publishes is a save there: it goes live with the workspace.
  const change = back ?? {
    path: path.replace(
      /\/(document|element)\/(?:create-and-publish|([^/]+)\/update-and-publish)$/i,
      (_, kind, key) => (key ? `/${kind}/${key}` : `/${kind}`),
    ),
    init,
  }
  if (there) return there.call(change.path, change.init)
  const workspace = await opened(h)
  const answer = await inWorkspace(h, workspace).call(change.path, change.init)
  // Its status is the test's to look at.
  const discarded = async (refused: Response) => {
    await done(await h.del(`${WORKSPACES}/${workspace}`), 'Discarding the workspace of a set-up')
    return refused
  }
  if (!(Reflect.get(Response.prototype, 'ok', answer) as boolean)) return discarded(answer)
  try {
    await published(h, workspace, {
      server: h.server,
      workspace,
      accept: new Headers(init.headers).get('crombolo-accept')?.split(',') ?? [],
      all: true,
      reason: 'Set up',
    })
  } catch (error) {
    if (error instanceof InTheWay) return discarded(error.answer)
    throw error
  }
  return answer
}

/** A page or Library item to have in Main. */
export interface ContentInMain {
  /** Its type, by alias. */
  type: string
  /** Its name; by language, for one that has any. */
  name: string | Record<string, string>
  /** Its values by alias, each the same in every language or, with `culture`, in one. */
  values?:
    | Record<string, unknown>
    | ReadonlyArray<{ alias: string; culture: string; value: unknown }>
  /** The key of what it is beneath: made before it, or earlier in the list with an `id`. */
  parent?: string | null
  id?: string
  /** Taken down again, in a workspace of its own: whole, or in these languages. */
  down?: true | readonly string[]
}

async function contentInMain(
  h: Harness,
  kind: 'document' | 'element',
  items: readonly ContentInMain[],
  options: InMainOptions = {},
): Promise<string[]> {
  const types = new ContentTypeRepository(h.server.db)
  const keys = await inMain(
    h,
    async (main) => {
      const made: string[] = []
      for (const { type, name, values = {}, parent, id } of items) {
        const found = await types.byAlias(type)
        if (!found) throw new Error(`The site has no type "${type}".`)
        const answer = await done(
          await main.post(`${V1}/${kind}`, {
            ...(id ? { id } : {}),
            documentType: { id: found.key },
            parent: parent ? { id: parent } : null,
            values: Array.isArray(values)
              ? values.map((v) => ({ segment: null, ...v }))
              : Object.entries(values).map(([alias, value]) => ({
                  alias,
                  culture: null,
                  segment: null,
                  value,
                })),
            variants:
              typeof name === 'string'
                ? [{ culture: null, segment: null, name }]
                : Object.entries(name).map(([culture, each]) => ({
                    culture,
                    segment: null,
                    name: each,
                  })),
          }),
          `Making a ${type}`,
        )
        made.push(answer.headers.get('umb-generated-resource') as string)
      }
      return made
    },
    options,
  )
  const down = items.flatMap((item, i) =>
    item.down ? [{ key: keys[i], cultures: item.down === true ? null : item.down }] : [],
  )
  if (down.length > 0)
    await inMain(
      h,
      async (main) => {
        for (const { key, cultures } of down)
          await done(
            await main.put(`${V1}/${kind}/${key}/unpublish`, { cultures }),
            'Taking down what a set-up made',
          )
      },
      options,
    )
  return keys
}

/** Pages in Main, live unless `down` says otherwise; their keys, in the order given. */
export const pagesInMain = (
  h: Harness,
  pages: readonly ContentInMain[],
  options?: InMainOptions,
): Promise<string[]> => contentInMain(h, 'document', pages, options)

/** Library items in Main, as pages are; `parent` is a folder of the Library. */
export const libraryInMain = (
  h: Harness,
  items: readonly ContentInMain[],
  options?: InMainOptions,
): Promise<string[]> => contentInMain(h, 'element', items, options)

/** Media in Main: folders, unless `type` is the key of another media type. */
export const mediaInMain = (
  h: Harness,
  items: ReadonlyArray<{
    name: string
    type?: string
    values?: Record<string, unknown>
    parent?: string | null
    id?: string
  }>,
  options?: InMainOptions,
): Promise<string[]> =>
  inMain(
    h,
    async (main) => {
      const made: string[] = []
      for (const { name, type, values = {}, parent, id } of items) {
        const answer = await done(
          await main.post(`${V1}/media`, {
            ...(id ? { id } : {}),
            mediaType: { id: type ?? SYSTEM_MEDIA_TYPE_KEYS.Folder },
            parent: parent ? { id: parent } : null,
            values: Object.entries(values).map(([alias, value]) => ({
              alias,
              culture: null,
              segment: null,
              value,
            })),
            variants: [{ culture: null, segment: null, name }],
          }),
          `Making the media item "${name}"`,
        )
        made.push(answer.headers.get('umb-generated-resource') as string)
      }
      return made
    },
    options,
  )

/** Types in Main, each as the back office sends one; their keys, in the order given. */
export const typesInMain = (
  h: Harness,
  types: ReadonlyArray<{
    kind: 'document-type' | 'media-type' | 'data-type'
    body: Record<string, unknown>
  }>,
  options?: InMainOptions,
): Promise<string[]> =>
  inMain(
    h,
    async (main) => {
      const made: string[] = []
      for (const { kind, body } of types) {
        const answer = await done(await main.post(`${V1}/${kind}`, body), `Making a ${kind}`)
        made.push(answer.headers.get('umb-generated-resource') as string)
      }
      return made
    },
    options,
  )
