/**
 * Story 920: a refusal names only what whoever reads it may open, and says nothing of the command
 * line on a screen; and what an approver accepts is what they were shown.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { DocumentPermissions } from '@crombolo/core'
import { WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { callerAt } from '../packages/backoffice-host/plugin/api.js'
import { leftToAccept, scheduledAbout } from '../packages/backoffice-host/plugin/releases-model.js'
import { forScreen } from '../packages/backoffice-host/plugin/screen-words.js'
import { workspacesApi } from '../packages/backoffice-host/plugin/workspace-client.js'
import { toldWords } from '../packages/backoffice-host/plugin/workspace-go-live-model.js'
import { schedulingLines } from '../packages/backoffice-host/plugin/workspace-scheduling-model.js'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { make, releaseCall } from './support/releases.ts'
import { API, closeSites, type Site, site, type } from './support/waiting-workspaces.ts'
import {
  closeSites as closeWorkspaceSites,
  WORKSPACES,
  workspaceSite,
} from './support/workspace-site.ts'

closeWorkspaceSites()
const realFetch = globalThis.fetch
afterEach(async () => {
  globalThis.fetch = realFetch
  await closeSites()
})

const NOTE_TYPE = 'components/content-types/note.type.ts'
const NOTE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const note = pageType({
  name: 'Note',
  allowAtRoot: true,
  get allowChildren() {
    return [note]
  },
  properties: { body: { type: textstring, name: 'Body' } },
})
`
const SAID_ACCEPT = /Accept \\*"/

describe(`a type still in use (${dialectUnderTest}, story 920)`, () => {
  async function inUse() {
    const s = await workspaceSite({ [NOTE_TYPE]: NOTE })
    const noteType = await s.typeKey('note')
    const page = async (name: string, parent: string | null) => {
      const made = await s.send(s.h, 'POST', `${V1}/document`, {
        documentType: { id: noteType },
        template: null,
        parent: parent ? { id: parent } : null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      })
      expect(made.status, await made.clone().text()).toBe(201)
      return made.headers.get('umb-generated-resource') as string
    }
    const news = await page('News', null)
    await page('Offers', news)
    const secret = await page('Secret', null)
    await page('Takeover', secret)
    const key = await s.workspace('Tidy')
    const { id } = (await new WorkspaceRepository(s.h.server.db).byKey(key)) as { id: number }
    await new WorkspaceFileRepository(s.h.server.db).write(id, NOTE_TYPE, null)
    const who = await s.person('newsroom', [key], {
      ...s.startingAt('document', news),
      sections: [
        'Umb.Section.Content',
        'Crombolo.Section.Pages',
        'Umb.Section.Media',
        'Umb.Section.Library',
        'Crombolo.Section.Code',
      ],
    })
    const said = async (as: Harness, method: string, path: string, body?: unknown) =>
      (await s.send(as, method, `${WORKSPACES}/${key}/${path}`, body)).text()
    return { ...s, key, who, said, page, secret }
  }

  test('is refused by the names of what they may open, the rest counted', async () => {
    const s = await inUse()
    for (const [method, path, body] of [
      ['GET', 'publish'],
      ['GET', 'files'],
      ['POST', 'publish', { accept: ['type-retired'] }],
      ['POST', 'publish', { accept: ['type-retired'], rehearse: true }],
    ] as const) {
      const theirs = JSON.parse(await s.said(s.who, method, path, body))
      const told = JSON.stringify(theirs)
      expect(told, `${method} ${path}`).toContain(
        JSON.stringify(
          'The type "note" is removed, but 4 item(s) are made of it: "News", "Offers" and 2 you may not open. Change or delete them first, or keep the type.',
        ).slice(1, -1),
      )
      expect(told).not.toContain('Secret')
      expect(told).not.toContain('Takeover')
      expect(await s.said(s.h, method, path, body)).toContain(
        String.raw`4 item(s) are made of it: \"News\", \"Offers\", \"Secret\", \"Takeover\". Change`,
      )
    }
  })
})

/** A workspace that takes the type of the notes away, and changes a policy an approver decides. */
async function withoutNotes(s: Site) {
  const terms = await s.page('policy', 'Terms')
  const { key } = (await (
    await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name: 'Tidy' }), 201)
  ).json()) as { key: string }
  await s.ok(await s.edit(terms, 'Terms new', key, s.admin))
  const { id } = (await new WorkspaceRepository(s.db).byKey(key)) as { id: number }
  const files = new WorkspaceFileRepository(s.db)
  await files.write(id, NOTE_TYPE, null)
  await files.write(id, 'components/content-types/note.tsx', null)
  return { key, terms }
}

