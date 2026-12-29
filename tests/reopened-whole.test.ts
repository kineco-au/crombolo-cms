/** Story 958: a change reopened as a workspace holds all of it, or nothing is undone. */
import { afterEach, describe, expect, setDefaultTimeout, spyOn, test } from 'bun:test'
import { WorkspaceRepository } from '@crombolo/data'
import { expectServerError } from './support/answers.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
let s: OperationsSite
afterEach(() => s.close())

const newest = async () =>
  (await s.read<{ items: Array<{ id: string }> }>(`${CHANGES}?skip=0&take=1`)).items[0]
    ?.id as string
const live = async (name: string, parent: string | null = null) => {
  const key = await s.make('document', name, parent)
  await s.ok('PUT', `/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
  return key
}
const word = (id: string, translation: string) => ({
  id,
  name: 'Greeting',
  parent: null,
  translations: [{ isoCode: 'en-US', translation }],
})
const says = async (id: string) =>
  (await s.read<{ translations: Array<{ translation: string }> }>(`/dictionary/${id}`)).translations
    .map(({ translation }) => translation)
    .join()
const guarded = async (key: string) => (await s.status(`/document/${key}/public-access`)) === 200

describe(`a change reopened as a workspace (${dialectUnderTest}, story 958)`, () => {
  test('holds the words and who may see a page', async () => {
    s = await operationsSite()
    const [page, signIn] = [await live('Members'), await live('Sign in')]
    await s.ok('POST', '/member-group', { name: 'Friends' })
    const greeting = crypto.randomUUID()
    await s.ok('POST', '/dictionary', word(greeting, 'Hello'))

    const workspace = await s.opened()
    await s.ok('PUT', `/dictionary/${greeting}`, word(greeting, 'Good day'), workspace)
    await s.ok(
      'POST',
      `/document/${page}/public-access`,
      {
        memberUserNames: [],
        memberGroupNames: ['Friends'],
        loginDocument: { id: signIn },
        errorDocument: { id: signIn },
      },
      workspace,
    )
    await s.publishing(workspace)
    expect([await says(greeting), await guarded(page)]).toEqual(['Good day', true])

    const done = (await (
      await s.ok('POST', `${CHANGES}/${await newest()}/revert`, { toWorkspace: true })
    ).json()) as { workspace: string; left: string[] }
    expect([await says(greeting), await guarded(page)]).toEqual(['Hello', false])
    expect(done.left).toEqual([])
    await s.publishing(done.workspace)
    expect([await says(greeting), await guarded(page)]).toEqual(['Good day', true])
  })

  test('is not undone where the workspace can’t be made', async () => {
    s = await operationsSite()
    const page = await live('Page')
    const workspace = await s.opened()
    await s.change('document', page, 'Page changed', workspace)
    await s.publishing(workspace)
    const change = await newest()
    const after = await s.standing()

    const open = spyOn(WorkspaceRepository.prototype, 'open').mockImplementation(async () => {
      throw new Error('no workspace')
    })
    expectServerError('no workspace')
    try {
      const answer = await s.send('POST', `${CHANGES}/${change}/revert`, { toWorkspace: true })
      expect(answer.status).toBe(500)
    } finally {
      open.mockRestore()
    }
    expect(await s.standing()).toEqual(after)
    expect(await newest()).toBe(change)

    await s.ok('POST', `${CHANGES}/${change}/revert`, { toWorkspace: true })
    expect(await s.standing()).not.toEqual(after)
  })
})
