/** A signed-in site with a page for members, its sign-in page and its no-access page (story 816). */
import { mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { SystemNodes } from '@crombolo/core'
import { ContentTypeRepository, NodeRepository } from '@crombolo/data'
import type { CromboloConfig } from '@crombolo/server'
import { type Harness, signedInServer, signIn, V1 } from './harness.ts'
import { inMain } from './in-main.ts'
import { SCHEMA_TS, writeFiles } from './schema-files.ts'

export const ACCESS_FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/contentPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
})
`,
  'components/content-types/contentPage.tsx': `export default function Page({ model }) {
  return <main><h1>{model.name}</h1></main>
}
`,
}

export type AccessSite = Awaited<ReturnType<typeof accessSite>>

export async function accessSite(config: Partial<CromboloConfig> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'access-site-'))
  writeFiles(root, ACCESS_FILES)
  for (const dir of ['css', 'scripts', 'media']) mkdirSync(join(root, dir), { recursive: true })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      ...config,
    },
  })
  const { db } = h.server
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const page = async (
    name: string,
    parent: string | null = null,
    workspace?: string,
  ): Promise<string> => {
    if (!workspace) return inMain(h, (main) => page(name, parent, main.workspace))
    const made = await send(
      'POST',
      `${V1}/document`,
      {
        documentType: { id: typeKey },
        parent: parent ? { id: parent } : null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    )
    if (made.status !== 201) throw new Error(`create ${name}: ${await made.text()}`)
    return made.headers.get('umb-generated-resource') as string
  }
  const grouped = await send('POST', `${V1}/member-group`, { name: 'Subscribers' })
  if (grouped.status !== 201) throw new Error(await grouped.text())
  let login = ''
  let denied = ''
  let members = ''
  const rule = (to: { login?: string; denied?: string } = {}) => ({
    memberUserNames: [],
    memberGroupNames: ['Subscribers'],
    loginDocument: { id: to.login ?? login },
    errorDocument: { id: to.denied ?? denied },
  })
  const restrict = async (
    key: string,
    to: { login?: string; denied?: string } = {},
    workspace?: string,
    method = 'POST',
  ): Promise<void> => {
    if (!workspace) return inMain(h, (main) => restrict(key, to, main.workspace, method))
    const set = await send(method, `${V1}/document/${key}/public-access`, rule(to), workspace)
    if (set.status >= 300) throw new Error(`restrict: ${set.status} ${await set.text()}`)
  }
  await inMain(h, async () => {
    await page('Home')
    login = await page('Login')
    denied = await page('Denied')
    members = await page('Members')
    await restrict(members)
  })
  const trash = (key: string, workspace?: string): Promise<Response> =>
    workspace
      ? send('PUT', `${V1}/document/${key}/move-to-recycle-bin`, {}, workspace)
      : inMain(h, (main) => trash(key, main.workspace), { accept: 'all' })
  const del = (key: string, workspace?: string): Promise<Response> =>
    workspace
      ? send('DELETE', `${V1}/document/${key}`, undefined, workspace)
      : inMain(h, (main) => del(key, main.workspace), { accept: 'all' })
  const nodes = new NodeRepository(db)
  return {
    h,
    root,
    typeKey,
    login,
    denied,
    members,
    rule,
    restrict,
    send,
    page,
    put: (path: string, body: unknown) => h.put(path, body),
    trash,
    del,
    delFromBin: (key: string) => h.del(`${V1}/recycle-bin/document/${key}`),
    emptyBin: () => h.del(`${V1}/recycle-bin/document`),
    restore: (key: string) => h.put(`${V1}/recycle-bin/document/${key}/restore`, { target: null }),
    visit: (path: string) => h.server.fetch(new Request(`http://localhost${path}`)),
    there: async (key: string) => (await nodes.byKey(key)) !== undefined,
    /** The names of the pages with a rule, in the order it was set. */
    rules: async () =>
      (
        await db.q
          .selectFrom('public_access as a')
          .innerJoin('node as n', 'n.id', 'a.node_id')
          .select('n.text')
          .orderBy('a.id')
          .execute()
      ).map((row) => String(row.text)),
    /** What the other servers have been told, oldest first. */
    instructions: async () =>
      (await db.q.selectFrom('cache_instruction').select('payload').orderBy('id').execute()).map(
        (row) => JSON.parse(String(row.payload)) as Record<string, unknown>,
      ),
    /** A page put in the bin as a release before story 816 did, whatever used it. */
    async binWithoutAsking(key: string) {
      const node = await nodes.byKey(key)
      if (!node) throw new Error('no such page')
      await db.q
        .updateTable('node')
        .set({ trashed: db.dialect.boolValue(true) as boolean })
        .where('id', '=', node.id)
        .execute()
      await nodes.move(node.id, SystemNodes.ContentRecycleBin)
    },
    /** An editor whose pages start at this one. */
    async editorOf(start: string): Promise<Harness> {
      const groups = await h.json<{ items: Array<{ id: string; alias: string }> }>(
        `${V1}/user-group?take=100`,
      )
      const editor = await h.json<Record<string, unknown>>(
        `${V1}/user-group/${groups.items.find((g) => g.alias === 'editor')?.id}`,
      )
      const grouped = await h.post(`${V1}/user-group`, {
        ...editor,
        id: undefined,
        alias: 'areaEditors',
        name: 'Area editors',
        documentStartNode: { id: start },
        documentRootAccess: false,
      })
      if (grouped.status !== 201) throw new Error(await grouped.text())
      const email = 'area@example.com'
      const made = await h.post(`${V1}/user`, {
        kind: 'Default',
        email,
        userName: email,
        name: email,
        userGroupIds: [{ id: grouped.headers.get('umb-generated-resource') }],
      })
      if (made.status !== 201) throw new Error(await made.text())
      const user = made.headers.get('umb-generated-resource') as string
      const { resetPassword } = await h.json<{ resetPassword: string }>(
        `${V1}/user/${user}/reset-password`,
        { method: 'POST' },
      )
      return signIn(h.server, { username: email, password: resetPassword })
    },
  }
}
