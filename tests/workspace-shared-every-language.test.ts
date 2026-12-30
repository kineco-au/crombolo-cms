/** Story 899: a field every language shares is published in each language live in Main. */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  type ContentKind,
  ContentTypeRepository,
  DocumentRepository,
  LanguageRepository,
  UserGroupRepository,
} from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { make, releaseCall } from './support/releases.ts'
import { API, closeSites, site, WORKSPACES } from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)
afterEach(closeSites)

const EN = 'en-US'
const NL = 'nl-NL'

const definition = (kind: 'pageType' | 'blockType', alias: string, allowed: string) =>
  `import { ${kind}, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = ${kind}({
  name: '${alias}',
  ${allowed}: true,
  variesByCulture: true,
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
    banner: { type: textstring, name: 'Banner' },
    strap: { type: textstring, name: 'Strap' },
  },
})
`

const VIEW = `export default function Landing({ model }) {
  return <main><h1>{model.name}</h1><p>{model.text('title')}</p><i>{model.text('banner')}</i></main>
}
`

interface Words {
  names: Record<string, string>
  /** The languages its title is sent in, where not those it is named in: one left out is cleared. */
  titles?: string[]
  banner?: string
  strap?: string
}
interface Plan {
  findings: Array<{ id: string }>
  conflicts: Array<{ field: string }>
  refusals: string[]
}

const PATH = { document: 'document', element: 'element' } as const
type Kind = keyof typeof PATH

/** An item live in English, of a type with a title in each language and a banner they share. */
async function landing(kind: Kind = 'document') {
  const s = await site({
    files: {
      'components/content-types/landing.type.ts': definition('pageType', 'landing', 'allowAtRoot'),
      'components/content-types/landing.tsx': VIEW,
      'components/content-types/promo.type.ts': definition('blockType', 'promo', 'allowInLibrary'),
    },
  })
  const languages = new LanguageRepository(s.db)
  for (const [isoCode, cultureName, isDefault] of [
    [EN, 'English', true],
    [NL, 'Dutch', false],
  ] as const)
    await languages.save({
      isoCode,
      cultureName,
      isDefault,
      isMandatory: false,
      fallbackIsoCode: null,
    })
  const typeKey = (
    await new ContentTypeRepository(s.db).byAlias(kind === 'document' ? 'landing' : 'promo')
  )?.key as string
  const model = ({ names, titles, banner = 'Old', strap = 'Strap' }: Words) => ({
    template: null,
    values: [
      ...(titles ?? Object.keys(names)).map((culture) => ({
        alias: 'title',
        culture,
        segment: null,
        value: `Title ${culture}`,
      })),
      { alias: 'banner', culture: null, segment: null, value: banner },
      { alias: 'strap', culture: null, segment: null, value: strap },
    ],
    variants: Object.entries(names).map(([culture, name]) => ({ culture, segment: null, name })),
  })
  const at = `${V1}/${PATH[kind]}`
  const made = await s.ok(
    await s.call(s.admin, 'POST', at, {
      documentType: { id: typeKey },
      parent: null,
      ...model({ names: { [EN]: 'Home' } }),
    }),
    201,
  )
  const key = made.headers.get('umb-generated-resource') as string
  const save = async (words: Words, workspace?: string, who = s.admin) =>
    s.ok(await s.call(who, 'PUT', `${at}/${key}`, model(words), workspace))
  const publish = async (cultures: string[]) =>
    s.ok(
      await s.call(s.admin, 'PUT', `${at}/${key}/publish`, {
        publishSchedules: cultures.map((culture) => ({ culture })),
      }),
    )
  const unpublish = async (cultures: string[], workspace?: string) =>
    s.ok(await s.call(s.admin, 'PUT', `${at}/${key}/unpublish`, { cultures }, workspace))
  await publish([EN])
  if (kind === 'document')
    await s.ok(
      await s.call(s.admin, 'PUT', `${at}/${key}/domains`, {
        defaultIsoCode: null,
        domains: [
          { domainName: 'en.example.com', isoCode: EN },
          { domainName: 'nl.example.com', isoCode: NL },
        ],
      }),
    )
  const opened = async (name: string, who = s.admin) =>
    (
      (await (await s.ok(await s.call(who, 'POST', WORKSPACES, { name }), 201)).json()) as {
        key: string
      }
    ).key
  const planOf = (workspace: string) => s.admin.json<Plan>(`${WORKSPACES}/${workspace}/publish`)
  const go = async (workspace: string, accept: string[] = []) =>
    (await (await s.ok(await s.merge(s.admin, workspace, { accept }))).json()) as {
      changeId: string
    }
  const states = async () =>
    Object.fromEntries(
      (
        await s.admin.json<{ variants: Array<{ culture: string; name: string; state: string }> }>(
          `${at}/${key}`,
        )
      ).variants.map((v) => [v.culture, [v.name, v.state]]),
    )
  /** The name, title and banner a visitor is shown. */
  const visit = async (culture: string) => {
    await s.admin.server.cache.fresh()
    const host = culture === EN ? 'en.example.com' : 'nl.example.com'
    const response = await s.admin.server.fetch(new Request(`http://${host}/`))
    const html = await response.text()
    return ['h1', 'p', 'i'].map((tag) => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(html)?.[1])
  }
  /** Dutch added in a workspace of its own and published. */
  const addDutch = async () => {
    const workspace = await opened('Dutch')
    await save({ names: { [EN]: 'Home', [NL]: 'Thuis' } }, workspace)
    await go(workspace)
    expect(await states()).toEqual({ [EN]: ['Home', 'Published'], [NL]: ['Thuis', 'Published'] })
  }
  /** A workspace that changes the banner, opened and edited before Dutch goes live. */
  const beforeDutch = async (more?: (workspace: string) => Promise<unknown>) => {
    const workspace = await opened('Banner')
    await save({ names: { [EN]: 'Home' }, banner: 'New' }, workspace)
    await more?.(workspace)
    await addDutch()
    return workspace
  }
  return {
    ...s,
    kind: kind as ContentKind,
    key,
    save,
    publish,
    unpublish,
    opened,
    planOf,
    go,
    states,
    visit,
    addDutch,
    beforeDutch,
  }
}

