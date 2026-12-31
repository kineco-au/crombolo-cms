/** What the Management API's recycle bin does for somebody who may not open what is in it. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  DocumentPermissions as D,
  ElementPermissions as E,
  MediaPermissions as M,
} from '@crombolo/core'
import { NodeRepository, UserGroupRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(120_000)

let s: OperationsSite
afterEach(() => s?.close())

/** Somebody with every right but to open: pages by a rule on each, the rest by their group. */
async function closedTo(pages: readonly string[], ...without: string[]): Promise<Harness> {
  const groups = new UserGroupRepository(s.db)
  const { id: _, ...admins } = (await groups.byAlias('admin')) as { id: number }
  const all = (await groups.byAlias('admin'))?.permissions ?? []
  const granular = pages.flatMap((key) =>
    all.flatMap((permission) =>
      permission.startsWith('Umb.Document.') && permission !== D.Read
        ? [{ key, permission, context: 'Document' }]
        : [],
    ),
  )
  const some = {
    ...admins,
    key: crypto.randomUUID(),
    alias: 'some',
    name: 'Some',
    permissions: all.filter((permission) => !without.includes(permission)),
    granular,
  }
  expect(await groups.save(some as never)).toBe('saved')
  return signInAsGroup(s.h, 'some')
}

const inBin = async (key: string) => (await new NodeRepository(s.db).byKey(key))?.trashed

const KINDS = {
  document: () => s.make('document', 'Shut'),
  media: () => s.make('media', 'Shut'),
  element: () => s.make('element', 'Shut'),
  'element/folder': async () => {
    const id = crypto.randomUUID()
    await s.ok('POST', '/element/folder', { id, name: 'Shut', parent: null })
    return id
  },
}

/** One of a kind in the bin, somebody who may not open it, and what each is told of a key. */
async function binned(kind: keyof typeof KINDS) {
  s = await operationsSite()
  const key = await KINDS[kind]()
  await s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, {})
  const some = await closedTo(kind === 'document' ? [key] : [], M.Read, E.Read)
  const bin = `${V1}/recycle-bin/${kind}`
  const told = async (asked: Promise<Response>) => {
    const answer = await asked
    return { status: answer.status, text: await answer.text() }
  }
  return {
    key,
    restore: (who: Harness, which: string, body: object) =>
      told(who.put(`${bin}/${which}/restore`, body)),
    remove: (who: Harness, which: string) => told(who.del(`${bin}/${which}`)),
    some,
  }
}

describe(`the recycle bin, for somebody who may not open what is in it (${dialectUnderTest})`, () => {
  for (const kind of Object.keys(KINDS) as Array<keyof typeof KINDS>) {
    test(`${kind}: one is no more there to restore than one that isn’t`, async () => {
      const { key, some, restore } = await binned(kind)
      for (const body of [{ target: null }, {}]) {
        const told = await restore(some, key, body)
        expect(told).toEqual(await restore(some, crypto.randomUUID(), body))
        expect(told.status).toBe(404)
        expect(await inBin(key)).toBe(true)
      }
      expect((await restore(s.h, key, { target: null })).status).toBe(200)
      expect(await inBin(key)).toBe(false)
    })

    test(`${kind}: nor to delete`, async () => {
      const { key, some, remove } = await binned(kind)
      const told = await remove(some, key)
      expect(told).toEqual(await remove(some, crypto.randomUUID()))
      expect(told.status).toBe(404)
      expect(await inBin(key)).toBe(true)
      expect((await remove(s.h, key)).status).toBe(200)
      expect(await inBin(key)).toBeUndefined()
    })
  }
})
