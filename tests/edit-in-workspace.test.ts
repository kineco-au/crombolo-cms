/**
 * Story 1114: what *Edit in workspace* asks the server. The workspaces the person may work in
 * that can still be changed, those already changing the item first (`GET workspaces/save-choices`),
 * and a new one under a name nobody's open workspace has (`POST workspaces` with `free`).
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { SYSTEM_CONTENT_TYPE_KEYS } from '@crombolo/core'
import { WorkspaceRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { inMain, inWorkspace } from './support/in-main.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

interface Listed {
  workspaces: Array<{ key: string; name: string; changesThis: boolean }>
}

const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})

const menu = (name: string) => ({
  documentType: { id: SYSTEM_CONTENT_TYPE_KEYS.Menu },
  parent: null,
  values: [],
  variants: [{ culture: null, segment: null, name }],
})

async function site() {
  const admin = await signedInServer()
  open.push(admin)
  const editor = await signInAsGroup(admin, 'editor')
  open.push(editor)
  const opened = async (who: Harness, body: Record<string, unknown>) => {
    const response = await who.post(WORKSPACES, body)
    expect(response.status, await response.clone().text()).toBe(201)
    return (await response.json()) as { key: string; name: string }
  }
  const footer = await inMain(admin, async (main) => {
    const made = await main.post(`${V1}/element`, menu('Footer'))
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  })
  const change = async (who: Harness, workspace: string) => {
    const saved = await inWorkspace(who, workspace).put(`${V1}/element/${footer}`, {
      values: [],
      variants: [{ culture: null, segment: null, name: `Footer in ${workspace.slice(0, 4)}` }],
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
  }
  const listed = async (who: Harness) =>
    (
      await who.json<Listed>(
        `${WORKSPACES}/save-choices?kind=library&item=${footer}&workspaces=true`,
      )
    ).workspaces.map((w) => [w.name, w.changesThis])
  return { admin, editor, opened, change, listed, footer }
}

describe(`the workspaces offered (${dialectUnderTest}, story 1114)`, () => {
  test('those that already change the item come first, then the rest, each newest first', async () => {
    const s = await site()
    await s.opened(s.admin, { name: 'Autumn' })
    const spring = await s.opened(s.admin, { name: 'Spring' })
    await s.opened(s.admin, { name: 'Harbour' })
    const summer = await s.opened(s.admin, { name: 'Summer' })
    await s.change(s.admin, spring.key)
    await s.change(s.admin, summer.key)
    expect(await s.listed(s.admin)).toEqual([
      ['Summer', true],
      ['Spring', true],
      ['Harbour', false],
      ['Autumn', false],
    ])
  })

  test('whose each is, as In workspaces on the item says it to the same person (story 1349)', async () => {
    const s = await site()
    const spring = await s.opened(s.admin, { name: 'Spring' })
    await s.change(s.admin, spring.key)
    const me = (await s.editor.json<{ id: string }>(`${V1}/user/current`)).id
    const shared = await s.admin.post(`${WORKSPACES}/${spring.key}/members`, { userKey: me })
    expect(shared.status, await shared.clone().text()).toBeLessThan(300)
    for (const [who, mine] of [
      [s.admin, true],
      [s.editor, false],
    ] as const) {
      const { workspaces } = await who.json<{
        workspaces: Array<{ mine: boolean; owner: string; changesThis: boolean }>
      }>(`${WORKSPACES}/save-choices?kind=library&item=${s.footer}&workspaces=true`)
      const touched = await who.json<{ mine: Array<{ owner: string; owned: boolean }> }>(
        `${WORKSPACES}/touched/${s.footer}`,
      )
      expect(workspaces).toMatchObject([{ mine, changesThis: true, owner: touched.mine[0]?.owner }])
      expect(touched.mine[0]?.owned).toBe(mine)
    }
  })

  test('one scheduled is not offered, nor is somebody else’s', async () => {
    const s = await site()
    const spring = await s.opened(s.admin, { name: 'Spring' })
    await s.opened(s.admin, { name: 'Autumn' })
    await s.change(s.admin, spring.key)
    const scheduled = await s.admin.post(`${WORKSPACES}/${spring.key}/publish`, {
      accept: [],
      at: new Date(Date.now() + 86_400_000).toISOString(),
    })
    expect(scheduled.status, await scheduled.clone().text()).toBe(200)
    expect(await s.listed(s.admin)).toEqual([['Autumn', false]])
    expect(await s.listed(s.editor)).toEqual([])
  })
})

describe(`a new workspace under a free name (${dialectUnderTest}, story 1114)`, () => {
  test('takes the name, and a number where an open one has it, whoever’s and whatever its case', async () => {
    const s = await site()
    const named = async (who: Harness, name: string) =>
      (await s.opened(who, { name, free: true })).name
    expect(await named(s.admin, 'Summer offer')).toBe('Summer offer')
    expect(await named(s.editor, 'summer offer')).toBe('summer offer 2')
    expect(await named(s.admin, 'Summer offer')).toBe('Summer offer 3')
    // Without it a name is taken as it is given, as before.
    expect((await s.opened(s.admin, { name: 'Summer offer' })).name).toBe('Summer offer')
  })

  test('a name given back is free again, Main’s own is never given, and one too long is cut', async () => {
    const s = await site()
    const first = await s.opened(s.admin, { name: 'Menus', free: true })
    expect((await s.admin.del(`${WORKSPACES}/${first.key}`)).status).toBeLessThan(300)
    expect((await s.opened(s.admin, { name: 'Menus', free: true })).name).toBe('Menus')
    expect((await s.opened(s.admin, { name: 'Main', free: true })).name).toBe('Main 2')
    const long = 'n'.repeat(255)
    expect((await s.opened(s.admin, { name: long, free: true })).name).toBe(long)
    const cut = (await s.opened(s.admin, { name: long, free: true })).name
    expect([cut.length, cut.slice(-3)]).toEqual([255, 'n 2'])
    expect(await new WorkspaceRepository(s.admin.server.db).openNamed(cut)).toBeDefined()
  })
})