type Landing = Awaited<ReturnType<typeof landing>>

const BOTH = { [EN]: 'Home', [NL]: 'Thuis' }
const LIVE = { [EN]: ['Home', 'Published'], [NL]: ['Thuis', 'Published'] }

/** The item as 0.115.0 left it: the new banner live in English alone, and no version since that names it in Dutch. */
async function leftPending(s: Landing) {
  await s.addDutch()
  await s.save({ names: { [EN]: 'Home' }, titles: [EN, NL], banner: 'New' })
  await s.publish([EN])
  const node = await new DocumentRepository(s.db).ofKind(s.kind).nodes.byKey(s.key)
  const versions = await s.db.q
    .selectFrom('content_version')
    .select('id')
    .where('node_id', '=', node?.id as number)
    .where('workspace_id', 'is', null)
    .orderBy('id', 'desc')
    .limit(2)
    .execute()
  const dutch = await s.db.q
    .selectFrom('language')
    .select('id')
    .where('iso_code', '=', NL)
    .executeTakeFirstOrThrow()
  await s.db.q
    .deleteFrom('content_version_culture_variation')
    .where(
      'version_id',
      'in',
      versions.map((v) => Number(v.id)),
    )
    .where('language_id', '=', Number(dutch.id))
    .execute()
  expect((await s.states())[NL]).toEqual(['Thuis', 'PublishedPendingChanges'])
}

