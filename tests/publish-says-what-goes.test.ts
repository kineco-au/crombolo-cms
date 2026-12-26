/**
 * Story 913: publishing a workspace asks about what it changed that is now in Main's recycle bin,
 * and says how many items go with each it deletes, asking again once there are more.
 */
import { describe, expect, test } from 'bun:test'
import { NodeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { closeSites, type Kind, WORKSPACES, workspaceSite } from './support/workspace-site.ts'

closeSites()

interface Asked {
  id: string
  kind: string
  title: string
  says: string
  loses?: string
  accept?: string
  pages?: number
}
interface Plan {
  toAccept: Asked[]
}
interface Losing {
  total: number
  hidden: number
  items: Array<{ name: string }>
}

const WORDS = {
  document: ['page', 'pages'],
  media: ['media item', 'media items'],
  element: ['Library item', 'Library items'],
} as const

async function site() {
  const s = await workspaceSite()
  const edit = async (kind: Kind, key: string, name: string, workspace?: string) =>
    expect(
      await s.status(
        s.h,
        'PUT',
        `${V1}/${kind}/${key}`,
        {
          ...s.body(kind, name, null),
          values:
            kind === 'media' ? [] : [{ alias: 'body', culture: null, segment: null, value: name }],
        },
        workspace,
      ),
    ).toBe(200)
  const bin = async (path: string, workspace?: string) =>
    expect(await s.status(s.h, 'PUT', `${V1}/${path}/move-to-recycle-bin`, {}, workspace)).toBe(200)
  const plan = async (workspace: string, who: Harness = s.h) => {
    const answer = await s.send(who, 'GET', `${WORKSPACES}/${workspace}/publish`)
    expect(answer.status, await answer.clone().text()).toBe(200)
    return (await answer.json()) as Plan
  }
  const publish = async (workspace: string, accept: string[] = []) => {
    const answer = await s.send(s.h, 'POST', `${WORKSPACES}/${workspace}/publish`, { accept })
    return {
      status: answer.status,
      blockers: ((await answer.json()) as { blockers?: string[] }).blockers ?? [],
    }
  }
  const inBin = async (key: string) =>
    (await new NodeRepository(s.h.server.db).byKey(key))?.trashed ?? null
  return { ...s, edit, bin, plan, publish, inBin }
}

describe(`what was changed is in the recycle bin (${dialectUnderTest})`, () => {
  for (const kind of ['document', 'media', 'element'] as const)
    for (const how of ['by itself', 'with what is above it'] as const)
      test(`${kind}, ${how}: asked about by name, and kept there once accepted`, async () => {
        const s = await site()
        const above = await s.folder(kind, 'Above')
        const key = await s.make(kind, 'Autumn', above)
        const own = await s.workspace('Own')
        await s.edit(kind, key, 'Winter', own)
        const folder = kind === 'element' ? 'element/folder' : kind
        await s.bin(how === 'by itself' ? `${kind}/${key}` : `${folder}/${above}`)

        const [asked, ...more] = (await s.plan(own)).toAccept
        expect(more).toEqual([])
        expect(asked).toMatchObject({
          id: `in-recycle-bin:${key}`,
          title: 'Winter is in the recycle bin',
          says: '"Winter" is in the recycle bin in Main; the workspace\'s changes to it are kept there.',
        })
        const refused = await s.publish(own)
        expect(refused.status).toBe(409)
        expect(refused.blockers).toEqual([`${asked?.says} Accept "in-recycle-bin" to go ahead.`])
        expect(await s.publish(own, ['in-recycle-bin'])).toMatchObject({ status: 200 })
        expect(await s.inBin(key)).toBe(true)
        expect(await s.nameOf(kind, key)).toBe('Winter')
      })

  test('nothing is asked where the workspace deletes it too, or made no change', async () => {
    const s = await site()
    const key = await s.make('document', 'Autumn', null)
    const other = await s.make('document', 'Other', null)
    const own = await s.workspace('Own')
    await s.edit('document', other, 'Another', own)
    await s.bin(`document/${key}`)
    expect((await s.plan(own)).toAccept).toEqual([])
    const gone = await s.make('document', 'Gone', null)
    const second = await s.workspace('Second')
    await s.edit('document', gone, 'Going', second)
    await s.bin(`document/${gone}`, second)
    await s.bin(`document/${gone}`)
    expect((await s.plan(second)).toAccept.map((one) => one.kind)).not.toContain('in-recycle-bin')
  })
})

describe(`what goes with what is deleted (${dialectUnderTest})`, () => {
  for (const kind of ['document', 'media'] as const)
    for (const how of ['deleted', 'moved to the recycle bin'] as const)
      test(`${kind} ${how}: counted at every level, and asked again once there is more`, async () => {
        const s = await site()
        const top = await s.make(kind, 'Gallery', null)
        const below = await s.make(kind, 'Below', top)
        await s.make(kind, 'Beside', top)
        await s.make(kind, 'Under', below)
        const own = await s.workspace('Own')
        if (how === 'deleted')
          expect(await s.status(s.h, 'DELETE', `${V1}/${kind}/${top}`, undefined, own)).toBe(200)
        else await s.bin(`${kind}/${top}`, own)

        const many = WORDS[kind][1]
        const [asked] = (await s.plan(own)).toAccept
        expect(asked).toMatchObject({
          id: `page-deleted:${top}`,
          title: 'Gallery deleted',
          loses: `3 ${many} go with it`,
          says: `"Gallery" is ${how}, with the 3 ${many} below it.`,
        })
        expect((await s.publish(own)).blockers).toEqual([
          `${asked?.says} Accept "page-deleted" to go ahead.`,
        ])

        const added = await s.make(kind, 'Added since', below)
        const again = await s.publish(own, [asked?.accept as string])
        expect(again.status).toBe(409)
        expect(again.blockers[0]).toContain(`with the 4 ${many} below it`)
        const [now] = (await s.plan(own)).toAccept
        expect(await s.publish(own, [now?.accept as string])).toMatchObject({ status: 200 })
        expect(await s.inBin(added)).toBe(how === 'deleted' ? null : true)
      })

  test('one moved out of it in the workspace stays, and one moved in goes', async () => {
    const s = await site()
    const top = await s.make('document', 'Top', null)
    const out = await s.make('document', 'Out', top)
    await s.make('document', 'Below out', out)
    const into = await s.make('document', 'Into', null)
    await s.make('document', 'Below into', into)
    await s.make('document', 'Stays below', top)
    const own = await s.workspace('Own')
    const move = async (key: string, target: string | null) =>
      expect(
        await s.status(
          s.h,
          'PUT',
          `${V1}/document/${key}/move`,
          { target: target ? { id: target } : null },
          own,
        ),
      ).toBe(200)
    await move(out, null)
    await move(into, top)
    await s.bin(`document/${top}`, own)
    const asked = (await s.plan(own)).toAccept.find((one) => one.id === `page-deleted:${top}`)
    expect(asked?.loses).toBe('3 pages go with it')
    expect(await s.publish(own, ['page-deleted'])).toMatchObject({ status: 200 })
    expect([await s.inBin(top), await s.inBin(into), await s.inBin(out)]).toEqual([
      true,
      true,
      false,
    ])
  })

  test('what the reader may not open is counted, and not named', async () => {
    const s = await site()
    const top = await s.make('document', 'Top', null)
    const open = await s.make('document', 'Open', top)
    const hush = await s.make('document', 'Hush', top)
    const own = await s.workspace('Own')
    const reader = await s.person('readers', [own], {
      permissions: [
        {
          $type: 'DocumentPermissionPresentationModel',
          document: { id: hush },
          verbs: ['Umb.Document.Update'],
        },
      ],
    })
    await s.bin(`document/${top}`, own)
    const [asked] = (await s.plan(own, reader)).toAccept
    expect(asked?.loses).toBe('2 pages go with it')
    const list = await s.send(
      reader,
      'GET',
      `${WORKSPACES}/${own}/losing?item=${encodeURIComponent(asked?.id as string)}`,
    )
    const losing = (await list.json()) as Losing
    expect([losing.total, losing.hidden]).toEqual([2, 1])
    expect(losing.items.map((one) => one.name)).toEqual(['Open'])
    expect(open).toBeTruthy()
  })
})
