/**
 * Story 833: whoever may publish a change may undo it. The rights publishing asks are asked
 * of every page and file, on every route. The undo is a change of its own, which changes Main
 * once it is published (story 1119), whoever asked for it.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DocumentPermissions, ElementPermissions } from '@crombolo/core'
import {
  ContentTypeRepository,
  DocumentRepository,
  NodeRepository,
  UserGroupRepository,
} from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const SALE = 'body { color: red; }\n'

const pageType = (alias: string, name: string) =>
  `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  get allowChildren() {
    return [${alias}]
  },
  properties: { body: { type: textarea, name: 'Body' } },
})
`

const QUOTE = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const quote = blockType({
  name: 'Quote',
  allowInLibrary: true,
  properties: { body: { type: textstring, name: 'Body' } },
})
`

const LEGAL = `import { userGroup } from '@crombolo/crombolo/schema'

export const legal = userGroup({ name: 'legal', sections: ['site'] })
`

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const signOff = workflow({
  name: 'Sign-off',
  appliesTo: { contentTypes: [policy] },
  publishersMaySkip: false,
  stages: [{ alias: 'legal', approvers: ['legal'] }],
})
`

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

async function site(options: { workflow?: boolean } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'change-undo-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'schema/user-groups/legal.ts': LEGAL,
    'css/site.css': 'body { color: black; }\n',
    'components/content-types/policy.type.ts': pageType('policy', 'Policy'),
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/content-types/note.type.ts': pageType('note', 'Note'),
    'components/content-types/note.tsx': 'export default () => <main />\n',
    'components/content-types/quote.type.ts': QUOTE,
    ...(options.workflow ? { 'components/workflows/signOff.ts': WORKFLOW } : {}),
  })
  const admin = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
    },
  })
  open.push(admin)
  const db = admin.server.db
  const groups = new UserGroupRepository(db)
  const editorGroup = (await groups.byAlias('editor')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  /** An editor with more, or less, than the group has. */
  const person = async (alias: string, change: Partial<typeof editorGroup> = {}) => {
    expect(
      await groups.save({
        ...editorGroup,
        key: crypto.randomUUID(),
        alias,
        name: alias,
        ...change,
      }),
    ).toBe('saved')
    const who = await signInAsGroup(admin, alias)
    open.push(who)
    return who
  }
  const legal = await signInAsGroup(admin, 'legal')
  open.push(legal)
  const types = new ContentTypeRepository(db)
  const call = (who: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (response: Response, status = 200) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  const values = (text: string) => [{ alias: 'body', culture: null, segment: null, value: text }]
  const make = async (
    who: Harness,
    name: string,
    where: { type?: string; typeKey?: string; parent?: string; workspace?: string } = {},
  ) => {
    const made = await ok(
      await call(
        who,
        'POST',
        `${V1}/document`,
        {
          documentType: { id: where.typeKey ?? (await types.byAlias(where.type ?? 'note'))?.key },
          template: null,
          parent: where.parent ? { id: where.parent } : null,
          values: values(`${name} first`),
          variants: [{ culture: null, segment: null, name }],
        },
        where.workspace,
      ),
      201,
    )
    return made.headers.get('umb-generated-resource') as string
  }
  const edit = async (who: Harness, key: string, name: string, text: string, workspace: string) =>
    ok(
      await call(
        who,
        'PUT',
        `${V1}/document/${key}`,
        {
          template: null,
          values: values(text),
          variants: [{ culture: null, segment: null, name }],
        },
        workspace,
      ),
    )
  const workspace = async (who: Harness, name: string) =>
    (
      (await (await ok(await call(who, 'POST', WORKSPACES, { name }), 201)).json()) as {
        key: string
      }
    ).key
  const remote = (who: Harness, method: string, path: string, body?: unknown) =>
    admin.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        method,
        headers: { 'content-type': 'application/json', cookie: who.cookie() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  /** Publishes a workspace, all it asks accepted, approved where a workflow covers it: its change. */
  const publish = async (who: Harness, key: string) => {
    const { findings, files } = await who.json<{
      findings: Array<{ id: string }>
      files?: { items?: Array<{ kind: string; accept: boolean }> }
    }>(`${WORKSPACES}/${key}/publish`)
    const accept = [
      ...findings.map((f) => f.id),
      ...(files?.items ?? []).filter((i) => i.accept).map((i) => i.kind),
      'file-removed',
    ]
    const direct = await call(who, 'POST', `${WORKSPACES}/${key}/publish`, { accept })
    if (direct.status !== 200) {
      expect(options.workflow, await direct.clone().text()).toBe(true)
      await ok(await call(who, 'POST', `${WORKSPACES}/${key}/send`, { accept }), 201)
      await ok(await remote(legal, 'POST', `approvals/workspaces/${key}/approve`, {}))
    }
    const { items } = await admin.json<{ items: Array<{ id: string; workspaceKey: string }> }>(
      CHANGES,
    )
    return items.find((c) => c.workspaceKey === key)?.id as string
  }
  /** Live pages, published through a workspace of the administrator's. */
  const live = async (...pages: Array<{ name: string; type?: string; parent?: string }>) => {
    const space = await workspace(admin, `Make ${pages.map((p) => p.name).join(' ')}`)
    const keys: string[] = []
    for (const p of pages) keys.push(await make(admin, p.name, { ...p, workspace: space }))
    await publish(admin, space)
    return keys
  }
  const undo = (who: Harness, id: string, body: Record<string, unknown> = {}) =>
    call(who, 'POST', `${CHANGES}/${id}/revert`, body)
  /** Undone, and the change that makes published by `by`: what the undo answered, and its id. */
  const undone = async (who: Harness, id: string, by = who) => {
    const answer = (await (await ok(await undo(who, id))).json()) as Undone
    expect(answer.revertId).toBeNull()
    return { ...answer, revertId: await publish(by, answer.change.key) }
  }
  const documents = new DocumentRepository(db)
  const bodyOf = async (key: string) => {
    const answer = await admin.call(`${V1}/document/${key}`)
    if (answer.status !== 200) return undefined
    const doc = (await answer.json()) as {
      values: Array<{ alias: string; value: unknown }>
      variants: Array<{ state: string }>
    }
    return {
      body: doc.values.find((v) => v.alias === 'body')?.value,
      live: doc.variants[0]?.state.startsWith('Published') === true,
    }
  }
  const nodes = new NodeRepository(db)
  const parentOf = async (key: string) => {
    const node = await nodes.byKey(key)
    if (!node || node.trashed) return 'bin'
    return node.parentId > 0 ? (await nodes.byId(node.parentId))?.key : null
  }
  const childrenOf = async (key: string | null) =>
    (await documents.children(key, 0, 100)).items.map((n) => n.key)
  const css = () => readFileSync(join(root, 'css', 'site.css'), 'utf8')
  const sale = () => existsSync(join(root, 'css', 'sale.css'))
  return {
    admin,
    documents,
    nodes,
    types,
    editorGroup,
    person,
    call,
    ok,
    make,
    edit,
    workspace,
    publish,
    live,
    undo,
    undone,
    remote,
    bodyOf,
    parentOf,
    childrenOf,
    css,
    sale,
  }
}

type Site = Awaited<ReturnType<typeof site>>
interface Undone {
  revertId: string | null
  change: { key: string; name: string }
  notBack: Array<{ name: string; what: string }>
  drafts: Array<{ key: string; name: string }>
}
interface Shown {
  status: string
  state: string
  undoes?: { id: string; name: string }
  undoneBy?: { id: string; name: string }
}
interface Preview {
  name: string
  items: Array<{ name: string; becomes: string }>
  notBack: Array<{ name: string; what: string }>
  covered: Array<{ workflow: string; items: string[] }>
  inWorkspace: boolean
  mayChoose: boolean
  inTheWay: Array<{ name: string; by: string | null }>
}

const CODE = { sections: ['site', 'pages', 'media', 'library', 'code'] }

/** A workspace that changes, makes, deletes, moves and reorders pages, and changes files. */
async function everything(s: Site, who: Harness) {
  const [home, old, shelf, about, box] = (await s.live(
    { name: 'Home' },
    { name: 'Old' },
    { name: 'Shelf' },
    { name: 'About' },
    { name: 'Box' },
  )) as [string, string, string, string, string]
  const [one, two, three] = (await s.live(
    { name: 'One', parent: shelf },
    { name: 'Two', parent: shelf },
    { name: 'Three', parent: shelf },
  )) as [string, string, string]
  const space = await s.workspace(who, 'Spring sale')
  await s.edit(who, home, 'Home', 'Sale on', space)
  const made = await s.make(who, 'Offers', { workspace: space })
  await s.ok(await s.call(who, 'PUT', `${V1}/document/${old}/move-to-recycle-bin`, {}, space))
  await s.ok(
    await s.call(who, 'PUT', `${V1}/document/${about}/move`, { target: { id: box } }, space),
  )
  await s.ok(
    await s.call(
      who,
      'PUT',
      `${V1}/document/sort`,
      {
        parent: { id: shelf },
        sorting: [three, two, one].map((id, sortOrder) => ({ id, sortOrder })),
      },
      space,
    ),
  )
  await s.ok(
    await s.call(
      who,
      'POST',
      `${V1}/stylesheet`,
      { name: 'sale.css', parent: null, content: SALE },
      space,
    ),
    201,
  )
  const change = await s.publish(who, space)
  expect(await s.bodyOf(home)).toEqual({ body: 'Sale on', live: true })
  expect(await s.parentOf(about)).toBe(box)
  expect(await s.childrenOf(shelf)).toEqual([three, two, one])
  expect(await s.parentOf(old)).toBe('bin')
  expect(s.sale()).toBe(true)
  const asItWas = async () => {
    expect(await s.bodyOf(home)).toEqual({ body: 'Home first', live: true })
    expect(await s.bodyOf(old)).toEqual({ body: 'Old first', live: true })
    expect(await s.parentOf(old)).toBeNull()
    expect(await s.parentOf(made)).toBe('bin')
    expect(await s.parentOf(about)).toBeNull()
    expect(await s.bodyOf(about)).toEqual({ body: 'About first', live: true })
    expect(await s.childrenOf(shelf)).toEqual([one, two, three])
    expect(s.sale()).toBe(false)
    const top = (await s.childrenOf(null)).filter((key) => key !== made)
    expect(top).toEqual([home, old, shelf, about, box])
  }
  return { change, home, old, made, about, box, shelf, asItWas }
}

describe(`story 833: undoing a change (${dialectUnderTest})`, () => {
  test('nothing in Main changes until the undo is published, and then all of it is as it was', async () => {
    const s = await site()
    const who = await s.person('studio', CODE)
    const { change, home, about, box, asItWas } = await everything(s, who)
    const before = await who.json<Preview>(`${CHANGES}/${change}/revert`)
    expect(before).toMatchObject({
      name: 'Spring sale',
      inWorkspace: true,
      mayChoose: false,
      covered: [],
      inTheWay: [],
    })
    const becomes = new Map(before.items.map((i) => [i.name, i.becomes]))
    expect(becomes.get('Home')).toBe('back')
    expect(becomes.get('Old')).toBe('back')
    expect(becomes.get('Offers')).toBe('bin')
    expect(becomes.get('stylesheets/sale.css')).toBe('removed')
    const done = (await (await s.ok(await s.undo(who, change))).json()) as Undone
    expect(done).toMatchObject({ revertId: null, change: { name: 'Undo Spring sale' } })
    expect(await s.bodyOf(home)).toEqual({ body: 'Sale on', live: true })
    expect(await s.parentOf(about)).toBe(box)
    expect(s.sale()).toBe(true)
    expect((await who.json<Shown>(`${CHANGES}/${change}`)).undoneBy).toBeUndefined()
    const undoing = await s.publish(who, done.change.key)
    await asItWas()
    expect(await who.json<Shown>(`${CHANGES}/${change}`)).toMatchObject({
      status: 'applied',
      state: 'published',
      undoneBy: { id: undoing, name: 'Undo Spring sale' },
    })
    expect((await who.json<Shown>(`${CHANGES}/${undoing}`)).undoes).toEqual({
      id: change,
      name: 'Spring sale',
    })
    // The undo is a change, undone in its turn.
    await s.undone(who, undoing)
    expect(s.sale()).toBe(true)
    expect(await s.bodyOf(home)).toEqual({ body: 'Sale on', live: true })
    expect((await who.json<Shown>(`${CHANGES}/${change}`)).undoneBy).toBeUndefined()
  })

  test('an administrator’s undo waits to be published too, whatever they ask for', async () => {
    const s = await site()
    const [home] = (await s.live({ name: 'Home' })) as [string]
    const space = await s.workspace(s.admin, 'Sale')
    await s.edit(s.admin, home, 'Home', 'Sale on', space)
    const change = await s.publish(s.admin, space)
    expect(await s.admin.json<Preview>(`${CHANGES}/${change}/revert`)).toMatchObject({
      inWorkspace: true,
      mayChoose: false,
    })
    const held = (await (
      await s.ok(await s.undo(s.admin, change, { inWorkspace: false }))
    ).json()) as Undone
    expect(held.change.name).toBe('Undo Sale')
    expect(await s.bodyOf(home)).toEqual({ body: 'Sale on', live: true })
    await s.publish(s.admin, held.change.key)
    expect(await s.bodyOf(home)).toEqual({ body: 'Home first', live: true })
  })

  test('a workflow covering a page covers its undo, which its approval publishes', async () => {
    const s = await site({ workflow: true })
    const who = await s.person('studio', CODE)
    const [terms] = (await s.live({ name: 'Terms', type: 'policy' })) as [string]
    const space = await s.workspace(s.admin, 'New terms')
    await s.edit(s.admin, terms, 'Terms', 'Stricter', space)
    const change = await s.publish(s.admin, space)
    expect(await who.json<Preview>(`${CHANGES}/${change}/revert`)).toMatchObject({
      covered: [{ workflow: 'Sign-off', items: ['Terms'] }],
      inWorkspace: true,
    })
    const reopening = await s.undo(who, change, { toWorkspace: true })
    expect(reopening.status).toBe(409)
    const done = (await (await s.ok(await s.undo(who, change))).json()) as {
      change: { key: string }
    }
    expect(await s.bodyOf(terms)).toEqual({ body: 'Stricter', live: true })
    for (const one of [who, s.admin])
      expect(
        (await s.call(one, 'POST', `${WORKSPACES}/${done.change.key}/publish`, {})).status,
      ).toBe(409)
    expect(await s.bodyOf(terms)).toEqual({ body: 'Stricter', live: true })
    const undoing = await s.publish(who, done.change.key)
    expect(await s.bodyOf(terms)).toEqual({ body: 'Terms first', live: true })
    expect((await who.json<Shown>(`${CHANGES}/${change}`)).undoneBy?.id).toBe(undoing)
  })

  test('with toWorkspace the work is reopened as theirs', async () => {
    const s = await site()
    const who = await s.person('studio')
    const [home] = (await s.live({ name: 'Home' })) as [string]
    const space = await s.workspace(who, 'Sale')
    await s.edit(who, home, 'Home', 'Sale on', space)
    const change = await s.publish(who, space)
    const done = (await (await s.ok(await s.undo(who, change, { toWorkspace: true }))).json()) as {
      workspace: string
    }
    expect(await s.bodyOf(home)).toEqual({ body: 'Home first', live: true })
    const { items } = await who.json<{ items: Array<{ key: string; owner?: { key: string } }> }>(
      WORKSPACES,
    )
    expect(items.map((w) => w.key)).toContain(done.workspace)
  })

  test('someone lacking a right is refused on every route and told which, and nothing changes', async () => {
    const s = await site()
    const { change, home } = await everything(s, s.admin)
    const noCode = await s.person('nocode')
    expect(await noCode.json(`${CHANGES}/${change}?undo=true`)).toMatchObject({ mayUndo: false })
    const refused = await s.undo(noCode, change)
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { refusals: string[] }).refusals).toEqual([
      'You may not change the site’s templates, actions, routes, middleware, stylesheets, scripts or public files.',
    ])
    expect((await noCode.call(`${CHANGES}/${change}/revert`)).status).toBe(403)
    expect((await s.undo(noCode, change, { toWorkspace: true })).status).toBe(403)
    const far = await s.remote(noCode, 'POST', `changes/${change}/revert`, {})
    expect(far.status).toBe(403)
    expect(await far.json()).toMatchObject({
      items: [expect.stringContaining('You may not change')],
    })
    expect((await s.remote(noCode, 'POST', `runs/${change}/revert`, {})).status).not.toBe(200)
    // A writer publishes nothing, and works only where their pages start.
    const writer = await signInAsGroup(s.admin, 'writer')
    open.push(writer)
    expect((await s.undo(writer, change)).status).toBe(403)
    const elsewhere = await s.person('elsewhere', {
      ...CODE,
      startNodes: { ...s.editorGroup.startNodes, document: { root: false, key: home } },
    })
    expect((await s.undo(elsewhere, change)).status).toBe(403)
    expect(await s.bodyOf(home)).toEqual({ body: 'Sale on', live: true })
  })

  test('what was changed again since is in the way, named with what changed it', async () => {
    const s = await site()
    const who = await s.person('studio')
    const [home, box] = (await s.live({ name: 'Home' }, { name: 'Box' })) as [string, string]
    const space = await s.workspace(who, 'Sale')
    await s.edit(who, home, 'Home', 'Sale on', space)
    const change = await s.publish(who, space)
    const next = await s.workspace(who, 'Opening hours')
    await s.ok(
      await s.call(who, 'PUT', `${V1}/document/${home}/move`, { target: { id: box } }, next),
    )
    await s.publish(who, next)
    expect((await who.json<Preview>(`${CHANGES}/${change}/revert`)).inTheWay).toEqual([
      expect.objectContaining({ name: 'Home', by: 'Opening hours' }),
    ])
    expect((await s.undo(who, change)).status).toBe(409)
    expect(await s.bodyOf(home)).toEqual({ body: 'Sale on', live: true })
  })

  test('undoing a delete puts the page back under its parent; undone in its turn, it goes again', async () => {
    const s = await site()
    const who = await s.person('studio')
    const [home] = (await s.live({ name: 'Home' })) as [string]
    const [news] = (await s.live({ name: 'News', parent: home })) as [string]
    await s.ok(await s.call(who, 'PUT', `${V1}/document/${news}/move-to-recycle-bin`, {}))
    const latest = async () =>
      (await s.admin.json<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id as string
    const deleted = await latest()
    const back = await s.undone(who, deleted)
    expect(await s.parentOf(news)).toBe(home)
    expect(await s.bodyOf(news)).toEqual({ body: 'News first', live: true })
    await s.undone(who, back.revertId)
    expect(await s.parentOf(news)).toBe('bin')
    const [late] = (await s.live({ name: 'Late', parent: home })) as [string]
    await s.ok(await s.call(who, 'PUT', `${V1}/document/${late}/move-to-recycle-bin`, {}))
    const again = await latest()
    await s.ok(await s.call(s.admin, 'DELETE', `${V1}/recycle-bin/document/${late}`))
    await s.undone(who, again)
    expect(await s.parentOf(late)).toBe(home)
  })

  test('a type it made, one it changed and a page of each go back', async () => {
    const s = await site()
    const [home] = (await s.live({ name: 'Home' })) as [string]
    const note = (await s.types.byAlias('note'))?.key as string
    const own = await s.admin.json<Record<string, unknown>>(`${V1}/document-type/${note}`)
    const space = await s.workspace(s.admin, 'Events')
    const event = crypto.randomUUID()
    const type = { ...own, id: event, alias: 'event', name: 'Event' }
    const properties = (own.properties as Array<Record<string, unknown>>).map((p) => ({
      ...p,
      id: crypto.randomUUID(),
    }))
    await s.ok(
      await s.call(
        s.admin,
        'POST',
        `${V1}/document-type`,
        { ...type, properties, containers: [], allowedTemplates: [], defaultTemplate: null },
        space,
      ),
      201,
    )
    await s.ok(
      await s.call(
        s.admin,
        'PUT',
        `${V1}/document-type/${note}`,
        { ...own, icon: 'icon-star' },
        space,
      ),
    )
    const party = await s.make(s.admin, 'Party', { typeKey: event, workspace: space })
    await s.edit(s.admin, home, 'Home', 'Party on', space)
    const change = await s.publish(s.admin, space)
    expect((await s.types.byAlias('note'))?.icon).toBe('icon-star')
    expect(await s.types.byAlias('event')).toBeDefined()

    await s.undone(s.admin, change)
    expect((await s.types.byAlias('note'))?.icon).toBe(own.icon as string)
    expect(await s.types.byAlias('event')).toBeUndefined()
    expect(await s.parentOf(party)).toBe('bin')
    expect(await s.bodyOf(home)).toEqual({ body: 'Home first', live: true })
  })

  test('two undoing it at once: each makes a change, and the second published has nothing left to do', async () => {
    const s = await site()
    const who = await s.person('studio')
    const [home] = (await s.live({ name: 'Home' })) as [string]
    const space = await s.workspace(who, 'Sale')
    await s.edit(who, home, 'Home', 'Sale on', space)
    const change = await s.publish(who, space)
    const both = await Promise.all([s.undo(who, change), s.undo(s.admin, change)])
    expect(both.map((r) => r.status)).toEqual([200, 200])
    const [mine, theirs] = (await Promise.all(both.map((r) => r.json()))) as [Undone, Undone]
    expect(await s.bodyOf(home)).toEqual({ body: 'Sale on', live: true })
    const undoing = await s.publish(who, mine.change.key)
    expect(await s.bodyOf(home)).toEqual({ body: 'Home first', live: true })
    const second = await s.call(s.admin, 'POST', `${WORKSPACES}/${theirs.change.key}/publish`, {})
    await s.ok(second)
    expect(await s.bodyOf(home)).toEqual({ body: 'Home first', live: true })
    expect((await who.json<Shown>(`${CHANGES}/${change}`)).undoneBy?.id).toBe(undoing)
  })

  test('a page moved to the recycle bin and emptied from it is made again', async () => {
    const s = await site()
    const who = await s.person('studio')
    const [home] = (await s.live({ name: 'Home' })) as [string]
    const space = await s.workspace(who, 'Tidy')
    await s.ok(await s.call(who, 'PUT', `${V1}/document/${home}/move-to-recycle-bin`, {}, space))
    const change = await s.publish(who, space)
    await s.ok(await s.call(s.admin, 'DELETE', `${V1}/recycle-bin/document/${home}`))
    await s.undone(who, change)
    expect(await s.bodyOf(home)).toEqual({ body: 'Home first', live: true })
  })
})

