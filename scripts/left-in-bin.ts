/**
 * What an earlier release leaves in the recycle bins as only it can, and whether this one lists,
 * restores and deletes it (story 1155). docs/packaging-and-upgrades.md.
 */
import { DEFAULT_BACKOFFICE_PATH, managementApiPath, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { type Node, PASSWORD, type Ran, type Release } from './installed-release.ts'
import { administrator, answered } from './packed-registry.ts'

const API = managementApiPath(DEFAULT_BACKOFFICE_PATH)
const LEFT = 'Left'
const WHO = 'left@example.com'

/** Whether an item in the bin is one of these, by its name. */
export const isLeftInBin = (name: unknown): boolean => String(name).startsWith(`${LEFT} `)

type Kind = 'document' | 'media' | 'element'
/** What the bin is to list, and what becomes of it restored. */
export interface LeftInBin {
  listed: string[]
  /** With the name it comes back by, and what comes back in it. */
  back: Array<{ key: string; kind: Kind; name: string; within?: string }>
  /** One whose place is gone: it is restored only to a place that is named. */
  homeless: Array<{ key: string; kind: Kind }>
}

/** Somebody puts things in each bin, edits one there and puts what is in another in order. */
export async function leaveInBin(release: Release, server: Node): Promise<LeftInBin> {
  await release.told(PASSWORD, 'users', 'new', WHO, '--name', LEFT, '--group', 'admin', '--stdin')
  const call = await administrator(server.url, PASSWORD, WHO)
  const send = async (
    method: string,
    path: string,
    body?: unknown,
    status = 200,
    revision?: string | null,
  ) =>
    answered(
      await call(`${API}${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(revision ? { 'if-match': revision } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      status,
    )
  const first = async (tree: string): Promise<Record<string, unknown> | undefined> => {
    const { items } = (await (await send('GET', `/tree/${tree}/root?skip=0&take=50`)).json()) as {
      items: Array<{ id: string; isFolder?: boolean }>
    }
    const found = items.find(({ isFolder }) => !isFolder)
    return found && ((await (await send('GET', `/${tree}/${found.id}`)).json()) as never)
  }
  const page = await first('document')
  const item = await first('element')
  if (!page) throw new Error('The site has no page.')
  const kinds: Array<{ kind: Kind; type: Record<string, unknown> }> = [
    { kind: 'document', type: { documentType: page.documentType, template: page.template } },
    { kind: 'media', type: { mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder } } },
    ...(item ? [{ kind: 'element' as const, type: { documentType: item.documentType } }] : []),
  ]
  const left: LeftInBin = { listed: [], back: [], homeless: [] }
  for (const { kind, type } of kinds) {
    const named = (name: string) => ({
      ...type,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    const made = async (path: string, body: unknown) =>
      (await send('POST', path, body, 201)).headers.get('umb-generated-resource') as string
    const make = (name: string, parent: string | null) =>
      made(`/${kind}`, { ...named(name), parent: parent ? { id: parent } : null })
    // A Library item is in a folder, never in another item.
    const holder = (name: string) =>
      kind === 'element' ? made('/element/folder', { name, parent: null }) : make(name, null)
    const at = (held: boolean) => (held && kind === 'element' ? 'element/folder' : kind)
    const bin = (key: string, held = false) =>
      send('PUT', `/${at(held)}/${key}/move-to-recycle-bin`, {})
    const say = (what: string) => `${LEFT} ${kind} ${what}`

    const edited = await make(say('before'), null)
    await bin(edited)
    const read = await send('GET', `/${kind}/${edited}`)
    await send('PUT', `/${kind}/${edited}`, named(say('edited')), 200, read.headers.get('etag'))

    const holding = await holder(say('holding'))
    const inside = [await make(say('first'), holding), await make(say('second'), holding)]
    await bin(holding, true)
    // The Library has no order of its own.
    if (kind !== 'element')
      await send('PUT', `/${kind}/sort`, {
        parent: { id: holding },
        sorting: inside.reverse().map((id, sortOrder) => ({ id, sortOrder })),
      })

    const place = await holder(say('place'))
    const homeless = await make(say('homeless'), place)
    await bin(homeless)
    await bin(place, true)
    await send('DELETE', `/recycle-bin/${at(true)}/${place}`)

    left.listed.push(say('edited'), say('holding'), say('homeless'))
    left.back.push(
      { key: edited, kind, name: say('edited') },
      { key: holding, kind, name: say('holding'), within: say('first') },
    )
    left.homeless.push({ key: homeless, kind })
  }
  return left
}

const problem = (what: string, { code, out, err }: Ran) =>
  new Error(`${what}: exit ${code}\n${out}${err}`.slice(0, 2000))

/** `release` lists them, restores all but one of each kind, and empties the bins of the rest. */
export async function findsLeftInBin(release: Release, left: LeftInBin): Promise<void> {
  const asked = async (...args: string[]) => {
    const ran = await release.tried(...args)
    if (ran.code !== 0) throw problem(args.join(' '), ran)
    return ran.out
  }
  const binned = async () =>
    (
      JSON.parse(await asked('recycle-bin', 'list', '-o', 'json')) as {
        items: Array<{ key: string; name: string; from: { gone: boolean } }>
      }
    ).items
  const items = await binned()
  const names = items.map(({ name }) => name).filter(isLeftInBin)
  if (names.sort().join() !== [...left.listed].sort().join())
    throw new Error(`The recycle bin lists ${names.join(', ')}, not ${left.listed.join(', ')}.`)

  for (const { key, kind } of left.homeless) {
    if (!items.find((one) => one.key === key)?.from.gone)
      throw new Error(`The place of the ${kind} ${key} isn’t said to be gone.`)
    const nowhere = await release.tried('recycle-bin', 'restore', key)
    if (nowhere.code === 0) throw problem(`the ${kind} whose place is gone was restored`, nowhere)
    if (kind === 'document') await asked('recycle-bin', 'restore', key, '--to', '/')
  }
  for (const { key, kind, name, within } of left.back) {
    await asked('recycle-bin', 'restore', key, '--to', kind === 'element' ? 'library:/' : '/')
    const found = await asked(
      ...(kind === 'media'
        ? ['media', 'list', '--take', '100', '-o', 'json']
        : ['content', 'find', '--take', '100', '-o', 'json']),
      ...(kind === 'element' ? ['--under', 'library:/'] : []),
    )
    // A Library folder isn't among the items found, nor what is in a media folder.
    const back = [
      ...(kind === 'element' && within ? [] : [name]),
      ...(within && kind !== 'media' ? [within] : []),
    ]
    for (const one of back)
      if (!found.includes(one)) throw new Error(`${one} isn’t back:\n${found}`)
  }
  await asked('recycle-bin', 'empty', '--yes')
  const still = await binned()
  if (still.length > 0) throw new Error(`Emptied, it holds ${JSON.stringify(still)}.`)
}
