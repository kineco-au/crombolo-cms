/**
 * What `whenIntercepted` is handed to keep a wrapped operation's own records in (story 733):
 * the tester's visit's scratch store, by the developer's kinds. docs/actions.md, "A record of
 * your own".
 */

/** An upload kept in the visit's scratch store, and the address that shows it to that visit. */
export interface ScratchFile {
  name: string
  type: string
  size: number
  url: string
}

/** What a value is once kept: a `File` as a `ScratchFile`, a `Date` as text, the rest as JSON. */
export type Scratched<T> = T extends Blob
  ? ScratchFile
  : T extends Date
    ? string
    : T extends readonly (infer Item)[]
      ? Scratched<Item>[]
      : T extends object
        ? { [Name in keyof T]: Scratched<T[Name]> }
        : T

/**
 * The visit's scratch store as a wrapped operation of the site's own keeps records in it:
 * found by a later post of the same visit, seen by no other, and destroyed with the visit.
 */
export interface VisitScratch {
  /** Keeps a record, in place of one of the same kind and key, and answers it as kept. */
  put<T>(kind: string, key: string, value: T): Promise<Scratched<T>>
  get<T = unknown>(kind: string, key: string): Promise<T | undefined>
  /** Every record of a kind, oldest first. */
  list<T = unknown>(kind: string): Promise<{ key: string; value: T }[]>
}

export type VisitScratchCall = 'put' | 'get' | 'list'

/** Asks the store itself, here or on the node a workspace's process belongs to. */
export type VisitScratchPort = (asked: VisitScratchCall, args: unknown[]) => Promise<unknown>

/** A file as it is carried to the store, its bytes in base64. */
export interface CarriedFile {
  'crombolo:file': { name: string; type: string; data: string }
}

export const isCarriedFile = (value: unknown): value is CarriedFile =>
  typeof value === 'object' && value !== null && 'crombolo:file' in value

/** A value with each `File` in it carried by its bytes, plain enough to cross to another process. */
export async function carried(value: unknown): Promise<unknown> {
  if (value instanceof Blob)
    return {
      'crombolo:file': {
        name: value instanceof File && value.name ? value.name : 'file',
        type: value.type,
        data: Buffer.from(await value.arrayBuffer()).toString('base64'),
      },
    } satisfies CarriedFile
  if (Array.isArray(value)) return Promise.all(value.map(carried))
  if (typeof value !== 'object' || value === null || 'toJSON' in value) return value
  const out: Record<string, unknown> = {}
  for (const [name, held] of Object.entries(value)) out[name] = await carried(held)
  return out
}

/** The store as `whenIntercepted` is handed it, over what answers it. */
export function visitScratch(port: VisitScratchPort): VisitScratch {
  return {
    put: async <T>(kind: string, key: string, value: T) =>
      (await port('put', [kind, key, await carried(value)])) as Scratched<T>,
    get: async <T>(kind: string, key: string) =>
      ((await port('get', [kind, key])) ?? undefined) as T | undefined,
    list: async <T>(kind: string) => (await port('list', [kind])) as { key: string; value: T }[],
  }
}
