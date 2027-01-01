/**
 * Story 893: what a workspace holds is read, and put live, only by those who may use it, and its
 * changes give the values of an item only to who may open that item.
 */
import { describe, expect, test } from 'bun:test'
import { DocumentPermissions as D } from '@crombolo/core'
import { pageVersion } from '../packages/server/src/undo.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, V1 } from './support/harness.ts'
import { remoteAs } from './support/remote-as.ts'
import { closeSites, type Kind, WORKSPACES, workspaceSite } from './support/workspace-site.ts'

closeSites()

const HISTORY = `${BACKOFFICE}/crombolo/api/history/content`
const MEDIA_HISTORY = `${BACKOFFICE}/crombolo/api/media-history`

interface Version {
  id: string
  where?: 'main' | 'workspace'
}
interface Field {
  field: string
  mine?: unknown
}

async function site(files?: Record<string, string>) {
  const s = await workspaceSite(files)
  const read = async <T>(who: Harness, path: string, workspace?: string, expected = 200) => {
    const answer = await s.send(who, 'GET', path, undefined, workspace)
    expect(answer.status, `${path}: ${await answer.clone().text()}`).toBe(expected)
    return (await answer.json()) as T
  }
  const edit = async (kind: Kind, key: string, name: string, text: string, workspace?: string) =>
    expect(
      await s.status(
        s.h,
        'PUT',
        `${V1}/${kind}/${key}`,
        {
          ...s.body(kind, name, null),
          values:
            kind === 'media' ? [] : [{ alias: 'body', culture: null, segment: null, value: text }],
        },
        workspace,
      ),
    ).toBe(200)
  const historyOf = (kind: Kind, key: string) =>
    kind === 'media' ? `${MEDIA_HISTORY}/${key}/history` : `${HISTORY}/${key}/history`
  /** The newest version the workspace saved of an item. */
  const versionIn = async (kind: Kind, key: string, workspace: string) =>
    (await read<{ versions: Version[] }>(s.h, historyOf(kind, key), workspace)).versions.find(
      (v) => v.where === 'workspace',
    )?.id as string
  return { ...s, read, edit, historyOf, versionIn }
}

/** Every way to a version by its number, with how it answers whoever may use its workspace. */
const waysTo = (kind: 'document' | 'element' | 'media', key: string, version: string) => {
  if (kind === 'media') {
    const at = `${MEDIA_HISTORY}/${key}`
    return [
      ['GET', `${at}/compare?from=${version}`],
      ['GET', `${at}/versions/${version}`],
      ['GET', `${at}/versions/${version}/plan`],
      ['POST', `${at}/versions/${version}/rollback`],
      ['DELETE', `${at}/versions/${version}`],
    ] as const
  }
  return [
    ['GET', `${V1}/${kind}-version/${version}`],
    ['GET', `${HISTORY}/${key}/compare?from=${version}`],
    ['GET', `${HISTORY}/versions/${version}/rolls-back`],
    ['POST', `${HISTORY}/versions/${version}/plan`],
    ['POST', `${HISTORY}/versions/${version}/rollback`],
    ['PUT', `${V1}/${kind}-version/${version}/prevent-cleanup?preventCleanup=true`],
    ['POST', `${V1}/${kind}-version/${version}/rollback`],
  ] as const
}