for (const kind of ['document', 'element'] as const)
  describe(`a shared field published where a language went live since (${kind}, ${dialectUnderTest}, story 899)`, () => {
    test('it is live in both, and the next change asks nothing', async () => {
      const s = await landing(kind)
      await s.go(await s.beforeDutch())
      if (kind === 'document') {
        expect(await s.visit(EN)).toEqual(['Home', `Title ${EN}`, 'New'])
        expect(await s.visit(NL)).toEqual(['Thuis', `Title ${NL}`, 'New'])
      }
      expect(await s.states()).toEqual(LIVE)
      const next = await s.opened('Next')
      await s.save({ names: { ...BOTH, [NL]: 'Welkom' }, banner: 'Newer' }, next)
      expect(await s.planOf(next)).toMatchObject({ findings: [], conflicts: [] })
      await s.go(next)
      expect(await s.states()).toEqual({ ...LIVE, [NL]: ['Welkom', 'Published'] })
    })

    test('a draft of Dutch in Main is asked about, and Dutch taken down stays down', async () => {
      aboutMain('1123')
      const s = await landing(kind)
      const workspace = await s.beforeDutch()
      await s.save({ names: { ...BOTH, [NL]: 'Concept' } })
      const { findings } = await s.planOf(workspace)
      expect(findings.map((f) => f.id)).toEqual([`publishes-shared-draft:${s.key}`])
      expect((await s.merge(s.admin, workspace)).status).toBe(409)
      expect((await s.states())[NL]).toEqual(['Concept', 'PublishedPendingChanges'])
      await s.unpublish([NL])
      expect((await s.planOf(workspace)).findings).toEqual([])
      await s.go(workspace)
      expect(await s.states()).toEqual({ [EN]: ['Home', 'Published'], [NL]: ['Concept', 'Draft'] })
    })

    test('undoing it puts each language back', async () => {
      const s = await landing(kind)
      const { changeId } = await s.go(await s.beforeDutch())
      await s.ok(await s.call(s.admin, 'POST', `${API}/changes/${changeId}/revert`, {}))
      expect(await s.states()).toEqual(LIVE)
      const served = (
        await new DocumentRepository(s.db, { nodeState: s.admin.server.schema.nodeState })
          .ofKind(s.kind)
          .loadPublished()
      ).find((p) => p.key === s.key)
      expect(served?.values.filter((v) => v.alias === 'banner').map((v) => v.value)).toEqual([
        'Old',
      ])
      if (kind === 'document') expect((await s.visit(NL))[2]).toBe('Old')
    })

    test('an item an earlier release left with Dutch behind is published, renamed or not', async () => {
      aboutMain('1123')
      for (const name of ['Welkom', 'Thuis']) {
        const s = await landing(kind)
        await leftPending(s)
        const workspace = await s.opened('Next')
        await s.save({ names: { ...BOTH, [NL]: name }, banner: 'Newer' }, workspace)
        expect(await s.planOf(workspace)).toMatchObject({ findings: [], conflicts: [] })
        const { changeId } = await s.go(workspace)
        expect(await s.states()).toEqual({ ...LIVE, [NL]: [name, 'Published'] })
        await s.ok(await s.call(s.admin, 'POST', `${API}/changes/${changeId}/revert`, {}))
        expect((await s.states())[NL]?.[0]).toBe('Thuis')
      }
    })
  })

describe(`names and drafts in a language left behind (${dialectUnderTest}, story 899)`, () => {
  test('renamed alone, the name goes live beside the banner visitors already had', async () => {
    aboutMain('1123')
    const s = await landing()
    await leftPending(s)
    expect(await s.visit(NL)).toEqual(['Thuis', `Title ${NL}`, 'New'])
    const workspace = await s.opened('Rename')
    await s.save({ names: { ...BOTH, [NL]: 'Welkom' }, banner: 'New' }, workspace)
    expect(await s.planOf(workspace)).toMatchObject({ findings: [], conflicts: [] })
    await s.go(workspace)
    expect(await s.visit(NL)).toEqual(['Welkom', `Title ${NL}`, 'New'])
  })

  test('renamed there after a later save in English alone, it is no conflict', async () => {
    aboutMain('1123')
    const s = await landing()
    await leftPending(s)
    const workspace = await s.opened('Rename')
    await s.save({ names: { ...BOTH, [NL]: 'Welkom' }, banner: 'New' }, workspace)
    await s.save({ names: { [EN]: 'Start' }, titles: [EN, NL], banner: 'New' })
    await s.publish([EN])
    expect((await s.planOf(workspace)).conflicts).toEqual([])
    await s.go(workspace)
    expect(await s.states()).toEqual({
      [EN]: ['Start', 'Published'],
      [NL]: ['Welkom', 'Published'],
    })
  })

  test('renamed on both sides it is still a conflict', async () => {
    aboutMain('1123')
    const s = await landing()
    await leftPending(s)
    const workspace = await s.opened('Rename')
    await s.save({ names: { ...BOTH, [NL]: 'Welkom' }, banner: 'New' }, workspace)
    await s.save({ names: { ...BOTH, [NL]: 'Voordeur' }, banner: 'New' })
    expect((await s.planOf(workspace)).conflicts.map((c) => c.field)).toEqual([`@name:${NL}`])
  })

  test('a shared draft no language shows yet is asked about', async () => {
    aboutMain('1123')
    const s = await landing()
    await leftPending(s)
    await s.save({ names: BOTH, banner: 'New', strap: 'Unfinished' })
    const workspace = await s.opened('Next')
    await s.save({ names: BOTH, banner: 'Newer', strap: 'Unfinished' }, workspace)
    expect((await s.planOf(workspace)).findings.map((f) => f.id)).toEqual([
      `publishes-shared-draft:${s.key}`,
    ])
  })

  test('the banner Main has already, set in a workspace too, goes live in the language behind', async () => {
    aboutMain('1123')
    const s = await landing()
    const workspace = await s.beforeDutch()
    await s.save({ names: { [EN]: 'Home' }, titles: [EN, NL], banner: 'New' })
    await s.publish([EN])
    expect((await s.states())[NL]).toEqual(['Thuis', 'PublishedPendingChanges'])
    await s.go(workspace)
    expect(await s.states()).toEqual(LIVE)
    expect((await s.visit(NL))[2]).toBe('New')
  })

  test('a change to English alone leaves Dutch as it is', async () => {
    aboutMain('1123')
    const s = await landing()
    const workspace = await s.opened('English')
    await s.save({ names: { [EN]: 'Start' } }, workspace)
    await s.addDutch()
    await s.save({ names: { ...BOTH, [NL]: 'Concept' } })
    expect((await s.planOf(workspace)).findings).toEqual([])
    await s.go(workspace)
    expect(await s.states()).toEqual({
      [EN]: ['Start', 'Published'],
      [NL]: ['Concept', 'PublishedPendingChanges'],
    })
  })

  test('a page moved and nothing else leaves no language with a change to publish', async () => {
    const s = await landing()
    const workspace = await s.opened('Move')
    const note = await s.page('note', 'Note')
    await s.addDutch()
    await s.ok(
      await s.call(
        s.admin,
        'PUT',
        `${V1}/document/sort`,
        {
          parent: null,
          sorting: [
            { id: note, sortOrder: 0 },
            { id: s.key, sortOrder: 1 },
          ],
        },
        workspace,
      ),
    )
    await s.go(workspace)
    expect(await s.states()).toEqual(LIVE)
  })
})

