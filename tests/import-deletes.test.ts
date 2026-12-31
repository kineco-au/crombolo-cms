/**
 * Story 837: an import into a workspace deletes the files it is given, and no others: each weighed
 * against the site as it is now, kept where someone changed it or pages use it, refused where it is
 * no file an import deletes or another still imports it.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { importersOf } from '../packages/server/src/import-deletes.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  CARD,
  type DeployingSite,
  deployingSite,
  deployment,
  FILES,
  LONE,
  NOTICE_VIEW,
  OLD_ROUTE,
  PAGE_VIEW,
  sha256,
} from './support/deploying-site.ts'
import { ORIGIN, signInAsGroup, V1 } from './support/harness.ts'

const open: DeployingSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
const site = async (options?: Parameters<typeof deployingSite>[0]) => {
  const s = await deployingSite(options)
  open.push(s)
  return s
}
/** What the repository last sent of a file. */
const sent = (path: string) => ({ path, text: FILES[path] as string })
/** What a linked folder's files are exported as. */
const ELSEWHERE = ['card', 'lone', 'linked'].map((name) => `components/elsewhere/${name}.tsx`)
/** The deployment with these files deleted in the repository. */
const without =
  (...paths: string[]) =>
  (files: Map<string, string>) => {
    for (const path of paths) files.delete(path)
  }

test('an importer is found however it writes the file, and not in a comment', () => {
  const files = new Map([
    ['components/a.tsx', "import { B } from './b'"],
    ['components/c.tsx', "export { B } from './b.tsx'"],
    ['components/d.ts', "const B = await import('./B.js')"],
    ['components/e.ts', "// import { B } from './b'\nexport const e = 1"],
    ['components/f.ts', "import './folder'"],
    ['stylesheets/site.css', "@plugin '../components/b.tsx';"],
    ['jobs/tidy.ts', "import type { B } from '../components/b.tsx'"],
  ])
  const gone = new Set(['components/b.tsx', 'components/folder/index.ts'])
  expect(importersOf(files, gone).map((one) => `${one.file} ${one.imports}`)).toEqual([
    'components/a.tsx components/b.tsx',
    'components/c.tsx components/b.tsx',
    'components/d.ts components/b.tsx',
    'jobs/tidy.ts components/b.tsx',
    'stylesheets/site.css components/b.tsx',
    'components/f.ts components/folder/index.ts',
  ])
})

