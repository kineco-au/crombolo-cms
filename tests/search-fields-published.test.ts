/**
 * Story 1119: a page type's search fields are changed in a workspace alone, so the server that
 * publishes them goes by them at once.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { publishedAs, undo } from './support/undone.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

const SEO = `${BACKOFFICE}/crombolo/api/seo`

describe(`a page type's search fields, published (${dialectUnderTest}, story 1119)`, () => {
  let s: OperationsSite
  let page: string
  beforeAll(async () => {
    s = await operationsSite()
    page = await s.make('document', 'Words')
  }, 120_000)
  afterAll(() => s.close())

  const told = async () =>
    (await s.read<{ meta: { description: { value?: string } } }>(`${SEO}/preview?document=${page}`))
      .meta.description.value ?? null
  /** A workspace that has the type's pages described as `description` says. */
  const described = async (description: string) => {
    const workspace = await s.opened()
    await s.ok(
      'PUT',
      `${SEO}/type`,
      { contentType: 'contentPage', seo: { description } },
      workspace,
    )
    return workspace
  }

  test('by a workspace, and then by its undo', async () => {
    const was = await told()
    const workspace = await described('About {title}')
    expect(await told()).toBe(was)
    await s.publishing(workspace)
    expect(await told()).toBe('About Words')
    const { change } = await undo(s.h, await publishedAs(s.h, workspace))
    expect(await told()).toBe('About Words')
    await s.publishing(change?.key as string)
    expect(await told()).toBe(was)
  })

  test('by a workspace at its time', async () => {
    const at = new Date(Date.now() + 3_600_000)
    const workspace = await described('Later {title}')
    await s.ok('POST', `${WORKSPACES}/${workspace}/publish`, { at: at.toISOString() })
    const was = await told()
    expect(was).not.toBe('Later Words')
    await s.h.server.runScheduledWorkspaces(new Date(at.getTime() + 1000))
    expect(await told()).toBe('Later Words')
  })
})
