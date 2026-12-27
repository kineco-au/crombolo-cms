/**
 * Story 902: settling a workspace's conflicts, what two workspaces' conflicts show, and taking a
 * workspace to another site all keep to what someone may change and open.
 */
import { describe, expect, test } from 'bun:test'
import {
  DocumentPermissions as D,
  ElementPermissions as E,
  MediaPermissions as M,
  RemotePermissions,
} from '@crombolo/core'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, V1 } from './support/harness.ts'
import { remoteAs } from './support/remote-as.ts'
import {
  closeSites,
  KINDS,
  type Kind,
  WORKSPACES,
  workspaceSite,
} from './support/workspace-site.ts'

closeSites()

const RELEASES = `${BACKOFFICE}/crombolo/api/releases`
const WITH_RELEASES = [
  'Umb.Section.Content',
  'Crombolo.Section.Pages',
  'Umb.Section.Media',
  'Umb.Section.Library',
  'Crombolo.Section.Releases',
]

const PULLS = [
  ...Object.values(D),
  ...Object.values(E),
  ...Object.values(M),
  RemotePermissions.Pull,
]

interface Conflict {
  key: string
  field: string
}

async function site(files?: Record<string, string>) {
  const s = await workspaceSite(files)
  const ok = async (answer: Response, status = 200) => {
    expect(answer.status, await answer.clone().text()).toBe(status)
    return answer
  }
  const edit = async (kind: Kind, key: string, name: string, workspace?: string) =>
    ok(
      await s.send(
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
    )
  const conflictsOf = async (who: Harness, workspace: string) =>
    (
      (await (await ok(await s.send(who, 'GET', `${WORKSPACES}/${workspace}/publish`))).json()) as {
        conflicts: Conflict[]
      }
    ).conflicts
  const settle = (who: Harness, workspace: string, page: string, answers: object) =>
    s.send(who, 'POST', `${WORKSPACES}/${workspace}/conflicts`, { page, answers })
  return { ...s, ok, edit, conflictsOf, settle }
}

const only = (id: string, verbs: string[]) => ({
  permissions: [{ $type: 'DocumentPermissionPresentationModel', document: { id }, verbs }],
})

describe(`settling a conflict (${dialectUnderTest})`, () => {
  for (const kind of KINDS)
    test(`${kind}: is for who may change the item there`, async () => {
      const s = await site()
      const inside = await s.folder(kind, 'Inside')
      const outside = await s.folder(kind, 'Outside')
      const mine = await s.make(kind, 'Mine', inside)
      const theirs = await s.make(kind, 'Theirs', outside)
      const sale = await s.workspace('Sale')
      const member = await s.person('limited', [sale], s.startingAt(kind, inside))
      for (const key of [mine, theirs]) {
        await s.edit(kind, key, 'There', sale)
        await s.edit(kind, key, 'Since')
      }
      for (const side of ['mine', 'theirs']) {
        const refused = await s.settle(member, sale, theirs, { '@name': side })
        expect(refused.status, side).toBe(403)
      }
      // Nothing was settled, nor for naming no part of it.
      expect((await s.settle(member, sale, theirs, {})).status).toBe(403)
      expect((await s.conflictsOf(s.h, sale)).some((c) => c.key === theirs)).toBe(true)
      expect(await s.nameOf(kind, theirs, sale)).toBe('There')

      const left = (await s.conflictsOf(s.h, sale)).filter((c) => c.key === mine)
      const answers = Object.fromEntries(left.map((c) => [c.field, 'theirs']))
      await s.ok(await s.settle(member, sale, mine, answers))
      expect((await s.conflictsOf(s.h, sale)).some((c) => c.key === mine)).toBe(false)
    }, 60_000)

  test('a page needs its own Update permission', async () => {
    const s = await site()
    const key = await s.make('document', 'Terms', null)
    const sale = await s.workspace('Sale')
    await s.edit('document', key, 'There', sale)
    await s.edit('document', key, 'Since')
    const reader = await s.person('readers', [sale], only(key, [D.Read]))
    expect((await s.settle(reader, sale, key, { '@name': 'mine' })).status).toBe(403)
    const writer = await s.person('writers', [sale], {
      fallbackPermissions: [D.Read, D.Update],
    })
    // Only what is answered has to be theirs to write (story 907).
    const value = (await s.conflictsOf(s.h, sale)).find((c) => !c.field.startsWith('@'))
    expect((await s.settle(writer, sale, key, { [value?.field ?? '']: 'mine' })).status).toBe(403)
    await s.ok(await s.settle(writer, sale, key, { '@name': 'mine' }))
    expect((await s.conflictsOf(s.h, sale)).map((c) => c.field)).toEqual([value?.field ?? ''])
    const whole = await s.person('whole', [sale], {
      fallbackPermissions: [D.Read, D.Update, D.PropertyValueWrite],
    })
    await s.ok(await s.settle(whole, sale, key, { [value?.field ?? '']: 'mine' }))
    expect(await s.conflictsOf(s.h, sale)).toEqual([])
  }, 60_000)

  test('is in the languages someone works in, and what they share where their groups may', async () => {
    const s = await site({
      'components/content-types/bulletin.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const bulletin = pageType({
  name: 'Bulletin',
  allowAtRoot: true,
  variesByCulture: true,
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
    footer: { type: textstring, name: 'Footer' },
  },
})
`,
      'components/content-types/bulletin.tsx': 'export default () => <main />\n',
    })
    const da = { isoCode: 'da-DK', name: 'Danish', isDefault: false, isMandatory: false }
    await s.ok(await s.h.post(`${V1}/language`, { ...da, fallbackIsoCode: null }), 201)
    const type = await s.typeKey('bulletin')
    const said = (en: string, danish: string, footer: string) => ({
      template: null,
      values: [
        { alias: 'title', culture: 'en-US', segment: null, value: en },
        { alias: 'title', culture: 'da-DK', segment: null, value: danish },
        { alias: 'footer', culture: null, segment: null, value: footer },
      ],
      variants: [
        { culture: 'en-US', segment: null, name: 'News' },
        { culture: 'da-DK', segment: null, name: 'Nyt' },
      ],
    })
    const pageWith = async (there: Parameters<typeof said>, since: Parameters<typeof said>) => {
      const made = await s.send(s.h, 'POST', `${V1}/document`, {
        ...said('en', 'da', 'both'),
        documentType: { id: type },
        parent: null,
      })
      const key = (await s.ok(made, 201)).headers.get('umb-generated-resource') as string
      await s.ok(await s.send(s.h, 'PUT', `${V1}/document/${key}`, said(...there), sale))
      await s.ok(await s.send(s.h, 'PUT', `${V1}/document/${key}`, said(...since)))
      return key
    }
    const sale = await s.workspace('Sale')
    const danish = await pageWith(['en', 'da there', 'both'], ['en', 'da since', 'both'])
    const english = await pageWith(['en there', 'da', 'both'], ['en since', 'da', 'both'])
    const shared = await pageWith(['en', 'da', 'both there'], ['en', 'da', 'both since'])
    const group = { hasAccessToAllLanguages: false, languages: ['en-US'] }
    const none = await s.person('english', [sale], {
      ...group,
      hasAccessToInvariantForVariant: false,
    })
    const fields = Object.fromEntries((await s.conflictsOf(s.h, sale)).map((c) => [c.key, c.field]))
    const tried = async (who: Harness, key: string) =>
      (await s.settle(who, sale, key, { [fields[key] as string]: 'theirs' })).status
    expect(await tried(none, danish)).toBe(403)
    expect(await tried(none, shared)).toBe(403)
    expect((await s.conflictsOf(s.h, sale)).length).toBe(3)
    expect(await tried(none, english)).toBe(200)
    const some = await s.person('sharing', [sale], {
      ...group,
      hasAccessToInvariantForVariant: true,
    })
    expect(await tried(some, danish)).toBe(403)
    expect(await tried(some, shared)).toBe(200)
  }, 60_000)
})

describe(`two workspaces’ conflicts (${dialectUnderTest})`, () => {
  const apart = async () => {
    const s = await site()
    const inside = await s.folder('document', 'Inside')
    const outside = await s.folder('document', 'Outside')
    const mine = await s.make('document', 'Mine', inside)
    const theirs = await s.make('document', 'Theirs', outside)
    const spring = await s.workspace('Spring')
    const pricing = await s.workspace('Pricing')
    for (const [workspace, word] of [
      [spring, 'spring'],
      [pricing, 'pricing'],
    ] as const) {
      await s.edit('document', mine, `Open ${word}`, workspace)
      await s.edit('document', theirs, `Secret ${word}`, workspace)
    }
    return { s, inside, mine, theirs, spring, pricing }
  }

  test('in a release, name what someone may not open and give none of its values', async () => {
    const { s, inside, mine, theirs, spring, pricing } = await apart()
    const member = await s.person('limited', [spring, pricing], {
      ...s.startingAt('document', inside),
      sections: WITH_RELEASES,
    })
    const made = await s.send(s.h, 'POST', RELEASES, {
      name: 'January',
      workspaces: [spring, pricing],
    })
    const { key } = (await (await s.ok(made, 201)).json()) as { key: string }
    interface Shown {
      conflicts: Array<{ key: string; name: string; sides: Array<Record<string, unknown>> }>
    }
    const shown = async (who: Harness) =>
      (await (await s.ok(await s.send(who, 'GET', `${RELEASES}/${key}`))).json()) as Shown
    const { conflicts } = await shown(member)
    const held = conflicts.filter((c) => c.key === theirs)
    expect(held.length).toBeGreaterThan(0)
    for (const conflict of held) {
      expect(conflict.name).toBeTruthy()
      for (const side of conflict.sides) {
        expect(side).toMatchObject({ hidden: true, mayTake: false })
        expect(side).not.toHaveProperty('value')
        expect(side).toHaveProperty('workspace')
      }
    }
    expect(conflicts.find((c) => c.key === mine)?.sides.every((side) => 'value' in side)).toBe(true)
    // An administrator is given them all, as before.
    expect(
      (await shown(s.h)).conflicts.every((c) => c.sides.every((side) => 'value' in side)),
    ).toBe(true)
  }, 60_000)

  test('beside a scheduled one, the same', async () => {
    const s = await site()
    const key = await s.make('document', 'Closed', null)
    const spring = await s.workspace('Spring')
    const pricing = await s.workspace('Pricing')
    await s.edit('document', key, 'Secret spring', spring)
    await s.edit('document', key, 'Secret pricing', pricing)
    const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()
    const schedule = (who: Harness, workspace: string, days: number) =>
      s.send(who, 'POST', `${WORKSPACES}/${workspace}/publish`, { at: at(days) })
    await s.ok(await schedule(s.h, spring, 1))
    const member = await s.person(
      'unread',
      [spring, pricing],
      only(
        key,
        Object.values(D).filter((verb) => verb !== D.Read),
      ),
    )
    const met = await s.ok(await schedule(member, pricing, 2), 409)
    const { conflicts } = (await met.json()) as { conflicts: Array<Record<string, unknown>> }
    expect(conflicts.length).toBeGreaterThan(0)
    for (const conflict of conflicts) {
      expect(conflict).toMatchObject({ key, hidden: true })
      expect('mine' in conflict || 'theirs' in conflict).toBe(false)
    }
    const all = await s.ok(await schedule(s.h, pricing, 2), 409)
    expect(await all.text()).toContain('Secret spring')
  }, 60_000)
})

describe(`a workspace taken to another site (${dialectUnderTest})`, () => {
  for (const kind of KINDS)
    test(`${kind}: only whole, by who may open all of it`, async () => {
      const s = await site()
      const inside = await s.folder(kind, 'Inside')
      const outside = await s.folder(kind, 'Outside')
      const sale = await s.workspace('Sale')
      await s.make(kind, 'Mine', inside, sale)
      const member = await remoteAs(
        await s.person('limited', [sale], {
          ...s.startingAt(kind, inside),
          fallbackPermissions: PULLS,
        }),
      )
      const everyone = await remoteAs(
        await s.person('everywhere', [sale], { fallbackPermissions: PULLS }),
      )
      const paths = [`workspaces/${sale}/change`, `workspaces/${sale}/change?linked=true`]
      for (const path of paths) await s.ok(await member(path))
      await s.make(kind, 'Theirs', outside, sale)
      for (const path of paths) {
        const refused = await member(path)
        expect(refused.status).toBe(403)
        const said = await refused.text()
        expect(said).toContain('Sale')
        expect(said).toContain('Theirs')
        await s.ok(await everyone(path))
        await s.ok(await (await remoteAs(s.h))(path))
      }
    }, 60_000)
})