describe(`files an import deletes (${dialectUnderTest}, story 837)`, () => {
  test('a route deleted: staged whatever covers it, asked about, and gone once published', async () => {
    const s = await site()
    const bytes = await deployment(s.h, without(OLD_ROUTE, LONE))
    const live = () => s.h.server.fetch(new Request(`${ORIGIN}/api/old`))
    expect((await live()).status).toBe(200)

    // Without the list it deletes nothing.
    const plain = await s.apply(bytes)
    expect(plain.status, JSON.stringify(plain.body)).toBe(200)
    expect(plain.body.deletes).toBeUndefined()
    expect(existsSync(join(s.root, OLD_ROUTE))).toBe(true)

    const deleteFiles = [
      sent(OLD_ROUTE),
      { path: LONE, hash: sha256(FILES[LONE] as string).toUpperCase() },
      { path: 'components/shared/never.tsx', text: 'x' },
    ]
    const dry = await s.apply(bytes, { dryRun: true, deleteFiles })
    const became = {
      deleted: [OLD_ROUTE, LONE],
      kept: [],
      gone: ['components/shared/never.tsx'],
    }
    expect(dry.body.deletes, JSON.stringify(dry.body)).toEqual(became)
    const listed = (await (await s.send('GET', s.workspaces)).json()) as unknown
    expect(JSON.stringify(listed)).not.toContain('Deploy')

    const staged = await s.apply(bytes, { deleteFiles })
    expect(staged.status, JSON.stringify(staged.body)).toBe(200)
    expect(staged.body).toMatchObject({ deletes: became, request: null })
    const key = staged.body.workspace?.key as string
    expect((await s.diff(key)).files.map((f) => f.path).sort()).toEqual([OLD_ROUTE, LONE].sort())
    expect((await live()).status).toBe(200)

    await s.editable(key)
    const stopped = await s.publish(key)
    expect(stopped.status).toBe(409)
    expect(stopped.says).toContain('route-removed')
    expect(stopped.says).toContain(`file-removed:${LONE}`)
    const done = await s.publish(key, ['route-removed', 'file-removed'])
    expect(done.status, done.says).toBe(200)
    expect(existsSync(join(s.root, OLD_ROUTE))).toBe(false)
    expect(existsSync(join(s.root, LONE))).toBe(false)
    expect((await live()).status).toBe(404)
  }, 60_000)

  test('undone in the workspace, a file is not deleted', async () => {
    const s = await site()
    const staged = await s.apply(await deployment(s.h, without(LONE)), {
      deleteFiles: [sent(LONE)],
    })
    const key = staged.body.workspace?.key as string
    await s.editable(key)
    await s.ok(await s.send('DELETE', `${s.workspaces}/${key}/changes`, { path: LONE }))
    expect((await s.diff(key)).files).toEqual([])
  }, 30_000)

  test('nothing outside components, no definition, and no other spelling of a path', async () => {
    const s = await site()
    symlinkSync(join(s.root, LONE), join(s.root, 'components/shared/linked.tsx'))
    symlinkSync(join(s.root, 'components/shared'), join(s.root, 'components/elsewhere'))
    const bytes = await deployment(
      s.h,
      without(OLD_ROUTE, 'components/shared/linked.tsx', ...ELSEWHERE),
    )
    const named = [
      ['components/../crombolo.config.ts', 'one place'],
      ['components//routes/old.ts', 'one place'],
      ['components\\routes\\old.ts', 'one place'],
      ['./components/routes/old.ts', 'one place'],
      ['/components/routes/old.ts', 'one place'],
      ['content/pages/home.ts', 'outside'],
      ['stylesheets/site.css', 'outside'],
      ['site/crombolo.config.ts', 'outside'],
      ['schema/schema.ts', 'outside'],
      ['components/content-types/notice.type.ts', 'definition'],
      ['components/data-types/body.type.ts', 'definition'],
      ['components/workflows/pages.ts', 'workflow'],
      ['components/notes.md', 'takes'],
      ['components/Routes/old.ts', `"${OLD_ROUTE}" here`],
      ['components/shared/linked.tsx', 'link'],
      ['components/elsewhere/lone.tsx', 'not a file of this site'],
      [CARD, 'in the import too'],
    ] as const
    const refused = await s.apply(bytes, {
      deleteFiles: named.map(([path]) => ({ path, text: FILES[path] ?? '' })),
    })
    expect(refused.status, JSON.stringify(refused.body)).toBe(409)
    expect(refused.body.items).toHaveLength(named.length)
    for (const [at, [path, why]] of named.entries())
      expect(refused.body.items?.[at], path).toContain(why)
    const twice = await s.apply(bytes, { deleteFiles: [sent(OLD_ROUTE), { path: OLD_ROUTE }] })
    expect(twice.body.items).toEqual([`"${OLD_ROUTE}" is named twice.`])
    for (const deleteFiles of ['x', [{}], [{ path: OLD_ROUTE, hash: 'abc' }], [null]])
      expect((await s.apply(bytes, { deleteFiles })).status).toBe(400)
    const listed = await (await s.send('GET', s.workspaces)).text()
    expect(listed).not.toContain('Deploy')
  }, 30_000)

  test('one changed here since is kept, in Main and in the workspace', async () => {
    const s = await site()
    const bytes = await deployment(s.h, without(OLD_ROUTE, LONE))
    writeFileSync(join(s.root, LONE), 'export const Lone = () => <p>Edited here</p>\n')
    const staged = await s.apply(bytes, { deleteFiles: [sent(OLD_ROUTE), sent(LONE)] })
    expect(staged.body.deletes, JSON.stringify(staged.body)).toEqual({
      deleted: [OLD_ROUTE],
      kept: [
        {
          path: LONE,
          why: 'changed',
          says: `${LONE} is kept: it was changed here since it was last sent.`,
        },
      ],
      gone: [],
    })
    expect((await s.diff(staged.body.workspace?.key as string)).files.map((f) => f.path)).toEqual([
      OLD_ROUTE,
    ])

    // Named again into the same workspace, the route has gone there; and a file it changed is compared as it is there.
    const other = await s.apply(
      await deployment(s.h, (files) => {
        files.delete(OLD_ROUTE)
        files.delete(LONE)
        files.set(NOTICE_VIEW, 'export default () => <aside>Two</aside>\n')
      }),
    )
    expect(other.status, JSON.stringify(other.body)).toBe(409)
    const again = await s.apply(
      await deployment(s.h, (files) => {
        files.delete(OLD_ROUTE)
        files.delete(LONE)
        files.set(NOTICE_VIEW, 'export default () => <aside>Two</aside>\n')
      }),
      { deleteFiles: [sent(OLD_ROUTE)] },
    )
    expect(again.body.deletes, JSON.stringify(again.body)).toEqual({
      deleted: [],
      kept: [],
      gone: [OLD_ROUTE],
    })
    const older = await s.apply(await deployment(s.h, without(OLD_ROUTE, LONE, NOTICE_VIEW)), {
      deleteFiles: [sent(NOTICE_VIEW)],
    })
    expect(older.body.deletes?.kept.map((k) => [k.path, k.why])).toEqual([[NOTICE_VIEW, 'changed']])
    const newer = await s.apply(await deployment(s.h, without(OLD_ROUTE, LONE, NOTICE_VIEW)), {
      deleteFiles: [{ path: NOTICE_VIEW, text: 'export default () => <aside>Two</aside>\n' }],
    })
    expect(newer.body.deletes?.deleted).toEqual([NOTICE_VIEW])
  }, 60_000)

  test('with neither text nor hash, only one an import last wrote is deleted', async () => {
    const s = await site()
    const unknown = await s.apply(await deployment(s.h, without(LONE)), {
      deleteFiles: [{ path: LONE }],
    })
    expect(unknown.body.workspace).toBeNull()
    expect(unknown.body.deletes?.kept).toEqual([
      {
        path: LONE,
        why: 'unknown',
        says: `${LONE} is kept: its last change here was not an import, and what was last sent was not given.`,
      },
    ])

    const brings = 'components/shared/brought.tsx'
    const bring = async (name: string | undefined, text: string) => {
      const staged = await s.apply(await deployment(s.h, (files) => files.set(brings, text)), {
        workspace: name,
        deleteFiles: [{ path: 'components/shared/none.tsx' }],
      })
      return staged.body.workspace?.key as string
    }
    // Published as it came, nobody has changed it.
    const first = await bring(undefined, 'export const one = 1\n')
    const published = await s.publish(first)
    expect(published.status, published.says).toBe(200)
    const known = await s.apply(await deployment(s.h, without(brings)), {
      dryRun: true,
      deleteFiles: [{ path: brings }],
    })
    expect(known.body.deletes?.deleted, JSON.stringify(known.body)).toEqual([brings])
    // Published from a workspace someone opened, it may have been.
    const second = await bring('Second', 'export const one = 2\n')
    await s.editable(second)
    expect((await s.publish(second)).status).toBe(200)
    const opened = await s.apply(await deployment(s.h, without(brings)), {
      dryRun: true,
      deleteFiles: [{ path: brings }],
    })
    expect(opened.body.deletes?.kept.map((k) => k.why)).toEqual(['unknown'])
  }, 60_000)

  test('a template pages use is kept, with how many, those it brings and the workspace’s among them', async () => {
    const s = await site()
    await s.page('contentPage', 'One')
    await s.page('contentPage', 'Two', false)
    const bytes = await deployment(s.h, without(PAGE_VIEW, NOTICE_VIEW))
    const staged = await s.apply(bytes, { deleteFiles: [sent(PAGE_VIEW), sent(NOTICE_VIEW)] })
    expect(staged.body.deletes, JSON.stringify(staged.body)).toEqual({
      deleted: [NOTICE_VIEW],
      kept: [
        {
          path: PAGE_VIEW,
          why: 'pages',
          says: `${PAGE_VIEW} is kept: 2 pages use it, 1 live.`,
          pages: 2,
          livePages: 1,
        },
      ],
      gone: [],
    })

    // A page the import itself brings.
    const notice = (await new ContentTypeRepository(s.h.server.db).byAlias('notice'))?.key as string
    const brought = await s.apply(
      await deployment(s.h, (files, set) => {
        files.delete(NOTICE_VIEW)
        const like = set.nodes.find((n) => n.kind === 'document') as (typeof set.nodes)[number]
        set.nodes.push({
          ...structuredClone(like),
          key: crypto.randomUUID(),
          contentType: { alias: 'notice', key: notice },
          variants: like.variants.map((v) => ({ ...v, name: 'Closed' })),
        })
      }),
      { workspace: 'Brings a page', deleteFiles: [sent(NOTICE_VIEW)] },
    )
    expect(brought.body.deletes?.kept[0], JSON.stringify(brought.body)).toMatchObject({
      why: 'pages',
      pages: 1,
      livePages: 0,
    })

    // Moved, it still draws them.
    const moved = await s.apply(
      await deployment(s.h, (files) => {
        files.delete(PAGE_VIEW)
        files.set(
          'components/content-types/site/contentPage.tsx',
          'export default () => <main />\n',
        )
      }),
      { workspace: 'Moved', dryRun: true, deleteFiles: [sent(PAGE_VIEW)] },
    )
    expect(moved.body.deletes?.deleted, JSON.stringify(moved.body)).toEqual([PAGE_VIEW])
  }, 60_000)

  test('a file another imports refuses the import, by what it adds, changes and deletes', async () => {
    const s = await site({
      files: {
        'jobs/tidy.ts': "import { Lone } from '../components/shared/lone'\nexport default Lone\n",
      },
    })
    const refused = await s.apply(await deployment(s.h, without(CARD, LONE)), {
      deleteFiles: [sent(CARD), sent(LONE)],
    })
    expect(refused.status).toBe(409)
    expect(refused.body.items).toEqual([
      `${PAGE_VIEW} imports ${CARD}.`,
      `jobs/tidy.ts imports ${LONE}.`,
    ])
    // Its only importer goes with it.
    const together = await s.apply(await deployment(s.h, without(CARD, PAGE_VIEW)), {
      dryRun: true,
      deleteFiles: [sent(CARD), sent(PAGE_VIEW)],
    })
    expect(together.body.deletes?.deleted, JSON.stringify(together.body)).toEqual([CARD, PAGE_VIEW])
    // The import takes the import out of its importer.
    const changed = await s.apply(
      await deployment(s.h, (files) => {
        files.delete(CARD)
        files.set(PAGE_VIEW, 'export default () => <main />\n')
      }),
      { dryRun: true, deleteFiles: [sent(CARD)] },
    )
    expect(changed.body.deletes?.deleted, JSON.stringify(changed.body)).toEqual([CARD])
    // It adds one.
    const added = await s.apply(
      await deployment(s.h, (files) => {
        files.delete(CARD)
        files.set(PAGE_VIEW, 'export default () => <main />\n')
        files.set('components/shared/new.tsx', "export { Card } from './card.tsx'\n")
      }),
      { deleteFiles: [sent(CARD)] },
    )
    expect(added.body.items).toEqual([`components/shared/new.tsx imports ${CARD}.`])
    // An importer that is kept still imports it.
    await s.page('contentPage', 'One')
    const kept = await s.apply(await deployment(s.h, without(CARD, PAGE_VIEW)), {
      deleteFiles: [sent(CARD), sent(PAGE_VIEW)],
    })
    expect(kept.body.items).toEqual([`${PAGE_VIEW} imports ${CARD}.`])
  }, 60_000)

  test('publishing any workspace that deletes a template says who uses it, those it made among them', async () => {
    const s = await site({
      files: {
        'components/content-types/card.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const card = blockType({
  name: 'Card',
  properties: { words: { type: textstring, name: 'Words' } },
})
`,
        'components/content-types/card.tsx': 'export default () => <p />\n',
      },
    })
    await s.page('contentPage', 'One')
    await s.page('contentPage', 'Two', false)
    const opened = await s.ok(await s.send('POST', s.workspaces, { name: 'Tidy' }))
    const { key } = (await opened.json()) as { key: string }
    await s.page('contentPage', 'Three', false, key)
    const workspace = await new WorkspaceRepository(s.h.server.db).byKey(key)
    const files = new WorkspaceFileRepository(s.h.server.db)
    for (const path of [PAGE_VIEW, NOTICE_VIEW, LONE])
      await files.write(workspace?.id as number, path, null)
    interface Asked {
      id: string
      loses?: string
      says: string
      pages?: number
      livePages?: number
    }
    const { toAccept } = (await (
      await s.ok(await s.send('GET', `${s.workspaces}/${key}/publish`))
    ).json()) as { toAccept: Asked[] }
    const about = (path: string) => toAccept.find((one) => one.id === `file-removed:${path}`)
    expect(about(PAGE_VIEW), JSON.stringify(toAccept)).toMatchObject({
      loses: '3 pages lose their template, 1 live, 1 new',
      says: `${PAGE_VIEW} is removed. 3 pages lose their template, 1 live, 1 new.`,
      pages: 3,
      livePages: 1,
    })
    // Nothing is made of its type, so nobody is asked (story 1166).
    expect(about(NOTICE_VIEW)).toBeUndefined()
    expect(about(LONE)).toBeDefined()
    expect(about(LONE)?.loses).toBeUndefined()
    const listed = (await (
      await s.ok(
        await s.send(
          'GET',
          `${s.workspaces}/${key}/losing?item=${encodeURIComponent(`file-removed:${PAGE_VIEW}`)}`,
        ),
      )
    ).json()) as {
      total: number
      items: Array<{ name: string; does: string | null; was: string | null }>
    }
    expect(listed.items.map((one) => [one.name, one.does ?? '', one.was ?? ''])).toEqual([
      ['Three', 'new', ''],
      ['One', '', ''],
      ['Two', '', 'down'],
    ])

    // Drawn from another folder instead, nothing is lost.
    await files.write(
      workspace?.id as number,
      'components/content-types/site/contentPage.tsx',
      'export default () => <main />\n',
    )
    const moved = await (await s.send('GET', `${s.workspaces}/${key}/publish`)).text()
    expect(moved).not.toContain('lose their template')
  }, 30_000)

  test('a template removed is asked about unless it is of a type nothing is made of', async () => {
    const block = (
      name: string,
    ) => `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const ${name} = blockType({
  name: '${name}',
  properties: { words: { type: textstring, name: 'Words' } },
})
`
    const view = (name: string) => `components/content-types/${name}.tsx`
    const blocks = ['inMain', 'inThis', 'inAnother', 'nowhere']
    const s = await site({
      files: {
        ...Object.fromEntries(
          blocks.flatMap((name) => [
            [`components/content-types/${name}.type.ts`, block(name)],
            [view(name), 'export default () => <p />\n'],
          ]),
        ),
        'components/data-types/parts.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
${blocks.map((name) => `import { ${name} } from '../content-types/${name}.type.ts'`).join('\n')}

export const parts = dataType({
  name: 'Parts',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [${blocks.map((name) => `{ element: ${name} }`).join(', ')}],
})
`,
        'components/content-types/board.type.ts': `import { pageType } from '@crombolo/crombolo/schema'
import { parts } from '../data-types/parts.type.ts'

export const board = pageType({
  name: 'Board',
  allowAtRoot: true,
  properties: { parts: { type: parts, name: 'Parts' } },
})
`,
        [view('board')]: 'export default () => <main />\n',
        [view('aside')]: 'export default () => <aside />\n',
      },
    })
    const types = new ContentTypeRepository(s.h.server.db)
    const keyOf = async (alias: string) => (await types.byAlias(alias))?.key as string
    const boardWith = async (alias: string, workspace: string) => {
      const contentKey = crypto.randomUUID()
      const value = {
        layout: { 'Umbraco.BlockList': [{ contentKey }] },
        contentData: [
          {
            key: contentKey,
            contentTypeKey: await keyOf(alias),
            values: [{ alias: 'words', culture: null, segment: null, value: 'In a block' }],
          },
        ],
        settingsData: [],
        expose: [{ contentKey, culture: null, segment: null }],
      }
      const body = {
        documentType: { id: await keyOf('board') },
        template: null,
        parent: null,
        values: [{ alias: 'parts', culture: null, segment: null, value }],
        variants: [{ culture: null, segment: null, name: `With ${alias}` }],
      }
      await s.ok(await s.send('POST', `${V1}/document`, body, workspace))
    }
    const opened = async (name: string) =>
      (
        (await (await s.ok(await s.send('POST', s.workspaces, { name }))).json()) as {
          key: string
        }
      ).key
    const published = await opened('Published')
    await boardWith('inMain', published)
    await s.ok(await s.send('POST', `${s.workspaces}/${published}/publish`, {}))
    const key = await opened('Tidy')
    await boardWith('inThis', key)
    await boardWith('inAnother', await opened('Another'))
    const workspace = await new WorkspaceRepository(s.h.server.db).byKey(key)
    const files = new WorkspaceFileRepository(s.h.server.db)
    const removed = [...blocks, 'aside', 'notice']
    for (const name of removed) await files.write(workspace?.id as number, view(name), null)
    const { toAccept } = (await (
      await s.ok(await s.send('GET', `${s.workspaces}/${key}/publish`))
    ).json()) as { toAccept: Array<{ id: string }> }
    const asked = removed.filter((name) =>
      toAccept.some(({ id }) => id === `file-removed:${view(name)}`),
    )
    expect(asked).toEqual(['inMain', 'inThis', 'inAnother', 'aside'])
  }, 30_000)

  test('published at once it is not, until what it takes away is accepted', async () => {
    const s = await site({ config: { mainWorkspaceOnly: true } })
    const staged = await s.apply(await deployment(s.h, without(OLD_ROUTE)), {
      workspace: undefined,
      deploys: true,
      deleteFiles: [sent(OLD_ROUTE)],
    })
    expect(staged.status, JSON.stringify(staged.body)).toBe(200)
    expect(JSON.stringify(staged.body.notSent)).toContain('/api/old')
    expect(existsSync(join(s.root, OLD_ROUTE))).toBe(true)
    const done = await s.publish(staged.body.workspace?.key as string, ['route-removed'])
    expect(done.status, done.says).toBe(200)
    expect(existsSync(join(s.root, OLD_ROUTE))).toBe(false)
  }, 30_000)

  test('it needs what an import of code needs, and never goes past the workflows', async () => {
    const s = await site()
    const bytes = await deployment(s.h, (files) => files.clear())
    const deleteFiles = [sent(LONE)]
    await s.ok(
      await s.h.post(`${V1}/user-group`, {
        name: 'Deployers',
        alias: 'deployers',
        sections: ['Umb.Section.Content'],
        languages: [],
        hasAccessToAllLanguages: true,
        documentRootAccess: true,
        documentStartNode: null,
        mediaRootAccess: true,
        mediaStartNode: null,
        elementRootAccess: false,
        elementStartNode: null,
        fallbackPermissions: [
          'Crombolo.Remote.Pull',
          'Crombolo.Remote.Push',
          'Crombolo.Remote.ApplyTypes',
        ],
        permissions: [],
      }),
    )
    const deployer = await signInAsGroup(s.h, 'deployers')
    const refused = await s.apply(bytes, { deleteFiles }, deployer)
    expect([refused.status, refused.body.code, refused.body.items]).toEqual([
      403,
      'forbidden-code',
      [LONE],
    ])
    const skipping = await s.apply(bytes, { deleteFiles, skipWorkflows: true })
    expect(skipping.status).toBe(400)
    expect(existsSync(join(s.root, LONE))).toBe(true)
  }, 30_000)
})