describe(`a shared field published where nobody is there, or by someone limited (${dialectUnderTest}, story 899)`, () => {
  const withPolicy = async (s: Landing) => {
    const policy = await s.page('policy', 'Terms')
    return s.beforeDutch(async (workspace) =>
      s.ok(await s.edit(policy, 'Terms new', workspace, s.admin)),
    )
  }
  const send = async (s: Landing, workspace: string, body: object = {}) =>
    s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${workspace}/send`, body), 201)

  test('on its approval', async () => {
    const s = await landing()
    const workspace = await withPolicy(s)
    await send(s, workspace)
    expect((await s.approve(s.people.legal, workspace)).state).toBe('published')
    expect(await s.states()).toEqual(LIVE)
    expect((await s.visit(NL))[2]).toBe('New')
  })

  test('at a set time', async () => {
    const s = await landing()
    const workspace = await s.beforeDutch()
    const at = new Date(Date.now() + 3 * 3600_000)
    await s.ok(await s.merge(s.admin, workspace, { at: at.toISOString() }))
    const ran = await s.admin.server.runScheduledWorkspaces(new Date(at.getTime() + 1000))
    expect(ran.published).toEqual([workspace])
    expect(await s.states()).toEqual(LIVE)
  })

  test('in a release', async () => {
    const s = await landing()
    const workspace = await withPolicy(s)
    await send(s, workspace, { hold: true })
    await s.approve(s.people.legal, workspace)
    const release = await make(s, s.admin, 'January launch', [workspace])
    await s.ok(await releaseCall(s, s.admin, 'POST', `${release.key}/publish`, {}))
    expect(await s.states()).toEqual(LIVE)
  })

  test('someone who may not publish in Dutch is told so, and nothing is published', async () => {
    const s = await landing()
    const editor = s.people.editor
    const workspace = await s.opened('Banner', editor)
    await s.save({ names: { [EN]: 'Home' }, banner: 'New' }, workspace, editor)
    await s.addDutch()
    const groups = new UserGroupRepository(s.db)
    const group = (await groups.byAlias('editor')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    await groups.save({ ...group, hasAccessToAllLanguages: false, languages: [EN] })
    const refused = await s.merge(editor, workspace)
    expect(refused.status).toBe(403)
    expect(await refused.text()).toContain('changes a language you do not work in')
    expect((await s.visit(EN))[2]).toBe('Old')
    await groups.save({ ...group, hasAccessToAllLanguages: false, languages: [EN, NL] })
    await s.ok(await s.merge(editor, workspace))
    expect(await s.states()).toEqual(LIVE)
  })
})
