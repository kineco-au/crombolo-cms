/**
 * Story 892: a publish never says it worked where something it writes was refused: it stops, Main
 * is as it was, the workspace is kept and the reason is said.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { makeData, makeType, PAGE, property } from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

let s: OperationsSite
beforeAll(async () => {
  s = await operationsSite()
})
afterAll(() => s.close())

const word = (name: string, parent: string | null = null) => ({
  name,
  parent: parent ? { id: parent } : null,
  translations: [{ isoCode: 'en-US', translation: `The words of ${name}` }],
})
const words = async (workspace?: string) =>
  (await s.read<{ items: unknown[] }>('/dictionary?skip=0&take=500', workspace)).items

/** Asks for the publish with a page of the workspace's own in it: refused, all of it. */
async function refused(here: string, says: string) {
  const page = await s.item('document', 'made', here)
  const before = [await s.seen('document'), await s.seen('media'), await words()]
  const answer = await s.send('POST', `${WORKSPACES}/${here}/publish`, { accept: [] })
  const text = await answer.text()
  expect(`${answer.status} ${text}`).toStartWith('409 ')
  expect(JSON.parse(text).blockers.join(' ')).toContain(says)
  expect([await s.seen('document'), await s.seen('media'), await words()]).toEqual(before)
  const { state } = await s.read<{ state: string }>(`${WORKSPACES}/${here}`)
  expect(state).toBe('open')
  expect(await s.status(`/document/${page}`, here)).toBe(200)
}

describe('a publish stops where Main refuses', () => {
  test('a dictionary item of a name Main has given another since', async () => {
    const here = await s.opened()
    const name = s.fresh('Word')
    const made = s.keyOf(await s.ok('POST', '/dictionary', word(name), here))
    await s.ok('POST', '/dictionary', word(name))
    await refused(here, `two items named "${name}"`)
    await s.ok('PUT', `/dictionary/${made}`, { ...word(s.fresh('Word')) }, here)
    await s.publish(here)
    expect(await s.status(`/dictionary/${made}`)).toBe(200)
  })

  test('a dictionary item under one Main has deleted since', async () => {
    const parent = s.keyOf(await s.ok('POST', '/dictionary', word(s.fresh('Word'))))
    const here = await s.opened()
    const name = s.fresh('Word')
    const made = s.keyOf(await s.ok('POST', '/dictionary', word(name, parent), here))
    await s.ok('DELETE', `/dictionary/${parent}`)
    await refused(here, `"${name}" is under one that was deleted`)
    await s.ok('PUT', `/dictionary/${made}/move`, { target: null }, here)
    await s.publish(here)
    expect(await s.status(`/dictionary/${made}`)).toBe(200)
  })

  for (const kind of ['document', 'media'] as const) {
    const away = async (key: string) => {
      await s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, {})
      await s.ok('DELETE', `/recycle-bin/${kind}/${key}`)
    }
    test(`a ${kind} moved where Main has nothing any more`, async () => {
      const [parent, moved] = [await s.make(kind, s.fresh('To')), await s.make(kind, s.fresh('It'))]
      const here = await s.opened()
      await s.ok('PUT', `/${kind}/${moved}/move`, { target: { id: parent } }, here)
      await away(parent)
      await refused(here, 'where it was moved to is no longer in Main')
      await s.ok('PUT', `/${kind}/${moved}/move`, { target: null }, here)
      await s.publish(here)
    })

    test(`a ${kind} moved beneath one Main has put beneath it since`, async () => {
      const [parent, moved] = [await s.make(kind, s.fresh('To')), await s.make(kind, s.fresh('It'))]
      const here = await s.opened()
      await s.ok('PUT', `/${kind}/${moved}/move`, { target: { id: parent } }, here)
      await s.ok('PUT', `/${kind}/${parent}/move`, { target: { id: moved } })
      await refused(here, 'or beneath it there')
    })
  }
})

describe('a data type a workspace removes', () => {
  test('goes from Main as a delete there, and a type of another that uses it is refused by name', async () => {
    const key = await makeData(s, undefined, s.fresh('Data'))
    const { name } = await s.read<{ name: string }>(`/data-type/${key}`)
    const alias = name.toLowerCase().replaceAll(' ', '')
    const [here, other] = [await s.opened(), await s.opened()]
    await makeType(s, PAGE, other, { properties: [property('words', 'Words', key)] })
    await s.ok('DELETE', `/data-type/${key}`, undefined, here)
    await s.publish(here, [`data-type-removed:${alias}`])
    expect(await s.status(`/data-type/${key}`)).toBe(404)
    await refused(other, `imports ../data-types/${alias}.type.ts, which this site does not have`)
  })
})