describe(`a version a workspace saved (${dialectUnderTest})`, () => {
  for (const kind of ['document', 'element', 'media'] as const)
    test(`${kind}: is not found by its number outside it, by anyone`, async () => {
      const s = await site()
      const key = await s.make(kind, 'In Main', null)
      const sale = await s.workspace('Sale')
      const other = await s.workspace('Other')
      const outsider = await s.person('outsiders', [other])
      await s.edit(kind, key, 'Not out yet', 'secret', sale)
      const version = await s.versionIn(kind, key, sale)
      expect(version).toBeTruthy()

      const asked: Array<[string, Harness, string | undefined]> = [
        ['outsider', outsider, undefined],
        ['outsider in another', outsider, other],
        ['administrator', s.h, undefined],
      ]
      const said: string[] = []
      for (const [who, person, where] of asked)
        for (const [method, path] of waysTo(kind, key, version)) {
          // Refused in any workspace, whatever is asked for: media's versions are deleted in Main.
          if (method === 'DELETE' && where) continue
          const answer = await s.send(
            person,
            method,
            path,
            method === 'GET' ? undefined : {},
            where,
          )
          if (answer.status !== 404 || (await answer.text()).includes('Not out yet'))
            said.push(`${who} ${method} ${path}: ${answer.status}`)
        }
      expect(said).toEqual([])
      expect(await s.nameOf(kind, key)).toBe('In Main')
      expect(await pageVersion(s.h.server.db, version)).toBeUndefined()

      const listed = await s.read<{ versions: Version[] }>(outsider, s.historyOf(kind, key))
      expect(listed.versions.map((v) => v.id)).not.toContain(version)
      if (kind !== 'media')
        expect(
          (
            await s.read<{ items: Version[] }>(
              outsider,
              `${V1}/${kind}-version?${kind}Id=${key}&skip=0&take=50`,
            )
          ).items.map((v) => v.id),
        ).not.toContain(version)
    }, 60_000)

  for (const kind of ['document', 'element'] as const)
    test(`${kind}: is shown, compared and kept in it, by whoever may open it (story 959)`, async () => {
      const s = await site()
      const key = await s.make(kind, 'In Main', null)
      const sale = await s.workspace('Sale')
      const member = await s.person('members', [sale])
      await s.edit(kind, key, 'Not out yet', 'secret', sale)
      const version = await s.versionIn(kind, key, sale)
      for (const path of [
        `${V1}/${kind}-version/${version}`,
        `${HISTORY}/${key}/compare?from=${version}`,
      ])
        expect(JSON.stringify(await s.read(member, path, sale)), path).toContain('secret')
      const kept = async () =>
        (
          await s.read<{ versions: Array<Version & { kept: boolean }> }>(
            member,
            s.historyOf(kind, key),
            sale,
          )
        ).versions.find((v) => v.id === version)?.kept
      for (const keep of [true, false]) {
        const path = `${V1}/${kind}-version/${version}/prevent-cleanup?preventCleanup=${keep}`
        expect(await s.status(member, 'PUT', path, undefined, sale)).toBe(200)
        expect(await kept()).toBe(keep)
      }
    }, 60_000)

  test('is not found over the remote protocol, by a member either, from Main', async () => {
    const s = await site()
    const sale = await s.workspace('Sale')
    const people = {
      member: await remoteAs(await s.person('members', [sale])),
      outsider: await remoteAs(await s.person('outsiders', [])),
      administrator: await remoteAs(s.h),
    }
    const said: string[] = []
    for (const kind of ['document', 'element', 'media'] as const) {
      const key = await s.make(kind, 'In Main', null)
      await s.edit(kind, key, 'Not out yet', 'secret', sale)
      const version = await s.versionIn(kind, key, sale)
      const at = `${kind === 'media' ? `media-items/${key}` : 'content'}/versions/${version}`
      for (const [who, remote] of Object.entries(people))
        for (const [method, path, body] of [
          ['GET', at],
          ...(kind === 'media' ? [] : ([['GET', `${at}?diff=true`]] as const)),
          kind === 'media' ? ['GET', `${at}/plan`] : ['POST', `${at}/plan`, {}],
          ['POST', `${at}/rollback`, {}],
          kind === 'media' ? ['DELETE', at] : ['PUT', `${at}/keep`, { keep: true }],
        ] as Array<[string, string, unknown?]>) {
          const answer = await remote(path, method, body)
          // Main takes no media put back, so it answers that before any version is looked for.
          const refused = kind === 'media' && method === 'POST' ? 409 : 404
          if (answer.status !== refused || (await answer.text()).includes('Not out yet'))
            said.push(`${who} ${kind} ${method} ${path}: ${answer.status}`)
        }
      expect(await s.nameOf(kind, key)).toBe('In Main')
    }
    expect(said).toEqual([])
  }, 60_000)

  test('is read, compared and restored in it by whoever works there', async () => {
    const s = await site()
    for (const kind of ['document', 'element', 'media'] as const) {
      const key = await s.make(kind, 'In Main', null)
      const sale = await s.workspace(`Sale of ${kind}`)
      const member = await s.person(`${kind}Members`, [sale])
      await s.edit(kind, key, 'Not out yet', 'secret', sale)
      const version = await s.versionIn(kind, key, sale)
      await s.edit(kind, key, 'Second thoughts', 'other', sale)
      const said: Array<[string, number]> = []
      for (const [method, path] of waysTo(kind, key, version))
        if (method !== 'DELETE' && method !== 'PUT')
          said.push([
            `${method} ${path}`,
            await s.status(member, method, path, method === 'GET' ? undefined : {}, sale),
          ])
      expect(said.filter(([, status]) => status !== 200)).toEqual([])
      expect(await s.nameOf(kind, key, sale)).toBe('Not out yet')
      expect(await s.nameOf(kind, key)).toBe('In Main')
    }
  }, 60_000)

  test('is Main’s like any other once published, and nobody’s once discarded', async () => {
    const s = await site()
    const key = await s.make('document', 'In Main', null)
    const outsider = await s.person('outsiders', [])
    const kept = await s.workspace('Kept')
    await s.edit('document', key, 'Now out', 'said', kept)
    const inIt = await s.versionIn('document', key, kept)
    expect(await s.status(s.h, 'POST', `${WORKSPACES}/${kept}/publish`, {})).toBe(200)
    const { versions } = await s.read<{ versions: Version[] }>(
      outsider,
      s.historyOf('document', key),
    )
    const [newest] = versions
    for (const { id } of versions)
      expect(await s.status(outsider, 'GET', `${V1}/document-version/${id}`)).toBe(200)
    expect(
      (
        await s.read<{ variants: Array<{ name: string }> }>(
          outsider,
          `${V1}/document-version/${newest?.id}`,
        )
      ).variants[0]?.name,
    ).toBe('Now out')
    expect(await s.status(s.h, 'GET', `${V1}/document-version/${inIt}`)).toBe(404)

    const dropped = await s.workspace('Dropped')
    await s.edit('document', key, 'Never out', 'unsaid', dropped)
    const gone = await s.versionIn('document', key, dropped)
    expect(await s.status(s.h, 'DELETE', `${WORKSPACES}/${dropped}`)).toBe(204)
    expect(await s.status(s.h, 'GET', `${V1}/document-version/${gone}`)).toBe(404)
  }, 60_000)

  test('is read there by its approvers, who restore nothing', async () => {
    const s = await site({
      'components/workflows/pageReview.ts': `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export const pageReview = workflow({
  name: 'Page review',
  appliesTo: { contentTypes: [contentPage] },
  stages: [{ alias: 'review', name: 'Review', approvers: ['deciders'] }],
})
`,
    })
    const decider = await s.person('deciders', [])
    const passer = await s.person('passers', [])
    const sale = await s.workspace('Sale')
    const key = await s.make('document', 'New', null, sale)
    await s.edit('document', key, 'Not out yet', 'secret', sale)
    const version = await s.versionIn('document', key, sale)
    const { findings } = await s.read<{ findings: Array<{ id: string }> }>(
      s.h,
      `${WORKSPACES}/${sale}/publish`,
    )
    const sent = await s.send(s.h, 'POST', `${WORKSPACES}/${sale}/send`, {
      accept: findings.map((f) => f.id),
    })
    expect(sent.status, await sent.clone().text()).toBe(201)
    const at = `${V1}/document-version/${version}`
    expect(await s.status(decider, 'GET', at, undefined, sale)).toBe(200)
    expect(await s.status(decider, 'GET', at)).toBe(404)
    expect(await s.status(decider, 'POST', `${at}/rollback`, {}, sale)).toBe(404)
    expect(await s.status(passer, 'GET', at, undefined, sale)).toBe(404)
    // What they decide on, they compare.
    expect(await s.status(decider, 'GET', `${WORKSPACES}/${sale}/changes/diff?page=${key}`)).toBe(
      200,
    )
  }, 60_000)
})