describe(`story 1119: publishing an undo (${dialectUnderTest})`, () => {
  /** Two pages and a stylesheet changed by the administrator, and undone by a person who may. */
  const undoing = async () => {
    const s = await site()
    const who = await s.person('studio', CODE)
    const { change, home, asItWas } = await everything(s, s.admin)
    const made = (await (await s.ok(await s.undo(who, change))).json()) as Undone
    const publishes = (one: Harness) =>
      s.call(one, 'POST', `${WORKSPACES}/${made.change.key}/publish`, { accept: ['file-removed'] })
    const undoneBy = async () => (await who.json<Shown>(`${CHANGES}/${change}`)).undoneBy
    return { s, who, change, home, asItWas, made: made.change.key, publishes, undoneBy }
  }

  test('asks of who publishes it what the change asked, and of who is not in it nothing', async () => {
    const { s, who, home, made, publishes, undoneBy } = await undoing()
    const [stranger, lesser] = [await s.person('stranger', CODE), await s.person('nocode')]
    const unknown = await publishes(stranger)
    expect([unknown.status, await unknown.text()]).toEqual([404, ''])
    const id = (await lesser.json<{ id: string }>(`${V1}/user/current`)).id
    await s.ok(await s.call(who, 'POST', `${WORKSPACES}/${made}/members`, { userKey: id }))
    const refused = await publishes(lesser)
    expect(refused.status).toBe(403)
    expect(await refused.text()).toContain('You may not change the site’s templates')
    expect(await s.bodyOf(home)).toEqual({ body: 'Sale on', live: true })
    expect(await undoneBy()).toBeUndefined()
  })

  test('published by somebody else, it is undone all the same, and both are named', async () => {
    const { s, who, made, asItWas, undoneBy } = await undoing()
    const id = await s.publish(s.admin, made)
    await asItWas()
    expect(await undoneBy()).toEqual({ id, name: 'Undo Spring sale' })
    const me = (await who.json<{ id: string }>(`${V1}/user/current`)).id
    const { items } = await s.admin.json<{
      items: Array<{ id: string; owner: { key: string } | null }>
    }>(CHANGES)
    expect(items.find((c) => c.id === id)?.owner?.key).toBe(me)
  })

  test('discarded and not published, nothing is undone, and it can be undone again', async () => {
    const { s, who, change, made, home, asItWas, undoneBy } = await undoing()
    await s.ok(await s.call(who, 'DELETE', `${WORKSPACES}/${made}`), 204)
    expect(await s.bodyOf(home)).toEqual({ body: 'Sale on', live: true })
    expect(s.sale()).toBe(true)
    expect(await undoneBy()).toBeUndefined()
    const { revertId } = await s.undone(who, change)
    await asItWas()
    expect((await undoneBy())?.id).toBe(revertId)
  })
})

