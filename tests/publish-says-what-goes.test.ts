/**
 * Story 913: publishing a workspace asks about what it changed that is now in Main's recycle bin,
 * and says how many items go with each it deletes, asking again once there are more.
 */
import { describe, expect, test } from 'bun:test'
import { planWorkspaceMerge } from '@crombolo/content'
import { NodeRepository, type WorkspacePending } from '@crombolo/data'
import { agreedOf, stillTicked } from '../packages/backoffice-host/plugin/workspace-client.js'
import { lossRows } from '../packages/backoffice-host/plugin/workspace-losses-model.js'
import {
  acceptedWith,
  agreedByAll,
  agreedNow,
  lossesOf,
  shownLoss,
} from '../packages/server/src/workspace-acceptance.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { closeSites, type Kind, WORKSPACES, workspaceSite } from './support/workspace-site.ts'

closeSites()

const KEY = '9c4a7d1e-0913-4b2a-9f31-6d8e2c5a7b40'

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

  test('two published together: one puts it in the bin, the other changed it', async () => {
    const s = await site()
    const key = await s.make('document', 'Autumn', null)
    const first = await s.workspace('First')
    const second = await s.workspace('Second')
    await s.bin(`document/${key}`, first)
    await s.edit('document', key, 'Winter', second)
    const publish = async (accept: string[]) => {
      const answer = await s.send(s.h, 'POST', `${WORKSPACES}/publish`, {
        workspaces: [first, second],
        accept,
      })
      return [answer.status, await answer.text()] as const
    }
    const [status, said] = await publish(['page-deleted'])
    expect(status).toBeGreaterThanOrEqual(400)
    expect(said).toContain(
      'In \\"Second\\": once \\"First\\" is published, \\"Winter\\" is in the recycle bin in Main',
    )
    expect((await publish(['page-deleted', 'in-recycle-bin']))[0]).toBe(200)
    expect(await s.inBin(key)).toBe(true)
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
  test('someone looking round who may not open it is not told its name', async () => {
    const s = await site()
    const top = await s.make('document', 'Hush', null)
    await s.make('document', 'Below', top)
    const start = await s.make('document', 'Start', null)
    const own = await s.workspace('Own')
    await s.bin(`document/${top}`, own)
    const looker = await s.person('lookers', [], s.startingAt('document', start))
    await s.h.server.db.q.updateTable('workspace').set({ visibility: 'editors' }).execute()
    const answer = await s.send(looker, 'GET', `${WORKSPACES}/${own}/publish`)
    expect(answer.status).toBe(200)
    const said = await answer.text()
    expect(said).not.toContain('Hush')
    const [asked] = (JSON.parse(said) as Plan).toAccept
    expect(asked?.says).toBe(
      'An item you may not open is moved to the recycle bin, with the page below it.',
    )
  })
})

describe('what was accepted', () => {
  const lossesFor = (below: number) => {
    const pending = {
      key: KEY,
      nodeId: 7,
      name: 'Gallery',
      kind: 'delete',
      objectKind: 'media',
      targetParentId: null,
      sortOrder: null,
      baseParentId: 1,
      baseSortOrder: 0,
      baseEventId: null,
    } as WorkspacePending
    return lossesOf(
      planWorkspaceMerge([], [pending], new Map([[7, { parentId: 1, head: null }]]), {
        goesWith: new Map([[7, below]]),
      }),
      [],
    )
  }
  const accepted = (below: number, agreed: string[]) =>
    lossesFor(below).every((loss) => acceptedWith(loss, agreed))

  test('is kept as it was counted, for a request and a time, and asked again once it has grown', () => {
    const agreed = agreedNow(lossesFor(3), ['page-deleted'])
    expect(agreed).toEqual([`page-deleted:${KEY}@p0.m3.u0.l0`])
    expect([2, 3, 4].map((below) => accepted(below, agreed))).toEqual([true, true, false])
    // A page's own workflow accepts its deletion as it was approved.
    expect(agreedByAll(lossesFor(3), [], [], new Set([KEY]))).toEqual(agreed)
    expect(lossesFor(3).map((loss) => shownLoss(loss).accept)).toEqual(agreed)
    const none = agreedNow(lossesFor(0), ['page-deleted'])
    expect([0, 1].map((below) => accepted(below, none))).toEqual([true, false])
  })

  test('the back office sends as it was shown, and unticks what has grown', () => {
    const plan = (accept: string) => ({
      toAccept: [{ id: 'a', accept }, { id: 'b', accept: 'b' }, { id: 'c' }],
    })
    const was = { plan: plan('a@p3'), accepted: new Set(['a', 'c']) }
    expect(agreedOf(was.plan, was.accepted)).toEqual(['a@p3', 'c'])
    expect([...stillTicked(was, plan('a@p3'))]).toEqual(['a', 'c'])
    expect([...stillTicked(was, plan('a@p4'))]).toEqual(['c'])
    expect([...stillTicked(undefined, plan('a@p4'))]).toEqual([])
    // The dialogs tick a row of it.
    expect(lossRows(was.plan.toAccept).map((row) => row.accept)).toEqual(['a@p3', 'b', 'c'])
  })
})