describe(`what a workspace changed (${dialectUnderTest})`, () => {
  for (const kind of ['document', 'element', 'media', 'document-blueprint'] as const)
    test(`${kind}: outside a member’s start folder it is named, with none of its values`, async () => {
      const s = await site()
      const inside = await s.folder(kind, 'Inside')
      const outside = await s.folder(kind, 'Outside')
      const mine = await s.make(kind, 'Mine', inside)
      const theirs = await s.make(kind, 'Theirs', outside)
      const sale = await s.workspace('Sale')
      const member = await s.person('limited', [sale], s.startingAt(kind, inside))
      for (const [key, text] of [
        [mine, 'open'],
        [theirs, 'secret'],
      ] as const) {
        const name = key === mine ? 'Mine' : 'Theirs'
        await s.edit(kind, key, `${name} there`, `${text} there`, sale)
        await s.edit(kind, key, `${name} since`, `${text} since`)
      }
      const at = `${WORKSPACES}/${sale}`
      const changes = await s.read<{ items: Array<{ key: string; name: string; kind: string }> }>(
        member,
        `${at}/changes`,
      )
      expect(changes.items.find((c) => c.key === theirs)).toMatchObject({
        name: 'Theirs there',
        kind: 'changed',
      })

      expect(await s.status(member, 'GET', `${at}/changes/diff?page=${mine}`)).toBe(200)
      const refused = await s.send(member, 'GET', `${at}/changes/diff?page=${theirs}`)
      expect(refused.status).toBe(403)
      expect(await refused.json()).toEqual({ message: 'You may not see "Theirs there".' })
      const update = await s.send(member, 'POST', `${at}/changes/update`, { page: theirs })
      expect(update.status).toBe(403)

      for (const against of ['main', 'base']) {
        const { pages } = await s.read<{ pages: Array<{ key: string; fields: Field[] }> }>(
          member,
          `${at}/diff?against=${against}`,
        )
        const held = pages.find((p) => p.key === theirs)?.fields ?? []
        expect(held.length).toBeGreaterThan(0)
        expect(held.every((f) => Object.keys(f).join() === 'field')).toBe(true)
        expect(pages.find((p) => p.key === mine)?.fields.some((f) => 'mine' in f)).toBe(true)
      }

      const { items } = await s.read<{ items: Array<{ item: string; name: string }> }>(
        member,
        `${at}/conflicts`,
      )
      const theirItems = items.filter((c) => c.item.startsWith(theirs))
      expect(theirItems.length).toBeGreaterThan(0)
      expect(theirItems.some((c) => 'mine' in c || 'theirs' in c || 'base' in c)).toBe(false)
      expect(items.some((c) => c.item.startsWith(mine) && 'mine' in c)).toBe(true)

      // Still told of everything that stands in the way of publishing it.
      const plan = await s.read<{ conflicts: Array<{ key: string; name: string }> }>(
        member,
        `${at}/publish`,
      )
      const standing = plan.conflicts.filter((c) => c.key === theirs)
      expect(standing.length).toBe(theirItems.length)
      expect(standing.some((c) => 'mine' in c || 'theirs' in c || 'base' in c)).toBe(false)
      const tried = await s.send(member, 'POST', `${at}/publish`, {})
      expect([403, 409]).toContain(tried.status)

      const told = [changes, plan, items, await tried.text(), await update.text()]
      expect(JSON.stringify(told)).not.toContain('secret')
      // Whoever may open it is given all of it, as before.
      expect(await s.status(s.h, 'GET', `${at}/changes/diff?page=${theirs}`)).toBe(200)
      expect(
        (await s.read<{ items: Array<{ item: string }> }>(s.h, `${at}/conflicts`)).items.some(
          (c) => c.item.startsWith(theirs) && 'mine' in c,
        ),
      ).toBe(true)
    }, 60_000)

  test('a page whose Read permission is taken away is named the same way', async () => {
    const s = await site()
    const key = await s.make('document', 'Closed', null)
    const sale = await s.workspace('Sale')
    await s.edit('document', key, 'Closed', 'secret', sale)
    const member = await s.person('held', [sale], {
      permissions: [
        {
          $type: 'DocumentPermissionPresentationModel',
          document: { id: key },
          verbs: [D.Update],
        },
      ],
    })
    const at = `${WORKSPACES}/${sale}`
    expect(await s.status(member, 'GET', `${at}/changes/diff?page=${key}`)).toBe(403)
    const diff = await (await s.send(member, 'GET', `${at}/diff`)).text()
    expect(diff).toContain('Closed')
    expect(diff).not.toContain('secret')
  }, 60_000)

  for (const kind of ['document', 'element', 'media', 'document-blueprint'] as const)
    test(`${kind}: someone looking round is not told of one they may not open`, async () => {
      const s = await site()
      const inside = await s.folder(kind, 'Inside')
      const outside = await s.folder(kind, 'Outside')
      const theirs = await s.make(kind, 'Theirs', outside)
      const sale = await s.workspace('Sale')
      expect(await s.status(s.h, 'PATCH', `${WORKSPACES}/${sale}`, { visibility: 'editors' })).toBe(
        200,
      )
      const mine = await s.make(kind, 'Mine', inside, sale)
      const made = await s.make(kind, 'Hidden made', outside, sale)
      await s.edit(kind, theirs, 'Hidden there', 'secret there', sale)
      await s.edit(kind, theirs, 'Hidden since', 'secret since')
      const looker = await s.person('lookers', [], s.startingAt(kind, inside))
      const seen: string[] = []
      for (const path of ['changes', 'diff', 'diff?against=base', 'conflicts', 'publish']) {
        const text = await (await s.send(looker, 'GET', `${WORKSPACES}/${sale}/${path}`)).text()
        if (/Hidden|secret/.test(text) || text.includes(theirs) || text.includes(made))
          seen.push(path)
        if (path === 'changes') expect(text).toContain(mine)
      }
      expect(seen).toEqual([])
    }, 60_000)
})