const decide = (s: Site, who: Harness, key: string, verb: string, body: unknown = {}) =>
  s.remote(who, 'POST', `approvals/workspaces/${key}/${verb}`, body)

describe(`a type in use as an approval publishes it (${dialectUnderTest}, story 920)`, () => {
  test('is counted where it is kept for more than one to read', async () => {
    const s = await site()
    const { key } = await withoutNotes(s)
    await s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/send`, {}), 201)
    await s.page('note', 'Takeover')
    const accept = ['type-retired', 'file-removed']
    await s.ok(await decide(s, s.people.legal, key, 'approve', { accept }))
    const { past } = await s.request(key, s.admin)
    expect(past[0]?.outcome).toContain('1 item(s) are made of it. Change or delete them first')
    const events = JSON.stringify(await s.events())
    expect(events).not.toContain('Takeover')
  })

  test('is said to whoever publishes an approved one by hand, not to who sent it', async () => {
    const s = await site()
    const { key, terms } = await withoutNotes(s)
    const made = await s.admin.post(`${V1}/user-group`, {
      name: 'newsroom',
      alias: 'newsroom',
      sections: ['Umb.Section.Content', 'Crombolo.Section.Pages', 'Crombolo.Section.Code'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: false,
      documentStartNode: { id: terms },
      mediaRootAccess: true,
      mediaStartNode: null,
      elementRootAccess: true,
      elementStartNode: null,
      documentBlueprintRootAccess: true,
      documentBlueprintStartNode: null,
      fallbackPermissions: Object.values(DocumentPermissions),
      permissions: [],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const who = await signInAsGroup(s.admin, 'newsroom')
    try {
      await s.ok(
        await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/members`, {
          userKey: await s.keyOf(who),
        }),
      )
      await s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/send`, { hold: true }), 201)
      // Nothing is made of the type yet, so it asks for nothing to be accepted (story 1166).
      await s.ok(await decide(s, s.people.legal, key, 'approve'))
      await s.page('note', 'Takeover')
      expect(await (await s.merge(s.admin, key)).text()).toContain('Takeover')
      for (const body of [{}, { rehearse: true }]) {
        const said = await (await s.merge(who, key, body)).text()
        expect(said).toContain('1 item(s) are made of it: 1 item you may not open.')
        expect(said).not.toContain('Takeover')
      }
    } finally {
      await who.db.close().catch(() => {})
    }
  })

  test('is counted in why one can’t go live at its time, and named to who publishes it', async () => {
    const s = await site()
    const { key } = (await (
      await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name: 'Tidy' }), 201)
    ).json()) as { key: string }
    const { id } = (await new WorkspaceRepository(s.db).byKey(key)) as { id: number }
    await new WorkspaceFileRepository(s.db).write(id, NOTE_TYPE, null)
    const at = new Date(Date.now() + 9 * 3600_000).toISOString()
    const accept = ['type-retired', 'file-removed']
    await s.ok(await s.merge(s.admin, key, { at, accept }))
    await s.page('note', 'Takeover')
    await s.admin.server.runScheduledWorkspaces(new Date(Date.now() + 5 * 60_000))
    const { goLive } = await s.viewOf(key, s.admin)
    expect(goLive?.state).toBe('cannot-publish')
    expect(goLive?.reason).toContain('1 item(s) are made of it')
    expect(goLive?.reason).not.toContain('Takeover')
    expect(await (await s.merge(s.admin, key, { accept })).text()).toContain('Takeover')
  })
})

describe('what a screen says of something to accept (story 920)', () => {
  const FROM = 'https://site.example/api'

  test('leaves out what the command line is told', () => {
    for (const [said, read] of [
      ['"A" is deleted. Accept "page-deleted" to go ahead.', '"A" is deleted.'],
      ['It goes. Accept "x:a.b" or "x" to go ahead.', 'It goes.'],
      ['It goes. Accept "x" to go ahead', 'It goes.'],
      [
        'Its order was changed. Accept "order-changed" to set it as the workspace has it.',
        'Its order was changed.',
      ],
      ['One goes. Accept "x" to go ahead. Two goes.', 'One goes. Two goes.'],
      ['Accept it again to go on.', 'Accept it again to go on.'],
      [undefined, undefined],
    ])
      expect(forScreen(said)).toBe(read as string)
  })

  test('a refusal is thrown without it, in its words and its body', async () => {
    const says = 'It goes. Accept "x" to go ahead.'
    const call = callerAt(() => FROM, {
      send: async () =>
        Response.json(
          { message: says, blockers: [says], more: { items: [says] }, n: 1 },
          { status: 409 },
        ),
    })
    const error = await call().catch((e) => e)
    expect(error.message).toBe('It goes.')
    expect(error.body).toEqual({
      message: 'It goes.',
      blockers: ['It goes.'],
      more: { items: ['It goes.'] },
      n: 1,
    })
  })

  test('an answer that is no refusal is read as it came', async () => {
    const body = { value: 'Accept "x" to go ahead.' }
    expect(await callerAt(() => FROM, { send: async () => Response.json(body) })()).toEqual(body)
  })

  test('one publishing action from Main says its reasons without it', async () => {
    const says = 'It goes. Accept "x" to go ahead.'
    const answer = (body: unknown, status: number) => {
      globalThis.fetch = (async () => Response.json(body, { status })) as unknown as typeof fetch
    }
    answer({ outcome: 'refused', reasons: [says], keptIn: null }, 200)
    expect((await workspacesApi.publishing('publish', {})).reasons).toEqual(['It goes.'])
    answer({ message: says }, 409)
    expect((await workspacesApi.publishing('publish', {})).reasons).toEqual(['It goes.'])
  })

  test('a reason kept for one with a time is shown without it', () => {
    const goLive = {
      at: '2090-01-03T00:00:00.000Z',
      by: { key: 'k', name: 'Sam' },
      reason: '"A" is deleted. Accept "page-deleted" to go ahead',
    }
    const release = { conflicts: [], says: [], workspaces: [], goLive }
    const shown = JSON.stringify([
      schedulingLines({ workspace: { goLive: { ...goLive, state: 'cannot-publish' } } }),
      schedulingLines({ workspace: { goLive: { ...goLive, state: 'not-published' } } }),
      toldWords({
        kind: 'not-published',
        goLiveAt: goLive.at,
        at: goLive.at,
        reason: goLive.reason,
      }),
      toldWords({
        kind: 'cannot-publish',
        goLiveAt: goLive.at,
        at: goLive.at,
        reason: goLive.reason,
      }),
      schedulingLines({ release: { ...release, state: 'cannot-publish' } }),
      schedulingLines({ release: { ...release, state: 'not-published' } }),
      scheduledAbout({
        kind: 'workspace',
        state: 'cannot-publish',
        changes: 1,
        waiting: 0,
        goLive,
      }),
    ])
    expect(shown.match(/is deleted\./g)).toHaveLength(7)
    expect(shown).not.toMatch(SAID_ACCEPT)
  })

  test('a release asks for what of its workspaces is not accepted yet, once each', () => {
    const one = { id: 'x:1', title: 'One', accept: 'x:1@p1m0b0l0' }
    const two = { id: 'x:2', title: 'Two', accept: 'x:2' }
    expect(
      leftToAccept([{ toAccept: [one, { ...two, accepted: true }] }, {}, { toAccept: [one, two] }]),
    ).toEqual([one, two])
  })
})

describe(`on the server (${dialectUnderTest}, story 920)`, () => {
  test('the interface still says how to accept, and the back office does not', async () => {
    const s = await workspaceSite()
    const page = await s.make('document', 'Autumn', null)
    const own = await s.workspace('Own')
    const gone = await s.send(s.h, 'PUT', `${V1}/document/${page}/move-to-recycle-bin`, {}, own)
    expect(gone.status).toBe(200)
    const raw = await s.send(s.h, 'POST', `${WORKSPACES}/${own}/publish`, { accept: [] })
    expect(await raw.text()).toContain(String.raw`Accept \"page-deleted\" to go ahead.`)
    const call = callerAt(() => WORKSPACES, {
      send: (url: string, init: RequestInit) => s.h.call(url, init),
    })
    const error = await call(`/${own}/publish`, { method: 'POST', body: { accept: [] } }).catch(
      (e) => e,
    )
    expect(error.status).toBe(409)
    expect(`${error.message} ${JSON.stringify(error.body)}`).not.toMatch(SAID_ACCEPT)
    expect(error.body.blockers[0]).toStartWith('"Autumn" is')
  })

  test('a workspace says which of what it asks was accepted as its time was set', async () => {
    const s = await workspaceSite()
    const page = await s.make('document', 'Autumn', null)
    const own = await s.workspace('Own')
    await s.send(s.h, 'PUT', `${V1}/document/${page}/move-to-recycle-bin`, {}, own)
    const asked = async () =>
      (
        (await (await s.send(s.h, 'GET', `${WORKSPACES}/${own}/publish`)).json()) as {
          toAccept: Array<{ accept: string; accepted?: true }>
        }
      ).toAccept[0]
    const before = await asked()
    expect(before?.accepted).toBeUndefined()
    const timed = await s.send(s.h, 'POST', `${WORKSPACES}/${own}/publish`, {
      at: new Date(Date.now() + 9 * 3600_000).toISOString(),
      accept: [before?.accept],
    })
    expect(timed.status, await timed.text()).toBe(200)
    expect((await asked())?.accepted).toBe(true)
  })

  test('a release publishes with what is ticked for its workspaces', async () => {
    const s = await site()
    const note = await s.page('note', 'Autumn')
    const key = await s.workspace('Own', [])
    await s.ok(
      await s.call(s.people.editor, 'PUT', `${V1}/document/${note}/move-to-recycle-bin`, {}, key),
    )
    const release = await make(s, s.people.editor, 'January', [key])
    const plan = await s.people.editor.json<{ toAccept: Array<{ accept: string }> }>(
      `${WORKSPACES}/${key}/publish`,
    )
    const publish = (accept: string[]) =>
      releaseCall(s, s.people.editor, 'POST', `${release.key}/publish`, { accept })
    expect((await publish([])).status).toBe(409)
    await s.ok(await publish(leftToAccept([plan]).map((loss: { accept: string }) => loss.accept)))
  })
})

