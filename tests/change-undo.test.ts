/**
 * Story 833: whoever may publish a change may undo it. The rights publishing asks are asked
 * of every page and file, on every route; where a workflow covers something or Main takes
 * changes only from a workspace, the undo is held in one; an administrator chooses.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  DocumentRepository,
  NodeRepository,
  UserGroupRepository,
} from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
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

async function site(options: { workspaceOnly?: boolean; workflow?: boolean } = {}) {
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
    ...(options.workflow ? { 'components/workflows/signOff.ts': WORKFLOW } : {}),
  })
  const admin = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
      mainWorkspaceOnly: options.workspaceOnly === true,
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
    remote,
    bodyOf,
    parentOf,
    childrenOf,
    css,
    sale,
  }
}

type Site = Awaited<ReturnType<typeof site>>
interface Preview {
  name: string
  items: Array<{ name: string; becomes: string }>
  covered: Array<{ workflow: string; items: string[] }>
  inWorkspace: boolean
  mayChoose: boolean
  inTheWay: Array<{ name: string; by: string | null }>
}

const CODE = { sections: ['site', 'pages', 'media', 'library', 'code', 'types'] }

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
  test('someone holding every right puts all of it back at once, and its history names them', async () => {
    const s = await site()
    const who = await s.person('studio', CODE)
    const { change, asItWas } = await everything(s, who)
    const before = await who.json<Preview>(`${CHANGES}/${change}/revert`)
    expect(before).toMatchObject({
      name: 'Spring sale',
      inWorkspace: false,
      mayChoose: false,
      covered: [],
      inTheWay: [],
    })
    const becomes = new Map(before.items.map((i) => [i.name, i.becomes]))
    expect(becomes.get('Home')).toBe('back')
    expect(becomes.get('Old')).toBe('back')
    expect(becomes.get('Offers')).toBe('bin')
    expect(becomes.get('stylesheets/sale.css')).toBe('removed')
    const done = (await (await s.ok(await s.undo(who, change))).json()) as { revertId: string }
    await asItWas()
    const me = (await who.json<{ id: string }>(`${V1}/user/current`)).id
    expect(await who.json(`${CHANGES}/${change}`)).toMatchObject({
      status: 'reverted',
      undone: { id: done.revertId, by: { key: me, name: 'studio@example.com' } },
    })
    // The undo is a change, undone in its turn.
    await s.ok(await s.undo(who, done.revertId))
    expect(s.sale()).toBe(true)
  })

  test('held in a workspace, nothing in Main changes until it is published, and then all of it does', async () => {
    const s = await site({ workspaceOnly: true })
    const who = await s.person('studio', CODE)
    const { change, home, about, box, asItWas } = await everything(s, who)
    expect(await who.json<Preview>(`${CHANGES}/${change}/revert`)).toMatchObject({
      inWorkspace: true,
      mayChoose: false,
    })
    const done = (await (await s.ok(await s.undo(who, change))).json()) as {
      revertId: null
      undoWorkspace: { key: string; name: string }
    }
    expect(done.revertId).toBeNull()
    expect(done.undoWorkspace.name).toBe('Undo Spring sale')
    expect(await s.bodyOf(home)).toEqual({ body: 'Sale on', live: true })
    expect(await s.parentOf(about)).toBe(box)
    expect(s.sale()).toBe(true)
    await s.publish(who, done.undoWorkspace.key)
    await asItWas()
  })

  test('an administrator undoes at once as before, or chooses the workspace', async () => {
    const s = await site({ workspaceOnly: true })
    const [home] = (await s.live({ name: 'Home' })) as [string]
    const space = await s.workspace(s.admin, 'Sale')
    await s.edit(s.admin, home, 'Home', 'Sale on', space)
    const change = await s.publish(s.admin, space)
    expect(await s.admin.json<Preview>(`${CHANGES}/${change}/revert`)).toMatchObject({
      inWorkspace: false,
      mayChoose: true,
    })
    const held = await s.ok(await s.undo(s.admin, change, { inWorkspace: true }))
    expect(await held.json()).toMatchObject({ undoWorkspace: { name: 'Undo Sale' } })
    expect(await s.bodyOf(home)).toEqual({ body: 'Sale on', live: true })
    await s.ok(await s.undo(s.admin, change))
    expect(await s.bodyOf(home)).toEqual({ body: 'Home first', live: true })
  })

  test('a workflow covering a page puts the undo in a workspace, naming both', async () => {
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
      undoWorkspace: { key: string }
    }
    expect(await s.bodyOf(terms)).toEqual({ body: 'Stricter', live: true })
    expect(
      (await s.call(who, 'POST', `${WORKSPACES}/${done.undoWorkspace.key}/publish`, {})).status,
    ).not.toBe(200)
    expect(await s.bodyOf(terms)).toEqual({ body: 'Stricter', live: true })
    await s.publish(who, done.undoWorkspace.key)
    expect(await s.bodyOf(terms)).toEqual({ body: 'Terms first', live: true })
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
      'You may not change the site’s templates, actions, routes, middleware, stylesheets or scripts.',
    ])
    expect((await noCode.call(`${CHANGES}/${change}/revert`)).status).toBe(403)
    expect((await s.undo(noCode, change, { inWorkspace: true })).status).toBe(403)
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
    expect((await s.undo(who, change, { inWorkspace: true })).status).toBe(409)
    expect(await s.bodyOf(home)).toEqual({ body: 'Sale on', live: true })
  })

  test('a delete made straight in Main puts the page back under its parent; undone in its turn, it goes again', async () => {
    const s = await site()
    const who = await s.person('studio')
    const [home] = (await s.live({ name: 'Home' })) as [string]
    const [news] = (await s.live({ name: 'News', parent: home })) as [string]
    await s.ok(await s.call(who, 'PUT', `${V1}/document/${news}/move-to-recycle-bin`, {}))
    const latest = async () =>
      (await s.admin.json<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id as string
    const deleted = await latest()
    const back = (await (await s.ok(await s.undo(who, deleted))).json()) as { revertId: string }
    expect(await s.parentOf(news)).toBe(home)
    expect(await s.bodyOf(news)).toEqual({ body: 'News first', live: true })
    await s.ok(await s.undo(who, back.revertId))
    expect(await s.parentOf(news)).toBe('bin')
    const [late] = (await s.live({ name: 'Late', parent: home })) as [string]
    await s.ok(await s.call(who, 'PUT', `${V1}/document/${late}/move-to-recycle-bin`, {}))
    const again = await latest()
    await s.ok(await s.call(s.admin, 'DELETE', `${V1}/recycle-bin/document/${late}`))
    await s.ok(await s.undo(who, again))
    expect(await s.parentOf(late)).toBe(home)
  })

  for (const inWorkspace of [false, true])
    test(`a type it made, one it changed and a page of each go back ${inWorkspace ? 'in a workspace' : 'at once'}`, async () => {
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

      const done = (await (await s.ok(await s.undo(s.admin, change, { inWorkspace }))).json()) as {
        undoWorkspace?: { key: string }
      }
      if (inWorkspace) {
        expect(await s.types.byAlias('event')).toBeDefined()
        await s.publish(s.admin, done.undoWorkspace?.key as string)
      }
      expect((await s.types.byAlias('note'))?.icon).toBe(own.icon as string)
      expect(await s.types.byAlias('event')).toBeUndefined()
      expect(await s.parentOf(party)).toBe('bin')
      expect(await s.bodyOf(home)).toEqual({ body: 'Home first', live: true })
    })

  test('two undoing it at once: one does, and the other is told', async () => {
    const s = await site()
    const who = await s.person('studio')
    const [home] = (await s.live({ name: 'Home' })) as [string]
    const space = await s.workspace(who, 'Sale')
    await s.edit(who, home, 'Home', 'Sale on', space)
    const change = await s.publish(who, space)
    const both = await Promise.all([s.undo(who, change), s.undo(s.admin, change)])
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
    expect(await s.bodyOf(home)).toEqual({ body: 'Home first', live: true })
  })

  test('a page moved to the recycle bin and emptied from it is made again', async () => {
    const s = await site()
    const who = await s.person('studio')
    const [home] = (await s.live({ name: 'Home' })) as [string]
    const space = await s.workspace(who, 'Tidy')
    await s.ok(await s.call(who, 'PUT', `${V1}/document/${home}/move-to-recycle-bin`, {}, space))
    const change = await s.publish(who, space)
    await s.ok(await s.call(s.admin, 'DELETE', `${V1}/recycle-bin/document/${home}`))
    await s.ok(await s.undo(who, change))
    expect(await s.bodyOf(home)).toEqual({ body: 'Home first', live: true })
  })
})
