/**
 * Story 1010: a copy keeps the rule of what it was copied from, in Main and in a workspace, for
 * pages, media and pages made from a blueprint.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  DocumentRepository,
  MediaAccessRepository,
  NodeRepository,
  PublicAccessRepository,
} from '@crombolo/data'
import { exportBundle } from '@crombolo/transfer'
import { saysBlueprint } from '../packages/backoffice-host/plugin/blueprint-of-page.js'
import { typedIn } from '../packages/backoffice-host/plugin/publishing-editor-model.js'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, ORIGIN, signInAsGroup, V1 } from './support/harness.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

const FRIENDS = ['Friends']

describe(`a copy keeps the rule of its page (story 1010, ${dialectUnderTest})`, () => {
  let s: OperationsSite
  let signIn: string
  let open: string
  beforeAll(async () => {
    s = await operationsSite({ config: { deliveryApi: { enabled: true, publicAccess: true } } })
    signIn = await live('Sign in')
    open = await live('Open')
    for (const name of ['Friends', 'Staff']) await s.ok('POST', '/member-group', { name })
  })
  afterAll(() => s.close())

  const publish = (key: string, workspace?: string) =>
    s.ok('PUT', `/document/${key}/publish`, { publishSchedules: [{ culture: null }] }, workspace)
  const live = async (name: string, parent: string | null = null) => {
    const key = await s.make('document', name, parent)
    await publish(key)
    return key
  }
  const only = (key: string, groups: readonly string[], workspace?: string) =>
    s.ok(
      'POST',
      `/document/${key}/public-access`,
      {
        memberUserNames: [],
        memberGroupNames: groups,
        loginDocument: { id: signIn },
        errorDocument: { id: signIn },
      },
      workspace,
    )
  const copy = async (key: string, to: string | null, workspace?: string, below = true) =>
    s.keyOf(
      await s.ok(
        'POST',
        `/document/${key}/copy`,
        { target: to && { id: to }, relateToOriginal: false, includeDescendants: below },
        workspace,
      ),
    )
  /** The groups the page's own rule in Main names, and those of the one over it. */
  const rule = async (key: string) =>
    (await new PublicAccessRepository(s.db).ruleOf(key))?.memberGroups ?? null
  const over = async (key: string) =>
    (await new PublicAccessRepository(s.db).entryFor(key))?.memberGroupNames ?? null
  const below = async (key: string, workspace?: string) =>
    (await s.seen('document', workspace)).filter((page) => page.parent === key).map((p) => p.key)
  const served = async (key: string) =>
    (await s.h.server.fetch(new Request(`${ORIGIN}/umbraco/delivery/api/v2/content/item/${key}`)))
      .status
  /** Publishes with nothing accepted: whatever it asked would refuse it. */
  const publishes = (workspace: string) =>
    s.ok('POST', `${WORKSPACES}/${workspace}/publish`, { accept: [] })

  /** An open page with a members-only one below it, which has one below it too. */
  const branch = async () => {
    const top = await live(s.fresh('Top'), open)
    const members = await live(s.fresh('Members'), top)
    const under = await live(s.fresh('Under'), members)
    await only(members, FRIENDS)
    expect(await served(members)).toBe(401)
    return { top, members, under }
  }

  test('in Main, alone and with those below it', async () => {
    const { top, members } = await branch()
    const alone = await copy(members, open, undefined, false)
    expect(await rule(alone)).toEqual(FRIENDS)
    await publish(alone)
    expect(await served(alone)).toBe(401)

    const whole = await copy(top, open)
    const [inside] = await below(whole)
    expect(await rule(whole)).toBeNull()
    expect(await rule(inside as string)).toEqual(FRIENDS)
    for (const key of [whole, inside as string]) await publish(key)
    expect([await served(whole), await served(inside as string)]).toEqual([200, 401])
  })

  test('in a workspace, published with nothing asked, and undone', async () => {
    const { top, members } = await branch()
    const work = await s.opened()
    const whole = await copy(top, open, work)
    const alone = await copy(members, open, work, false)
    const [inside] = await below(whole, work)
    await publishes(work)
    expect(await rule(inside as string)).toEqual(FRIENDS)
    expect(await rule(alone)).toEqual(FRIENDS)
    expect([await served(whole), await served(inside as string), await served(alone)]).toEqual([
      200, 401, 401,
    ])
  })

  test('copied out from under a page whose rule it kept to', async () => {
    const { under, members } = await branch()
    const inMain = await copy(under, open)
    expect(await rule(inMain)).toEqual(FRIENDS)
    await publish(inMain)
    expect(await served(inMain)).toBe(401)
    const work = await s.opened()
    const there = await copy(under, open, work)
    await publishes(work)
    expect(await rule(there)).toEqual(FRIENDS)
    expect(await served(there)).toBe(401)
    // Beside it, the rule over both is enough.
    const beside = await copy(under, members)
    expect(await rule(beside)).toBeNull()
    expect(await over(beside)).toEqual(FRIENDS)
  })

  test('put under a rule of another page, it is for those of its own', async () => {
    const { under, members } = await branch()
    const staff = await live(s.fresh('Staff'), open)
    await only(staff, ['Staff'])
    for (const from of [under, members])
      expect(await over(await copy(from, staff))).toEqual(FRIENDS)
    const both = await live(s.fresh('Both'), open)
    await only(both, ['Staff', 'Friends'])
    expect(await over(await copy(under, both))).toEqual(FRIENDS)
    // An open page is for whoever may see where it goes.
    const plain = await live(s.fresh('Plain'), open)
    expect(await over(await copy(plain, staff))).toEqual(['Staff'])
  })

  test('by the rule the workspace has: one set, one changed and one taken off there', async () => {
    const work = await s.opened()
    const plain = await live(s.fresh('Plain'), open)
    await only(plain, ['Staff'], work)
    const set = await copy(plain, open, work)
    const { members } = await branch()
    await s.ok('DELETE', `/document/${members}/public-access`, undefined, work)
    const opened = await copy(members, open, work)
    await publishes(work)
    expect(await rule(set)).toEqual(['Staff'])
    expect(await rule(opened)).toBeNull()
  })

  test('one the workspace moves out from under a rule keeps it until that is published', async () => {
    const { under } = await branch()
    const work = await s.opened()
    await s.ok('PUT', `/document/${under}/move`, { target: { id: open } }, work)
    const copied = await copy(under, open, work)
    await publishes(work)
    expect(await over(copied)).toEqual(FRIENDS)
  })

  test('copied from the recycle bin, by where it was', async () => {
    const { under } = await branch()
    await s.ok('PUT', `/document/${under}/move-to-recycle-bin`)
    expect(await over(await copy(under, open))).toEqual(FRIENDS)
  })

  test('copied on to another workspace', async () => {
    const { members } = await branch()
    const [from, to] = [await s.opened(), await s.opened()]
    const copied = await copy(members, open, from, false)
    await s.ok('POST', `${WORKSPACES}/${from}/changes/copy`, { to, page: copied })
    await publishes(to)
    expect(await rule(copied)).toEqual(FRIENDS)
    expect(await served(copied)).toBe(401)
  })

  test('by somebody who may not set who may see a page', async () => {
    const { items } = await s.read<{ items: Array<{ id: string; alias: string }> }>(
      '/user-group?take=100',
    )
    const id = items.find((group) => group.alias === 'editor')?.id
    const group = await s.read<{ fallbackPermissions: string[] }>(`/user-group/${id}`)
    await s.ok('PUT', `/user-group/${id}`, {
      ...group,
      fallbackPermissions: group.fallbackPermissions.filter(
        (verb) => verb !== 'Umb.Document.PublicAccess',
      ),
    })
    const editor = await signInAsGroup(s.h, 'editor')
    const { members } = await branch()
    const as = async (path: string, body: unknown, workspace?: string) => {
      const answer = await editor.call(path, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        },
        body: JSON.stringify(body),
      })
      expect(answer.status, await answer.clone().text()).toBeLessThan(300)
      return answer
    }
    const work = ((await (await as(WORKSPACES, { name: 'Theirs' })).json()) as { key: string }).key
    const other = ((await (await as(WORKSPACES, { name: 'Other' })).json()) as { key: string }).key
    const made = s.keyOf(
      await as(
        `${V1}/document/${members}/copy`,
        { target: { id: open }, relateToOriginal: false, includeDescendants: true },
        work,
      ),
    )
    await as(`${WORKSPACES}/${work}/changes/copy`, { to: other, page: made })
    await as(`${WORKSPACES}/${other}/publish`, { accept: [] })
    expect(await rule(made)).toEqual(FRIENDS)
  })

  const blueprintOf = async (page: string, workspace?: string) =>
    s.keyOf(
      await s.ok(
        'POST',
        '/document-blueprint/from-document',
        { document: { id: page }, name: s.fresh('Blueprint'), parent: null },
        workspace,
      ),
    )

  test('a page made from a blueprint of one', async () => {
    const { members, under } = await branch()
    for (const place of ['Main', 'a workspace'])
      for (const from of [members, under]) {
        const workspace = place === 'Main' ? undefined : await s.opened()
        const answer = await s.h.call(`${V1}/document`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'crombolo-blueprint': await blueprintOf(from, workspace),
            ...(workspace ? { 'crombolo-workspace': workspace } : {}),
          },
          body: JSON.stringify(s.body('document', s.fresh('From it'), open)),
        })
        expect(answer.status, await answer.clone().text()).toBe(201)
        const made = s.keyOf(answer)
        if (workspace) await publishes(workspace)
        else await publish(made)
        expect(await rule(made)).toEqual(FRIENDS)
        expect(await served(made)).toBe(401)
      }
  })

  /** A page being made from `blueprint`, as the back office's publishing request sends it. */
  const startedFrom = (blueprint: string) => {
    const page = s.body('document', s.fresh('From it'), open) as unknown as {
      documentType: { id: string }
      values: unknown[]
      variants: unknown[]
    }
    const typed = typedIn({
      data: {
        ...page,
        unique: crypto.randomUUID(),
        documentType: { unique: page.documentType.id },
        template: null,
      },
      isNew: true,
      parent: { unique: open },
      at: `/umbraco/section/content/workspace/document/create/parent/document/${open}/${page.documentType.id}/blueprint/${blueprint}/invariant`,
    })
    return typed?.values as Record<string, unknown>
  }
  type Answered = {
    outcome: string
    pages: Array<{ key: string }>
    workspace: { key: string } | null
    reasons?: string[]
  }
  const asks = async (action: string, body: unknown, workspace?: string) =>
    (await (
      await s.ok('POST', `${BACKOFFICE}/crombolo/api/publishing/${action}`, body, workspace)
    ).json()) as Answered

  test.each([
    ['saved as a new workspace', 'save-draft', { into: { name: 'New' } }, false],
    ['saved in Main', 'save-draft', {}, false],
    ['published in Main', 'publish', {}, false],
    ['saved in the tab’s workspace', 'save-draft', {}, true],
  ] as const)(
    'a page made from a blueprint of one, %s (story 1135)',
    async (_, action, more, held) => {
      const { members, under } = await branch()
      for (const from of [members, under]) {
        const answer = await asks(
          action,
          { values: startedFrom(await blueprintOf(from)), ...more },
          held ? await s.opened() : undefined,
        )
        expect(answer.outcome, JSON.stringify(answer)).toBe('done')
        const made = answer.pages[0]?.key as string
        if (answer.workspace) await publishes(answer.workspace.key)
        else if (action === 'save-draft') await publish(made)
        expect(await served(made)).toBe(401)
        expect(await rule(made)).toEqual(FRIENDS)
      }
    },
  )

  test('nor is one saved as a new workspace whose blueprint is gone (story 1135)', async () => {
    const workspaces = async () => (await s.read<unknown[]>(WORKSPACES)).length
    const before = await workspaces()
    const answer = await asks('save-draft', {
      values: startedFrom(crypto.randomUUID()),
      into: { name: 'New' },
    })
    expect(answer.outcome).toBe('refused')
    expect(answer.reasons?.join()).toContain('no longer there')
    expect(await workspaces()).toBe(before)
  })

  test.each([
    ['into a new workspace', 'save-draft', { into: { name: 'New' } }, false],
    ['into Main', 'save-draft', {}, false],
    ['published in Main', 'publish', {}, false],
    ['into the tab’s workspace', 'save-draft', {}, true],
    ['published in the tab’s workspace', 'publish', {}, true],
  ] as const)(
    'a dry run says that its blueprint is gone, as the save does: %s (story 1144)',
    async (_, action, more, held) => {
      const { members } = await branch()
      const workspace = held ? await s.opened() : undefined
      const tried = (blueprint: string, dryRun: boolean) =>
        asks(action, { values: startedFrom(blueprint), ...more, dryRun }, workspace)
      const gone = crypto.randomUUID()
      const dry = await tried(gone, true)
      expect(dry).toMatchObject({ outcome: 'refused', dryRun: true })
      expect(dry.reasons?.join()).toContain('no longer there')
      expect(dry.reasons).toEqual((await tried(gone, false)).reasons)
      expect(await tried(await blueprintOf(members), true)).toMatchObject({ outcome: 'done' })
    },
  )

  test('a blueprint’s id that isn’t one is a 400 (story 1144)', async () => {
    for (const id of ['nonsense', `${crypto.randomUUID()}x`]) {
      const values = { ...startedFrom(crypto.randomUUID()), blueprint: { id } }
      for (const dryRun of [true, false])
        for (const action of ['save-draft', 'publish']) {
          const answer = await s.h.call(`${BACKOFFICE}/crombolo/api/publishing/${action}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ values, dryRun }),
          })
          expect(answer.status, `${action} ${dryRun}`).toBe(400)
          expect(await answer.text()).toContain('blueprint')
        }
      for (const path of ['/document', '/document/create-and-publish']) {
        const answer = await s.h.call(`${V1}${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'crombolo-blueprint': id },
          body: JSON.stringify({ ...s.body('document', s.fresh('From it'), open), cultures: [] }),
        })
        expect(answer.status, path).toBe(400)
        expect(await answer.text()).toContain('blueprint')
      }
    }
  })

  test('a blueprint is named where its sign-in page can’t go, and goes with it to another site', async () => {
    const { members } = await branch()
    const other = await live(s.fresh('Other sign in'))
    await s.ok('PUT', `/document/${members}/public-access`, {
      memberUserNames: [],
      memberGroupNames: FRIENDS,
      loginDocument: { id: other },
      errorDocument: { id: other },
    })
    const name = s.fresh('Blueprint')
    const from = { document: { id: members }, name, parent: null }
    const key = s.keyOf(await s.ok('POST', '/document-blueprint/from-document', from))
    await s.ok('DELETE', `/document/${members}/public-access`)
    await s.refused(
      JSON.stringify(`the blueprint "${name}". Delete that blueprint first.`).slice(1, -1),
      'PUT',
      `/document/${other}/move-to-recycle-bin`,
    )
    const { set } = await exportBundle(s.db, {
      roots: [(await new NodeRepository(s.db).byKey(key)) as never],
      asGiven: [key],
      descendants: false,
      snapshot: 'drafts',
      blueprints: true,
      withBlobs: false,
      siteName: 'source',
      nodeId: 'source',
    })
    expect(set.nodes.find((node) => node.key === key)?.access?.memberGroups).toEqual(FRIENDS)
    await s.ok('DELETE', `/document-blueprint/${key}`)
    await s.ok('PUT', `/document/${other}/move-to-recycle-bin`)
  })

  test('a page whose blueprint is gone is not made, as nothing says who it is for', async () => {
    const answer = await s.h.call(`${V1}/document`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'crombolo-blueprint': crypto.randomUUID() },
      body: JSON.stringify(s.body('document', s.fresh('From it'), open)),
    })
    expect(answer.status).toBe(400)
    expect(await answer.text()).toContain('no longer there')
  })

  test('the back office says which blueprint a new page is started from', () => {
    const at = (id: string) =>
      `/umbraco/section/content/workspace/document/create/parent/document-root/null/${id}/blueprint/${id}/invariant`
    const key = crypto.randomUUID()
    const sent = (path: string, method: string, from: string) =>
      saysBlueprint(new Request(`${ORIGIN}${V1}${path}`, { method }), from).headers.get(
        'crombolo-blueprint',
      )
    expect(sent('/document', 'POST', at(key))).toBe(key)
    expect(sent('/document/validate', 'POST', at(key))).toBeNull()
    expect(sent('/document', 'POST', at(key).replace('/blueprint/', '/x/'))).toBeNull()
  })

  test('media, with who may see each', async () => {
    const [folder, elsewhere] = [
      await s.make('media', s.fresh('Private')),
      await s.make('media', s.fresh('Elsewhere')),
    ]
    const inside = await s.make('media', s.fresh('Inside'), folder)
    const access = new MediaAccessRepository(s.db)
    const only = {
      publicRead: false,
      groups: [{ name: 'Friends', read: true, write: false }],
      newRead: null,
      newWrite: null,
    }
    await access.save({ nodeKey: folder, ...only })
    await access.setItemAccess(inside, { readPolicy: 'members', writePolicy: 'inherit' })
    const media = new DocumentRepository(s.db, {
      kind: 'media',
      nodeState: s.h.server.schema.nodeState,
    })
    const copyOf = async (key: string, to: string | null) =>
      (await media.copy(key, to, { includeDescendants: true })) as string
    const whole = await copyOf(folder, elsewhere)
    expect((await access.byNodeKey(whole))?.groups).toEqual(only.groups)
    const [child] = (await media.children(whole, 0, 10)).items
    expect((await access.itemAccess(child?.key as string))?.readPolicy).toBe('members')
    expect(await access.byNodeKey(child?.key as string)).toBeUndefined()
    const out = await copyOf(inside, elsewhere)
    expect(await access.byNodeKey(out)).toMatchObject({ publicRead: false, groups: only.groups })
    expect(await access.byNodeKey(await copyOf(inside, folder))).toBeUndefined()
  })
})
