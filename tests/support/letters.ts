/** Two sites with A, B, C and D at the top of a tree, and what one does taken into a workspace of the other (stories 1164, 1298, 1301). */
import { expect } from 'bun:test'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { DocumentRepository, WorkspaceRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { giveAdminsInstallCode, ORIGIN } from './harness.ts'
import { CONFIG } from './operation-site.ts'
import { type OperationsSite, operationsSite } from './workspace-operations.ts'

export const KINDS = ['document', 'media'] as const
export const EVERY_KIND = [...KINDS, 'element'] as const
export type Kind = (typeof EVERY_KIND)[number]
let s: OperationsSite | undefined
/** Closes the site there is. */
export const closed = async () => {
  const was = s
  s = undefined
  await was?.close()
}
const KEYS = new Map([...'ABCD'].map((name) => [name, crypto.randomUUID()]))
const X = crypto.randomUUID()
/** What X is in, where a site has it elsewhere to begin with. */
const HOME = crypto.randomUUID()
export const keyOf = (name: string) => (name === 'X' ? X : KEYS.get(name)) as string

/** A site with A, B, C and D at the top of a tree, made in that order unless told otherwise. */
export async function letters(kind: Kind, names = 'ABCD') {
  const site = await operationsSite({ config: CONFIG })
  s = site
  await giveAdminsInstallCode(site.h)
  const type = {
    document: { documentType: { id: site.pageType } },
    media: { mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder } },
    element: { documentType: { id: site.promoType } },
  }[kind]
  const make = (name: string, workspace?: string, parent: string | null = null) =>
    site.ok(
      'POST',
      `/${kind}`,
      {
        id: keyOf(name),
        parent: parent && { id: parent },
        ...type,
        values:
          kind === 'media' ? [] : [{ alias: 'title', culture: null, segment: null, value: name }],
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    )
  for (const name of names) await make(name)
  const remote = async (path: string, init: RequestInit = {}) => {
    const answer = await site.h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: site.h.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
    expect(answer.status, await answer.clone().text()).toBe(200)
    return answer
  }
  const order = async () =>
    (await new DocumentRepository(site.db).ofKind(kind).children(null, 0, 100)).items
      .flatMap(({ key }) => [...'ABCDX'].find((name) => keyOf(name) === key) ?? [])
      .join('')
  /** The newest change of Main's, as it is taken from here. */
  const newest = async () => {
    const { items } = (await (await remote('changes')).json()) as { items: Array<{ id: string }> }
    const taken = await remote(`changes/${items[0]?.id}/bundle`)
    return {
      body: await taken.bytes(),
      headers: {
        'crombolo-sha256': taken.headers.get('crombolo-sha256') as string,
        'content-type': 'application/gzip',
      },
    }
  }
  const changed = async (work: (workspace: string) => Promise<unknown>) => {
    const workspace = await site.opened()
    await work(workspace)
    await site.publishing(workspace)
    return newest()
  }
  /** An order given in a workspace, as somebody gives it there. */
  const sorting = async (w: string, names: string) => {
    const repository = new DocumentRepository(site.db, {
      nodeState: site.h.server.schema.nodeState,
    })
    const id = (await new WorkspaceRepository(site.db).byKey(w))?.id as number
    const places = [...names].map((name, sortOrder) => ({ key: keyOf(name), sortOrder }))
    return repository.ofKind(kind).inWorkspace(id).sort(null, places)
  }
  const inOrder = (names: string) =>
    changed(async (w) => expect(await sorting(w, names)).toBe('sorted'))
  /** X, in something else at the top level, after all the rest. */
  const elsewhere = async () => {
    if (kind === 'element')
      await site.ok('POST', '/element/folder', { id: HOME, name: 'Home', parent: null })
    else
      await site.ok('POST', `/${kind}`, {
        id: HOME,
        parent: null,
        ...type,
        values: [],
        variants: [{ culture: null, segment: null, name: 'Home' }],
      })
    await make('X', undefined, HOME)
  }
  const movedIn = () => changed((w) => site.ok('PUT', `/${kind}/${X}/move`, { target: null }, w))
  const binned = (name = 'B') =>
    changed((w) => site.ok('PUT', `/${kind}/${keyOf(name)}/move-to-recycle-bin`, undefined, w))
  const restored = async (name = 'B') => {
    await site.ok('PUT', `/recycle-bin/${kind}/${keyOf(name)}/restore`, { target: null })
    return newest()
  }
  const made = () => changed((w) => make('X', w))
  return { site, make, remote, order, binned, inOrder, restored, made, sorting, elsewhere, movedIn }
}

export type Letters = Awaited<ReturnType<typeof letters>>
export type Taken = Awaited<ReturnType<Letters['binned']>>

/** Stages each in one workspace, and says which. */
export async function staged(to: Letters, changes: readonly Taken[]): Promise<string> {
  let into = ''
  for (const change of changes) {
    const query = into ? `&into=${into}` : ''
    const answer = await to.remote(`changes?stage=true${query}`, { method: 'PUT', ...change })
    const said = (await answer.json()) as { workspace: string; conflicts: unknown[] }
    expect(said.conflicts).toEqual([])
    into = said.workspace
  }
  return into
}

/** Stages each in one workspace, publishes it, and says the order then. */
export async function taken(to: Letters, changes: readonly Taken[]): Promise<string> {
  await to.site.publishing(await staged(to, changes))
  return to.order()
}