describe(`story 840: what an undo leaves (${dialectUnderTest})`, () => {
  const without = (s: Site, ...verbs: string[]) => ({
    ...CODE,
    permissions: s.editorGroup.permissions.filter((p) => !verbs.includes(p)),
  })
  const becomes = (preview: Preview) => preview.items.map((i) => [i.name, i.becomes])
  const nameOf = async (s: Site, key: string) => (await s.nodes.byKey(key))?.text

  test('who may not delete leaves the pages it made as drafts, and it can be undone in its turn', async () => {
    const s = await site()
    const who = await s.person('nodelete', without(s, DocumentPermissions.Delete))
    const [home] = (await s.live({ name: 'Home' })) as [string]
    const space = await s.workspace(s.admin, 'Sale')
    await s.edit(s.admin, home, 'Home', 'Sale on', space)
    const offers = await s.make(s.admin, 'Offers', { workspace: space })
    const deals = await s.make(s.admin, 'Deals', { parent: offers, workspace: space })
    const change = await s.publish(s.admin, space)
    // Someone who may delete is shown, and gets, the recycle bin.
    expect(becomes(await s.admin.json<Preview>(`${CHANGES}/${change}/revert`))).toContainEqual([
      'Offers',
      'bin',
    ])
    expect(await who.json(`${CHANGES}/${change}?undo=true`)).toMatchObject({ mayUndo: true })
    expect(becomes(await who.json<Preview>(`${CHANGES}/${change}/revert`)).sort()).toEqual([
      ['Deals', 'unpublished'],
      ['Home', 'back'],
      ['Offers', 'unpublished'],
    ])
    const done = await s.undone(who, change)
    expect(done.drafts.map((d) => d.name)).toEqual(['Offers', 'Deals'])
    expect(await s.bodyOf(home)).toEqual({ body: 'Home first', live: true })
    expect(await s.bodyOf(offers)).toEqual({ body: 'Offers first', live: false })
    expect(await s.bodyOf(deals)).toEqual({ body: 'Deals first', live: false })
    expect(await s.parentOf(deals)).toBe(offers)
    await s.undone(who, done.revertId)
    expect(await s.bodyOf(offers)).toEqual({ body: 'Offers first', live: true })
    expect(await s.bodyOf(deals)).toEqual({ body: 'Deals first', live: true })
  })

  test('without Unpublish it is refused as before, and nothing else is gained', async () => {
    const s = await site()
    const neither = await s.person(
      'neither',
      without(s, DocumentPermissions.Delete, DocumentPermissions.Unpublish),
    )
    const noDelete = await s.person('nodelete', without(s, DocumentPermissions.Delete))
    const english = await s.person('elsewhere', {
      ...without(s, DocumentPermissions.Delete),
      startNodes: {
        ...s.editorGroup.startNodes,
        document: { root: false, key: (await s.live({ name: 'Corner' }))[0] as string },
      },
    })
    const space = await s.workspace(s.admin, 'Offers')
    const offers = await s.make(s.admin, 'Offers', { workspace: space })
    const change = await s.publish(s.admin, space)
    for (const who of [neither, english]) {
      const refused = await s.undo(who, change)
      expect(refused.status).toBe(403)
      expect((await who.call(`${CHANGES}/${change}/revert`)).status).toBe(403)
    }
    expect(
      ((await (await s.undo(neither, change)).json()) as { refusals: string[] }).refusals,
    ).toEqual(['You may not trash the page "Offers".'])
    expect(await s.bodyOf(offers)).toEqual({ body: 'Offers first', live: true })
    // Undoing a delete puts a page out of the bin: undone in its turn, it still asks Delete.
    const bin = await s.workspace(s.admin, 'Tidy')
    await s.ok(
      await s.call(s.admin, 'PUT', `${V1}/document/${offers}/move-to-recycle-bin`, {}, bin),
    )
    const tidy = await s.publish(s.admin, bin)
    const back = await s.undone(s.admin, tidy)
    expect((await s.undo(noDelete, back.revertId)).status).toBe(403)
    expect(await s.bodyOf(offers)).toEqual({ body: 'Offers first', live: true })
  })

  test('each page on its own rights, one above a draft staying with it', async () => {
    const s = await site()
    const space = await s.workspace(s.admin, 'Offers')
    const top = await s.make(s.admin, 'Top', { workspace: space })
    const kept = await s.make(s.admin, 'Kept', { parent: top, workspace: space })
    const other = await s.make(s.admin, 'Other', { parent: top, workspace: space })
    const lone = await s.make(s.admin, 'Lone', { workspace: space })
    const change = await s.publish(s.admin, space)
    const who = await s.person('some', {
      ...CODE,
      granular: s.editorGroup.permissions
        .filter((p) => p !== DocumentPermissions.Delete)
        .map((permission) => ({ key: kept, permission, context: 'Document' })),
    })
    expect(
      new Map(
        becomes(await who.json<Preview>(`${CHANGES}/${change}/revert`)) as [string, string][],
      ),
    ).toEqual(
      new Map([
        ['Top', 'unpublished'],
        ['Kept', 'unpublished'],
        ['Other', 'bin'],
        ['Lone', 'bin'],
      ]),
    )
    await s.undone(who, change)
    expect(await s.parentOf(kept)).toBe(top)
    expect(await s.bodyOf(top)).toEqual({ body: 'Top first', live: false })
    expect(await s.parentOf(other)).toBe('bin')
    expect(await s.parentOf(lone)).toBe('bin')
  })

  test('edited or added to since, it is in the way, and nothing newer goes', async () => {
    const s = await site()
    const who = await s.person('nodelete', without(s, DocumentPermissions.Delete))
    const space = await s.workspace(s.admin, 'Offers')
    const offers = await s.make(s.admin, 'Offers', { workspace: space })
    const change = await s.publish(s.admin, space)
    const [late] = (await s.live({ name: 'Late', parent: offers })) as [string]
    const inTheWay = async (id: string) =>
      (await who.json<Preview>(`${CHANGES}/${id}/revert`)).inTheWay.map((r) => r.name)
    expect(await inTheWay(change)).toEqual(['Offers'])
    expect((await s.undo(who, change)).status).toBe(409)
    expect(await s.bodyOf(late)).toEqual({ body: 'Late first', live: true })

    const second = await s.workspace(s.admin, 'News')
    const news = await s.make(s.admin, 'News', { workspace: second })
    const made = await s.publish(s.admin, second)
    const third = await s.workspace(s.admin, 'More news')
    await s.edit(s.admin, news, 'News', 'Newer', third)
    await s.publish(s.admin, third)
    expect(await inTheWay(made)).toEqual(['News'])
    expect((await s.undo(who, made)).status).toBe(409)
    expect(await s.bodyOf(news)).toEqual({ body: 'Newer', live: true })
  })

  test('a page that comes back keeps its name, and the draft takes another', async () => {
    const s = await site()
    const who = await s.person('nodelete', without(s, DocumentPermissions.Delete))
    const [old] = (await s.live({ name: 'Offers' })) as [string]
    const space = await s.workspace(s.admin, 'New offers')
    await s.ok(await s.call(s.admin, 'PUT', `${V1}/document/${old}/move-to-recycle-bin`, {}, space))
    const made = await s.make(s.admin, 'Offers', { workspace: space })
    const change = await s.publish(s.admin, space)
    // Who may not delete either page can't undo the delete either.
    const refused = await s.undo(who, change)
    expect(refused.status).toBe(403)
    const mover = await s.person('atnew', {
      ...CODE,
      granular: s.editorGroup.permissions
        .filter((p) => p !== DocumentPermissions.Delete)
        .map((permission) => ({ key: made, permission, context: 'Document' })),
    })
    await s.undone(mover, change)
    expect(await nameOf(s, old)).toBe('Offers')
    expect(await s.bodyOf(old)).toEqual({ body: 'Offers first', live: true })
    expect(await nameOf(s, made)).toBe('Offers (1)')
    expect(await s.bodyOf(made)).toEqual({ body: 'Offers first', live: false })
  })

  test('a page of a type the change made has nothing to stay as, so it is refused', async () => {
    const s = await site()
    const who = await s.person('nodelete', without(s, DocumentPermissions.Delete))
    const note = (await s.types.byAlias('note'))?.key as string
    const own = await s.admin.json<Record<string, unknown>>(`${V1}/document-type/${note}`)
    const space = await s.workspace(s.admin, 'Events')
    const event = crypto.randomUUID()
    await s.ok(
      await s.call(
        s.admin,
        'POST',
        `${V1}/document-type`,
        {
          ...own,
          id: event,
          alias: 'event',
          name: 'Event',
          properties: [],
          containers: [],
          allowedTemplates: [],
          defaultTemplate: null,
        },
        space,
      ),
      201,
    )
    const change = await (async () => {
      await s.ok(
        await s.call(
          s.admin,
          'POST',
          `${V1}/document`,
          {
            documentType: { id: event },
            template: null,
            parent: null,
            values: [],
            variants: [{ culture: null, segment: null, name: 'Party' }],
          },
          space,
        ),
        201,
      )
      return s.publish(s.admin, space)
    })()
    const refused = await s.undo(who, change)
    expect(refused.status).toBe(403)
    expect(await refused.json()).toMatchObject({
      refusals: ['You may not trash the page "Party".'],
    })
  })

  test('a Library item it made stays as a draft too, and media asks what it did', async () => {
    const s = await site()
    const who = await s.person('nodelete', without(s, ElementPermissions.Delete))
    const space = await s.workspace(s.admin, 'Quotes')
    const made = await s.ok(
      await s.call(
        s.admin,
        'POST',
        `${V1}/element`,
        {
          documentType: { id: (await s.types.byAlias('quote'))?.key },
          parent: null,
          values: [{ alias: 'body', culture: null, segment: null, value: 'Hello' }],
          variants: [{ culture: null, segment: null, name: 'Greeting' }],
        },
        space,
      ),
      201,
    )
    const key = made.headers.get('umb-generated-resource') as string
    const change = await s.publish(s.admin, space)
    expect(becomes(await who.json<Preview>(`${CHANGES}/${change}/revert`))).toEqual([
      ['Greeting', 'unpublished'],
    ])
    await s.undone(who, change)
    const item = await s.admin.json<{ isTrashed: boolean; variants: Array<{ state: string }> }>(
      `${V1}/element/${key}`,
    )
    expect(item.isTrashed).toBe(false)
    expect(item.variants[0]?.state).toBe('Draft')
  })

  test('a draft that does not come back is named before as it is after', async () => {
    aboutMain('1123')
    const s = await site()
    const who = await s.person('nodelete', without(s, DocumentPermissions.Delete))
    const [home, about, plain] = (await s.live(
      { name: 'Home' },
      { name: 'About' },
      { name: 'Plain' },
    )) as [string, string, string]
    // A draft on top of what is live, saved straight in Main.
    await s.ok(
      await s.call(s.admin, 'PUT', `${V1}/document/${about}`, {
        template: null,
        values: [{ alias: 'body', culture: null, segment: null, value: 'About, half done' }],
        variants: [{ culture: null, segment: null, name: 'About' }],
      }),
    )
    const space = await s.workspace(s.admin, 'Sale')
    await s.edit(s.admin, home, 'Home', 'Sale on', space)
    await s.edit(s.admin, about, 'About', 'About the sale', space)
    await s.edit(s.admin, plain, 'Plain', 'Plain sale', space)
    const offers = await s.make(s.admin, 'Offers', { workspace: space })
    const change = await s.publish(s.admin, space)
    const before = await who.json<Preview>(`${CHANGES}/${change}/revert`)
    expect(before.notBack).toEqual([{ name: 'About', what: 'draft' }])
    const done = await s.undone(who, change)
    expect(done.notBack).toEqual(before.notBack)
    expect(done.drafts).toEqual([{ key: offers, name: 'Offers' }])
    expect(await s.bodyOf(offers)).toEqual({ body: 'Offers first', live: false })
    expect(await s.bodyOf(about)).toEqual({
      body: 'About first',
      live: true,
    })
  })
})
