/**
 * A developer's own records in the visit's scratch store (story 733): what `whenIntercepted`
 * keeps with `scratch.put`, by the developer's kinds, and the uploads in them. In a job or
 * wherever else there is no visit, they last as long as what is running.
 * docs/actions.md, "A record of your own".
 */
import { SCRATCH_FILES_PATH } from '@crombolo/common'
import {
  type Db,
  type HeldScratch,
  keepScratchRecord,
  type ScratchPlace,
  scratchRecord,
  scratchRecords,
} from '@crombolo/data'
import {
  type CarriedFile,
  isCarriedFile,
  type ScratchFile,
  type VisitScratchPort,
} from '@crombolo/render'

/** A developer's own record as the store holds it. */
export interface OwnRecord {
  kind: string
  key: string
  value: unknown
}

/** An upload as the store holds it, its bytes in base64. */
export interface HeldFile {
  name: string
  type: string
  data: string
}

/** Crombolo's own kinds, which a developer's are listed beside. */
export const OWN_KINDS: readonly string[] = ['entry', 'member', 'page', 'order']

const MOST_KIND = 64
const MOST_KEY = 255

/** The row a developer's record is: any kind and key, in the width a row's key has. Pure. */
export const ownKey = (kind: string, key: string): string =>
  new Bun.CryptoHasher('sha256').update(JSON.stringify([kind, key])).digest('hex')

/** One store for each request or job: its visit's, or one in memory where there is none. */
export type ScratchPorts = () => VisitScratchPort

function checked(what: 'kind' | 'key', value: unknown): string {
  const most = what === 'kind' ? MOST_KIND : MOST_KEY
  if (typeof value !== 'string' || value.trim() === '' || value.length > most)
    throw new TypeError(`A scratch record's ${what} is text, of at most ${most} characters.`)
  if (what === 'kind' && OWN_KINDS.includes(value.toLowerCase()))
    throw new TypeError(
      `"${value}" is one of Crombolo's own kinds: name another, and read a member or a page through site().`,
    )
  return value
}

/** Keeps an upload with a visit, and answers the address that shows it to that visit. */
export async function keepFile(
  db: Db,
  at: ScratchPlace,
  { name, type, data }: CarriedFile['crombolo:file'],
): Promise<ScratchFile> {
  const id = crypto.randomUUID()
  const held: HeldFile = { name, type, data }
  await keepScratchRecord(db, at, { kind: 'file', key: id, data: held })
  return {
    name,
    type,
    size: Buffer.byteLength(data, 'base64'),
    url: `${SCRATCH_FILES_PATH}/${id}/${encodeURIComponent(name)}`,
  }
}

export function scratchPorts(
  db: Db,
  scratch: { here(start: boolean): ScratchPlace | undefined },
): ScratchPorts {
  return () => {
    let memory: HeldScratch | undefined
    const at = (start: boolean): ScratchPlace => {
      const here = scratch.here(start)
      if (here) return here
      memory ??= { records: [] }
      return { visit: '', workspace: '', held: memory }
    }
    const kept = async (value: unknown): Promise<unknown> => {
      if (isCarriedFile(value)) return keepFile(db, at(true), value['crombolo:file'])
      if (Array.isArray(value)) return Promise.all(value.map(kept))
      if (typeof value !== 'object' || value === null || 'toJSON' in value) return value
      const out: Record<string, unknown> = {}
      for (const [name, held] of Object.entries(value)) out[name] = await kept(held)
      return out
    }
    return async (asked, [givenKind, givenKey, given]) => {
      const kind = checked('kind', givenKind)
      if (asked === 'list')
        return (await scratchRecords<OwnRecord>(db, at(false), 'own'))
          .filter((record) => record.data.kind === kind)
          .map(({ data }) => ({ key: data.key, value: data.value }))
      const key = checked('key', givenKey)
      if (asked === 'get')
        return (await scratchRecord<OwnRecord>(db, at(false), 'own', ownKey(kind, key)))?.data.value
      const value = JSON.parse(JSON.stringify((await kept(given)) ?? null))
      await keepScratchRecord(db, at(true), {
        kind: 'own',
        key: ownKey(kind, key),
        data: { kind, key, value } satisfies OwnRecord,
      })
      return value
    }
  }
}
