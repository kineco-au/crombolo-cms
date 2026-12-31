/** Story 1151: what is restored from the recycle bin is open to nobody it was closed to. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { MediaAccessRepository, type PageAccess, PublicAccessRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)
let s: OperationsSite
afterEach(() => s?.close())

const page = async (name: string, parent: string | null = null) => {
  const key = await s.make('document', name, parent)
  await s.ok('PUT', `/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
  return key
}
const friends = async () => {
  await s.ok('POST', '/member-group', { name: 'Friends' })
  const login = await page('Sign in')
  return async (key: string) => {
    await s.ok('POST', `/document/${key}/public-access`, {
      memberGroupNames: ['Friends'],
      memberUserNames: [],
      loginDocument: { id: login },
      errorDocument: { id: login },
    })
  }
}
const pages = () => new PublicAccessRepository(s.db)
const media = () => new MediaAccessRepository(s.db)
const closedTo = (groups: string[]) => ({
  publicRead: false,
  groups: groups.map((name) => ({ name, read: true, write: false })),
  newRead: null,
  newWrite: null,
})
const bin = async (kind: string, key: string) => {
  const workspace = await s.opened()
  await s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, workspace)
  await s.ok('POST', `${WORKSPACES}/${workspace}/publish`, {
    accept: ['page-deleted', 'item-deleted', 'media-deleted'],
  })
}
const restored = (kind: string, key: string, target?: string) =>
  s.ok('PUT', `/recycle-bin/${kind}/${key}/restore`, target ? { target: { id: target } } : {})
const undone = async () => {
  const { items } = await s.read<{ items: Array<{ id: string }> }>(
    `${WORKSPACES.replace(/workspaces$/, 'changes')}?skip=0&take=1`,
  )
  await s.ok('POST', `${WORKSPACES.replace(/workspaces$/, 'changes')}/${items[0]?.id}/revert`, {})
}

describe(`a restore opens nothing (${dialectUnderTest}, story 1151)`, () => {
  test('a page’s own rule, and that of one below it, lost since, are put back', async () => {
    s = await operationsSite()
    const close = await friends()
    const one = await page('One')
    const below = await page('Below', one)
    const inner = await page('Inner', below)
    for (const key of [one, inner]) await close(key)
    const was = [await pages().ruleOf(one), await pages().ruleOf(inner)]
    expect(was[0]).not.toBeNull()
    await bin('document', one)
    for (const key of [one, inner]) await pages().put(key, null)
    await restored('document', one)
    expect([await pages().ruleOf(one), await pages().ruleOf(inner)]).toEqual(was)
    expect(await pages().ruleOf(below)).toBeNull()
  })

  test('a rule closed further since stays as it is', async () => {
    s = await operationsSite()
    const close = await friends()
    const one = await page('One')
    await close(one)
    await bin('document', one)
    const now = { ...((await pages().ruleOf(one)) as PageAccess), memberGroups: [] }
    await pages().put(one, now)
    await restored('document', one)
    expect(await pages().ruleOf(one)).toEqual(now)
  })

  test('a page whose place was opened since comes back down, and says so', async () => {
    s = await operationsSite()
    const close = await friends()
    const place = await page('Place')
    await close(place)
    const one = await page('One', place)
    await bin('document', one)
    await s.ok('DELETE', `/document/${place}/public-access`)
    const answer = await restored('document', one)
    expect((await s.standing())[one]?.served).toBeNull()
    const told = answer.headers.get('umb-notifications') ?? ''
    expect(told).toContain('was open to fewer people')
  })

  test('a file whose folder was opened since has its folder’s rule itself, and the undo and a second restore keep it so', async () => {
    s = await operationsSite()
    const place = await s.make('media', 'Place', null)
    const one = await s.make('media', 'One', place)
    await media().save({ nodeKey: place, ...closedTo(['Friends']) })
    await bin('media', one)
    await media().save({ nodeKey: place, ...closedTo([]), publicRead: true })
    await restored('media', one)
    expect(await media().byNodeKey(one)).toMatchObject(closedTo(['Friends']))
    await undone()
    await restored('media', one)
    expect(await media().byNodeKey(one)).toMatchObject(closedTo(['Friends']))
  })

  test('to another place, it keeps its own rule and is under that place’s', async () => {
    s = await operationsSite()
    const close = await friends()
    const [place, other] = [await page('Place'), await page('Other')]
    await close(place)
    const one = await page('One', place)
    const own = await page('Own', place)
    await close(own)
    const rule = await pages().ruleOf(own)
    for (const key of [one, own]) await bin('document', key)
    const answer = await restored('document', one, other)
    expect(answer.headers.get('umb-notifications') ?? '').not.toContain('fewer people')
    expect(await pages().ruleOf(one)).toBeNull()
    await restored('document', own, other)
    expect(await pages().ruleOf(own)).toEqual(rule)

    const [closed, open] = [
      await s.make('media', 'Closed', null),
      await s.make('media', 'Open', null),
    ]
    const file = await s.make('media', 'File', closed)
    await media().save({ nodeKey: closed, ...closedTo(['Friends']) })
    await bin('media', file)
    await restored('media', file, open)
    expect(await media().byNodeKey(file)).toBeUndefined()
  })
})
