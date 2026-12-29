/**
 * Story 998: how a type is laid out in a workspace, the order of its fields, its tabs and groups
 * and the comments in its file, goes live with it, and is never dropped without a word.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { mergeTypeDefinition } from '../packages/server/src/definition-merge.ts'
import { openDefinitionTree } from '../packages/server/src/definition-tree.ts'
import { createWorkspaceSchema } from '../packages/server/src/workspace-schema.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const field = (alias: string, indent = '        ') =>
  `${indent}${alias}: { type: textstring, name: '${alias[0]?.toUpperCase()}${alias.slice(1)}' },\n`
const fields = (...aliases: string[]) => aliases.map((a) => field(a)).join('')

/** A type's file of two tabs, the second with a group. */
const typeText = (
  make: string,
  alias: string,
  { first = 'Content', content = ['title', 'summary', 'body'], more = '', links = ['link'] } = {},
) => `import { ${make}, textstring } from '@crombolo/crombolo/schema'

// What it is for.
export const ${alias} = ${make}({
  name: '${alias}',
  tabs: [
    {
      name: '${first}',
      properties: {
${fields(...content)}      },
    },
    {
      name: 'Extra',
      groups: [
        {
          name: 'Links',
          properties: {
${links.map((a) => field(a, '            ')).join('')}          },
        },
${more}      ],
    },
  ],
})
`
const KINDS = [
  ['page', 'pageType', 'components/content-types/article.type.ts', 'article'],
  ['block', 'blockType', 'components/content-types/card.type.ts', 'card'],
  ['composition', 'composition', 'components/content-types/shared.type.ts', 'shared'],
  ['media', 'mediaType', 'components/media-types/photo.type.ts', 'photo'],
] as const
const EMPTY = "        {\n          name: 'Later',\n        },\n"

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'type-layout-'))
  dirs.push(root)
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  put('schema/schema.ts', SCHEMA_TS)
  for (const [, make, path, alias] of KINDS) put(path, typeText(make, alias))
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      schemaWritable: true,
      workspaces: true,
    },
  })
  open.push(h)
  const db = h.server.db
  const made = await h.post(WORKSPACES, { name: 'Here' })
  const { key } = (await made.json()) as { key: string }
  const id = (await new WorkspaceRepository(db).byKey(key))?.id as number
  const store = new WorkspaceFileRepository(db)
  return {
    h,
    db,
    put,
    main: (path: string) => readFileSync(join(root, path), 'utf8'),
    write: (path: string, text: string) => store.write(id, path, text, 'additive'),
    there: async (path: string) => (await store.files(id)).get(path),
    publish: () => h.post(`${WORKSPACES}/${key}/publish`, {}),
    update: () => h.post(`${WORKSPACES}/${key}/update`, {}),
  }
}

/** Where each name is in a file, in order: how it is laid out. */
const laidOut = (text: string | undefined) =>
  [...(text ?? '').matchAll(/name: '([^']+)'/g)].map((m) => m[1]).slice(1)

describe('a type’s file merged with its layout (story 998)', () => {
  const KEY = 'components/content-types/article.type.ts'
  type Laid = Array<{ name: string; fields: string[]; group: string[] }>
  const text = (tabs: Laid) => {
    const said = (list: string[], indent: string) =>
      list.map((a) => `${indent}// About ${a}.\n${field(a, indent)}`).join('')
    return `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const article = pageType({
  name: 'Article',
  tabs: [
${tabs
  .map(
    ({ name, fields, group }) => `    // Tab ${name}.
    {
      name: '${name}',
      properties: {
${said(fields, '        ')}      },
      groups: [
        {
          name: 'Inside',
          properties: {
${said(group, '            ')}          },
        },
      ],
    },
`,
  )
  .join('')}  ],
})
`
  }

  test('whatever each side did, both’s fields and comments are in what is written', () => {
    let seed = 998
    const pick = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return Math.floor((seed / 2147483648) * n)
    }
    const changed = (was: Laid, own: string): Laid => {
      const out = structuredClone(was)
      for (let n = pick(3); n >= 0; n--) {
        const lists = out.flatMap((tab) => [tab.fields, tab.group])
        const [from, to] = [lists[pick(lists.length)], lists[pick(lists.length)]] as [
          string[],
          string[],
        ]
        const what = pick(3)
        if (what === 0) to.splice(pick(to.length + 1), 0, `${own}${n}`)
        else if (what === 1 && from.length > 0)
          to.splice(pick(to.length + 1), 0, ...from.splice(pick(from.length), 1))
        else out.reverse()
      }
      return out
    }
    const was: Laid = [
      { name: 'One', fields: ['a', 'b'], group: ['c'] },
      { name: 'Two', fields: ['d'], group: ['e', 'f'] },
    ]
    const tree = openDefinitionTree(new Map([[KEY, text(was)]]), {
      siteDir: '/site',
      schemaDir: '/site/schema',
      componentsDir: '/site/components',
    })
    const about = (from: string) => [...from.matchAll(/\/\/ About (\w+)\.\n\s*(\w+):/g)]
    let whole = 0
    try {
      for (let n = 0; n < 300; n++) {
        const [mine, theirs] = [text(changed(was, 'm')), text(changed(was, 't'))]
        const now = mergeTypeDefinition(tree, KEY, text(was), mine, theirs, { otherType: false })
        if (!now || !('text' in now)) continue
        whole++
        const said = about(now.text)
        for (const [, comment, alias] of said) expect(comment).toBe(alias as string)
        expect(said.map((m) => m[2]).sort()).toEqual(
          [...new Set([...about(mine), ...about(theirs)].map((m) => m[2]))].sort(),
        )
      }
    } finally {
      tree.close()
    }
    expect(whole).toBeGreaterThan(100)
  })
})