describe(`what an approver accepts (${dialectUnderTest}, story 920)`, () => {
  interface Full {
    key: string
    stillToAccept: number
    toAccept: Array<{ id: string; accept: string; accepted: unknown; loses: string }>
  }
  const full = async (s: Site, key: string) =>
    (await (
      await s.ok(await s.remote(s.people.legal, 'GET', `approvals/workspaces/${key}`))
    ).json()) as Full

  test('is what they were shown: one that has grown since is not kept, and asked again', async () => {
    const s = await site({
      files: {
        'components/content-types/policy.type.ts': type('policy', 'Policy'),
      },
    })
    const terms = await s.page('policy', 'Terms')
    const { key } = (await (
      await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name: 'Tidy' }), 201)
    ).json()) as { key: string }
    await s.ok(await s.edit(terms, 'Terms new', key, s.admin))
    const { id } = (await new WorkspaceRepository(s.db).byKey(key)) as { id: number }
    const path = 'components/content-types/policy.tsx'
    await new WorkspaceFileRepository(s.db).write(id, path, null)
    await s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/send`, {}), 201)

    const shown = await full(s, key)
    const [loss] = shown.toAccept
    expect(loss?.id).toBe(`file-removed:${path}`)
    const mine = { item: loss?.id, mark: 'accepted' }
    const back = (body: unknown) =>
      s.call(s.people.legal, 'POST', `${API}/approvals/workspace/${shown.key}/mark`, body)
    const remote = (body: unknown) => decide(s, s.people.legal, key, 'mark', body)

    await s.page('policy', 'Returns')
    for (const mark of [back, remote]) {
      const refused = await mark({ ...mine, accept: loss?.accept })
      const said = await refused.text()
      expect(refused.status, said).toBe(409)
      expect(said).toContain('2 pages lose their template')
      expect(said).not.toMatch(SAID_ACCEPT)
      expect(await full(s, key)).toMatchObject({ stillToAccept: 1, toAccept: [{ accepted: null }] })
    }

    // As it stands now, it is kept; taken off, whatever was shown.
    const now = (await full(s, key)).toAccept[0]
    expect(now?.accept).not.toBe(loss?.accept)
    const kept = (await (await s.ok(await back({ ...mine, accept: now?.accept }))).json()) as Full
    expect(kept.stillToAccept).toBe(0)
    await s.ok(await back({ item: loss?.id, mark: null, accept: loss?.accept }))
    // One that says nothing of what was shown is as before.
    expect((await (await s.ok(await remote(mine))).json()) as Full).toMatchObject({
      stillToAccept: 0,
    })
  })
})
