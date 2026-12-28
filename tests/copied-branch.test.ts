/**
 * Story 990: a page copied with those below it is refused where one of them may not be read or
 * duplicated, saying how many and not which. Copied alone, or by whoever may, it is as before.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentPermissions as D } from '@crombolo/core'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, signInAsGroup, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'

setDefaultTimeout(120_000)

describe(`a branch copied (${dialectUnderTest})`, () => {
  let site: HostedContent
  let secret: string
  let top: string
  beforeAll(async () => {
    site = await hostedContent()
    top = await page('/Team')
    await page('/Team/Rota')
    secret = await page('/Team/Salaries')
    await page('/Team/Salaries/Bonuses')
  })
  afterAll(() => site?.close())

  const page = async (path: string) =>
    (
      await site.done<{ key: string }>('content-changes/new', {
        path,
        type: 'contentPage',
        sets: [],
      })
    ).key
  let count = 0
  /** Someone who may do all an administrator may, but for what is set on these pages. */
  const kept = async (from: Record<string, readonly string[]>) => {
    const alias = `copier-${++count}`
    const token = await site.person(alias, {
      granular: Object.entries(from).flatMap(([key, verbs]) =>
        verbs.map((permission) => ({ key, permission, context: 'Document' })),
      ),
    } as never)
    return { token, h: await signInAsGroup(site.h, alias, `${alias}-2@example.com`) }
  }
  const pages = async () =>
    Number(
      (
        await site.db.q
          .selectFrom('node')
          .select(({ fn }) => fn.countAll().as('n'))
          .where('text', 'in', ['Team (1)', 'Rota', 'Salaries', 'Bonuses'])
          .executeTakeFirstOrThrow()
      ).n,
    )
  const copy = async (
    who: Awaited<ReturnType<typeof kept>>['h'],
    includeDescendants: boolean,
    workspace?: string,
  ) => {
    const answer = await who.call(`${V1}/document/${top}/copy`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      body: JSON.stringify({ target: null, relateToOriginal: false, includeDescendants }),
    })
    return { status: answer.status, said: await answer.text() }
  }
  const command = async (token: string, more: object = {}) => {
    const answer = await site.ask(
      'POST',
      'content-changes/copy',
      { ref: '/Team', to: '/', descendants: true, ...more },
      token,
    )
    return { status: answer.status, said: await answer.text() }
  }
  const says = (answer: { status: number; said: string }, words: string, status = 403) => {
    expect(answer.said).not.toContain('Salaries')
    expect(answer.said).not.toContain('Bonuses')
    expect(answer.said).not.toContain(secret)
    expect(answer.said).toContain(words)
    expect(answer.status).toBe(status)
  }

  test('with pages they may not read: refused with how many, and nothing is copied', async () => {
    const { h } = await kept({ [secret]: [D.Duplicate] })
    const before = await pages()
    says(await copy(h, true), '2 pages below it, so nothing was copied')
    expect(await pages()).toBe(before)
    // The page alone is theirs to copy.
    expect((await copy(h, false)).status).toBe(201)
  })

  test('with one they may read and not duplicate', async () => {
    const bonuses = await site.db.q
      .selectFrom('node')
      .select('unique_id')
      .where('text', '=', 'Bonuses')
      .executeTakeFirstOrThrow()
    const { h } = await kept({ [String(bonuses.unique_id)]: [D.Read] })
    says(await copy(h, true), '1 page below it, so nothing was copied')
  })

  test('from the command line, a dry run too', async () => {
    const { token } = await kept({ [secret]: [D.Permissions] })
    says(await command(token, { dryRun: true }), '2 pages below it, so nothing was copied', 409)
    says(await command(token), '2 pages below it, so nothing was copied', 409)
  })

  test('in a workspace, by the pages it has there', async () => {
    const { h } = await kept({ [secret]: [D.Permissions] })
    const made = await h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Copies' })
    expect(made.status, await made.clone().text()).toBe(201)
    const { key } = (await made.json()) as { key: string }
    says(await copy(h, true, key), '2 pages below it, so nothing was copied')
  })

  test('by whoever may read and duplicate them all, it is copied whole', async () => {
    const before = await pages()
    expect((await copy(site.h, true)).status).toBe(201)
    expect(await pages()).toBeGreaterThanOrEqual(before + 3)
  })
})