describe(`a type laid out again in a workspace (${dialectUnderTest}, story 998)`, () => {
  for (const [kind, make, path, alias] of KINDS) {
    test(`a ${kind} type Main left alone is published as its file is there`, async () => {
      const s = await site()
      const mine = typeText(make, alias, {
        first: 'Words',
        content: ['body', 'title'],
        links: ['summary', 'link'],
        more: EMPTY,
      }).replace('// What it is for.', '// What it is for, said better.')
      await s.write(path, mine)
      const published = await s.publish()
      expect(published.status, await published.clone().text()).toBe(200)
      expect(s.main(path)).toBe(mine)
    }, 30_000)

    test(`a ${kind} type Main added a field to is published as laid out there, with the field`, async () => {
      const s = await site()
      const layout = {
        first: 'Words',
        content: ['body', 'title'],
        links: ['summary', 'link'],
        more: EMPTY,
      }
      const comment = (text: string) =>
        text.replace('// What it is for.', '// What it is for, said better.')
      await s.write(path, comment(typeText(make, alias, layout)))
      s.put(path, typeText(make, alias, { content: ['title', 'summary', 'body', 'extra'] }))
      const published = await s.publish()
      expect(published.status, await published.clone().text()).toBe(200)
      expect(s.main(path)).toBe(
        comment(typeText(make, alias, { ...layout, content: ['body', 'extra', 'title'] })),
      )
    }, 30_000)
  }

  const [, make, path, alias] = KINDS[0]

  test('Main’s own layout stays where only Main changed it', async () => {
    const s = await site()
    await s.write(path, typeText(make, alias, { content: ['title', 'summary', 'body', 'extra'] }))
    s.put(path, typeText(make, alias, { first: 'Words', content: ['body', 'summary', 'title'] }))
    expect((await s.publish()).status).toBe(200)
    expect(laidOut(s.main(path))).toEqual([
      'Words',
      'Body',
      'Extra',
      'Summary',
      'Title',
      'Extra',
      'Links',
      'Link',
    ])
  }, 30_000)

  for (const [says, mine, theirs] of [
    [
      'a field moved to two places',
      { content: ['title', 'body'], links: ['link', 'summary'] },
      {
        content: ['title', 'body'],
        more: `        {\n          name: 'More',\n          properties: {\n${field('summary', '            ')}          },\n        },\n`,
      },
    ],
    [
      'fields put in two orders',
      { content: ['body', 'title', 'summary'] },
      { content: ['summary', 'title', 'body'] },
    ],
    ['a tab given two names', { first: 'Words' }, { first: 'Text' }],
  ] as const)
    test(`${says} is a conflict, and Main stays as it is`, async () => {
      const s = await site()
      const of = (more: object) => typeText(make, alias, more)
      await s.write(path, of(mine))
      s.put(path, of(theirs))
      const refused = await s.publish()
      expect(refused.status).toBe(409)
      expect(await refused.text()).toContain('article.type.ts')
      expect(s.main(path)).toBe(of(theirs))
      const updated = (await (await s.update()).json()) as { conflicts?: unknown[] }
      expect(JSON.stringify(updated)).toContain('article.type.ts')
      expect(await s.there(path)).toBe(of(mine))
    }, 30_000)

  test('Update from Main keeps the layout and brings Main’s field', async () => {
    const s = await site()
    const layout = { first: 'Words', content: ['body', 'title'], links: ['summary', 'link'] }
    await s.write(path, typeText(make, alias, layout))
    s.put(path, typeText(make, alias, { content: ['title', 'summary', 'body', 'extra'] }))
    const updated = await s.update()
    expect(updated.status, await updated.clone().text()).toBe(200)
    const mine = typeText(make, alias, { ...layout, content: ['body', 'extra', 'title'] })
    expect(await s.there(path)).toBe(mine)
    expect((await s.publish()).status).toBe(200)
    expect(s.main(path)).toBe(mine)
  }, 30_000)

  test('a comment each side changed otherwise is a conflict, never dropped', async () => {
    const s = await site()
    const said = (words: string, more = {}) =>
      typeText(make, alias, more).replace('// What it is for.', words)
    await s.write(path, said('// Mine.', { content: ['body', 'summary', 'title'] }))
    s.put(path, said('// Theirs.', { content: ['title', 'summary', 'body', 'extra'] }))
    expect((await s.publish()).status).toBe(409)
  }, 30_000)

  test('two copies of a workspace on two sites come out the same, layout and all', async () => {
    const s = await site()
    const schema = createWorkspaceSchema(s.db, s.h.server.config, {
      nodeId: 'test',
      nodeState: { version: '1.0.0', revision: 0 } as never,
    })
    const base = typeText(make, alias)
    const moved = typeText(make, alias, { content: ['title', 'body'], links: ['link', 'summary'] })
    const changed = base.replace("name: 'Summary'", "name: 'In short'")
    for (const [mine, theirs] of [
      [moved, changed],
      [changed, moved],
    ] as const) {
      const merged = await schema.merged(path, base, mine, theirs)
      expect(laidOut(merged?.text ?? undefined)).toEqual([
        'Content',
        'Title',
        'Body',
        'Extra',
        'Links',
        'Link',
        'In short',
      ])
    }
    const elsewhere = typeText(make, alias, { content: ['summary', 'title', 'body'] })
    const again = typeText(make, alias, { content: ['title', 'body', 'summary'] })
    expect(await schema.merged(path, base, elsewhere, again)).toBeUndefined()
  }, 30_000)
})
