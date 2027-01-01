/** Story 1302: an item that isn't as a change left it, though what came after is undone, is named with what is different. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentRepository, WorkspaceRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, signInAsGroup, V1 } from './support/harness.ts'
import { undo } from './support/undone.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

describe(`what is different where a change can’t be reverted (${dialectUnderTest}, story 1302)`, () => {
  let s: OperationsSite
  let login: string
  let group: string
  beforeAll(async () => {
    s = await operationsSite()
    login = await s.make('document', 'Sign in', null)
    group = s.fresh('Group')
    await s.ok('POST', '/member-group', { name: group })
  })
  afterAll(() => s.close())

  type Kind = 'document' | 'media' | 'element'
  const changed = async (act: (workspace: string) => Promise<unknown>) => {
    const here = await s.opened()
    await act(here)
    await s.publishing(here)
    return (await s.read<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id as string
  }
  const title = async (kind: Kind, key: string, value: string, here: string) => {
    const now = await s.read<object>(`/${kind}/${key}`, here)
    const values = [{ alias: 'title', culture: null, segment: null, value }]
    await s.ok('PUT', `/${kind}/${key}`, { ...now, values }, here)
  }
  const close = (key: string, here: string) =>
    s.ok(
      'POST',
      `/document/${key}/public-access`,
      {
        memberUserNames: [],
        memberGroupNames: [group],
        loginDocument: { id: login },
        errorDocument: { id: login },
      },
      here,
    )
  /** An item changed twice, and the second undone by a change that does `more` as well. */
  const undoneWith = async (
    kind: Kind,
    more: (key: string, here: string) => Promise<unknown>,
    /** What the first change does beside its new name. */
    left: (key: string, here: string) => Promise<unknown> = async () => {},
  ): Promise<{ first: string; name: string; served: string | undefined }> => {
    const key = await s.make(kind, s.fresh('Was'), null)
    const name = s.fresh('Offers')
    const first = await changed(async (here) => {
      await s.change(kind, key, name, here)
      await left(key, here)
    })
    const second = await changed((here) => s.change(kind, key, s.fresh('Then'), here))
    const { change } = await undo(s.h, second)
    await s.ok('POST', `${BACKOFFICE}/crombolo/api/workspaces/${change?.key}/editable`, {})
    await more(key, change?.key as string)
    await s.publishing(change?.key as string, ['publishes-shared-draft'])
    return { first, name, served: (await s.standing())[key]?.served?.name }
  }
  const said = async (change: string) => {
    const answer = await s.send('POST', `${CHANGES}/${change}/revert`, {})
    expect(answer.status).toBe(409)
    const { message } = (await answer.json()) as { message: string }
    const { says } = await s.read<{ says: string[] }>(`${CHANGES}/${change}/revert`)
    expect(says.join(' ')).toBe(message)
    return message
  }

  test('who may see it', async () => {
    const { first, name } = await undoneWith('document', close)
    expect(await said(first)).toBe(
      `Can't be reverted: who can see "${name}" has changed since. Put that back first, then revert.`,
    )
  })

  for (const kind of ['document', 'media', 'element'] as const)
    test(`the name of a ${kind}`, async () => {
      const now = s.fresh('Renamed')
      const { first } = await undoneWith(kind, async (key, here) => {
        const item = await s.read<{ variants: object[] }>(`/${kind}/${key}`, here)
        const variants = item.variants.map((variant) => ({ ...variant, name: now }))
        await s.ok('PUT', `/${kind}/${key}`, { ...item, variants }, here)
      })
      expect(await said(first)).toBe(
        `Can't be reverted: the name of "${now}" has changed since. Put it back first, then revert.`,
      )
    })

  for (const kind of ['document', 'media'] as const)
    test(`the place of a ${kind}`, async () => {
      const into = await s.make(kind, s.fresh('Into'), null)
      const { first, name } = await undoneWith(kind, (key, here) =>
        s.ok('PUT', `/${kind}/${key}/move`, { target: { id: into } }, here),
      )
      expect(await said(first)).toBe(
        `Can't be reverted: "${name}" has been moved since. Move it back first, then revert.`,
      )
    })

  for (const kind of ['document', 'element'] as const)
    test(`the text of a ${kind}`, async () => {
      const { first, name } = await undoneWith(kind, (key, here) => title(kind, key, 'More', here))
      expect(await said(first)).toBe(
        `Can't be reverted: "${name}" has changed since. Put it back first, then revert.`,
      )
    })

  for (const kind of ['document', 'element'] as const) {
    const down = (key: string, here: string) =>
      s.ok('PUT', `/${kind}/${key}/unpublish`, { cultures: null }, here)
    const again = (sentence: string) => `${sentence}, then revert.`

    test(`a ${kind} only unpublished since`, async () => {
      const { first, name } = await undoneWith(kind, down)
      expect(await said(first)).toBe(
        again(`Can't be reverted: "${name}" has been unpublished since. Publish it again first`),
      )
    })

    test(`a ${kind} moved to the recycle bin since is moved, and not unpublished`, async () => {
      const { first, name } = await undoneWith(kind, (key, here) =>
        s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, here),
      )
      expect(await said(first)).toBe(
        again(`Can't be reverted: "${name}" has been moved since. Move it back first`),
      )
    })

    test(`a ${kind} published since, where the change had unpublished it`, async () => {
      const up = async (key: string, here: string) => {
        const workspace = (await new WorkspaceRepository(s.db).byKey(here))?.id as number
        const { nodeState } = s.h.server.schema
        const pages = new DocumentRepository(s.db, { kind, nodeState }).inWorkspace(workspace)
        expect(await pages.bringBack(key, null)).toBeDefined()
      }
      const { first, name, served } = await undoneWith(kind, up, down)
      expect(served).toBe(name)
      expect(await said(first)).toBe(
        again(`Can't be reverted: "${name}" has been published since. Unpublish it first`),
      )
    })
  }

  test('more than one of them has a sentence for each', async () => {
    const into = await s.make('document', s.fresh('Into'), null)
    const { first, name } = await undoneWith('document', async (key, here) => {
      await close(key, here)
      await s.ok('PUT', `/document/${key}/move`, { target: { id: into } }, here)
      await title('document', key, 'More', here)
    })
    expect(await said(first)).toBe(
      [
        `Can't be reverted: who can see "${name}" has changed since. Put that back first, then revert.`,
        `Can't be reverted: "${name}" has been moved since. Move it back first, then revert.`,
        `Can't be reverted: "${name}" has changed since. Put it back first, then revert.`,
      ].join(' '),
    )
  })
  test('somebody who may not open it is not told what', async () => {
    const { first } = await undoneWith('document', close)
    const editor = await signInAsGroup(s.h, 'editor')
    const { items } = await s.h.json<{ items: Array<{ id: string; alias: string }> }>(
      `${V1}/user-group?take=100`,
    )
    const id = items.find(({ alias }) => alias === 'editor')?.id as string
    const group = await s.h.json<object>(`${V1}/user-group/${id}`)
    const only = { documentRootAccess: false, documentStartNode: { id: login } }
    await s.ok('PUT', `/user-group/${id}`, { ...group, ...only })
    for (const answer of [
      await editor.post(`${CHANGES}/${first}/revert`, {}),
      await editor.call(`${CHANGES}/${first}/revert`),
    ]) {
      expect(answer.status).toBe(403)
      expect(await answer.text()).not.toContain('since')
    }
  })
})
