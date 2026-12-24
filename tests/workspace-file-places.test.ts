/**
 * Stories 653 and 654: a workspace's file is answered only where it is in conflict, by
 * someone who may change it, and every file it keeps stays in one place inside its area.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileHash, isPlainKey, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { insideTree } from '../packages/server/src/workspace-views.ts'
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

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const VIEW = 'components/content-types/contentPage.tsx'
const BEFORE = 'export default () => <main />\n'

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-file-places-'))
  dirs.push(root)
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, [VIEW]: BEFORE })
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      schemaWritable: true,
      workspaces: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
      },
    },
  })
  open.push(h)
  const db = h.server.db
  const send = (who: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const opened = async (who: Harness, name: string) => {
    const response = await send(who, 'POST', WORKSPACES, { name })
    expect(response.status, await response.clone().text()).toBe(201)
    return (await response.json()) as { key: string }
  }
  /** The workspace's view and Main's both changed from where it opened: a conflict. */
  const conflicted = async (key: string) => {
    const ws = await new WorkspaceRepository(db).byKey(key)
    await new WorkspaceFileRepository(db).rebase(
      Number(ws?.id),
      VIEW,
      BEFORE,
      'export default () => <main>Sale</main>\n',
    )
    writeFileSync(join(root, VIEW), 'export default () => <main>Plain</main>\n')
  }
  const resolveFile = (who: Harness, key: string, body: unknown) =>
    send(who, 'POST', `${WORKSPACES}/${key}/files/resolve`, body)
  return { h, db, root, send, opened, conflicted, resolveFile }
}

describe(`story 653: a file's conflict is answered by someone who may change it (${dialectUnderTest})`, () => {
  test('the Content area alone answers no file, by the back office or the remote', async () => {
    const s = await site()
    const writer = await signInAsGroup(s.h, 'writer')
    const { key } = await s.opened(writer, 'Spring sale')
    const planted = await s.resolveFile(writer, key, {
      path: 'components/planted.tsx',
      text: 'export default () => <main>planted</main>\n',
    })
    expect(planted.status, await planted.clone().text()).toBe(409)

    await s.conflicted(key)
    const asked = await s.resolveFile(writer, key, { path: VIEW, side: 'mine' })
    expect(asked.status, await asked.clone().text()).toBe(403)
    const byRemote = await writer.server.fetch(
      new Request(
        `${ORIGIN}${REMOTE_API_PATH}/environments/production/workspaces/${key}/files/resolve`,
        {
          method: 'POST',
          headers: { cookie: writer.cookie(), 'content-type': 'application/json' },
          body: JSON.stringify({ path: VIEW, side: 'mine' }),
        },
      ),
    )
    expect(byRemote.status, await byRemote.clone().text()).toBe(403)
    const held = await new WorkspaceFileRepository(s.db).files(
      Number((await new WorkspaceRepository(s.db).byKey(key))?.id),
    )
    expect(held.has('components/planted.tsx')).toBe(false)
  }, 30_000)

  test('a path in no one place is refused, and a real conflict is still answered', async () => {
    const s = await site()
    const { key } = await s.opened(s.h, 'Spring sale')
    const outside = await s.resolveFile(s.h, key, {
      path: 'components/../../outside.tsx',
      text: 'export default () => <main />\n',
    })
    expect(outside.status, await outside.clone().text()).toBe(400)
    await s.conflicted(key)
    const answered = await s.resolveFile(s.h, key, { path: VIEW, side: 'mine' })
    expect(answered.status, await answered.clone().text()).toBe(200)
  }, 30_000)

  test('locked code keeps a file of code as it is', async () => {
    const s = await site()
    const { key } = await s.opened(s.h, 'Spring sale')
    await s.conflicted(key)
    s.h.server.config.code = 'locked'
    const answered = await s.resolveFile(s.h, key, { path: VIEW, side: 'mine' })
    expect(answered.status, await answered.clone().text()).toBe(409)
  }, 30_000)
})

describe(`story 654: a workspace's files stay in its folder (${dialectUnderTest})`, () => {
  test('a file made under a parent that leaves its area is refused', async () => {
    const s = await site()
    const { key } = await s.opened(s.h, 'Spring sale')
    for (const parent of ['/../../outside', '/x/../actions', '/a//b']) {
      const made = await s.send(
        s.h,
        'POST',
        `${V1}/partial-view`,
        { name: 'cart.ts', parent: { path: parent }, content: 'export const x = 1\n' },
        key,
      )
      expect(made.status, `${parent}: ${await made.clone().text()}`).toBe(400)
    }
    const held = await new WorkspaceFileRepository(s.db).files(
      Number((await new WorkspaceRepository(s.db).byKey(key))?.id),
    )
    expect([...held.keys()].filter((k) => !isPlainKey(k))).toEqual([])
  }, 30_000)

  test('a key in no one place is never kept, but one can always be removed', async () => {
    const s = await site()
    const { key } = await s.opened(s.h, 'Spring sale')
    const id = Number((await new WorkspaceRepository(s.db).byKey(key))?.id)
    const store = new WorkspaceFileRepository(s.db)
    await expect(store.write(id, 'components/../../outside.tsx', 'x')).rejects.toThrow(
      /not written as one place/,
    )
    await expect(store.rebase(id, 'components/a/../b.tsx', null, 'x')).rejects.toThrow(
      /not written as one place/,
    )
    await store.write(id, 'components/../../outside.tsx', null)
  }, 30_000)

  test('a stored key in no one place is not written outside the tree, and the merge names it', async () => {
    const s = await site()
    const { key } = await s.opened(s.h, 'Spring sale')
    const id = Number((await new WorkspaceRepository(s.db).byKey(key))?.id)
    const text = 'export default () => <main>outside</main>\n'
    // As a key stored before this release could be: written past the repository.
    await s.db.q
      .insertInto('file_blob')
      .values({ hash: fileHash(text), text, size: Buffer.byteLength(text) })
      .execute()
    const bad = 'components/../../../outside.tsx'
    await s.db.q
      .insertInto('workspace_file')
      .values({
        workspace_id: id,
        path: bad,
        base_hash: null,
        hash: fileHash(text),
        class: 'additive',
      })
      .execute()
    const rendered = await s.send(s.h, 'GET', `${WORKSPACES}/${key}/render?path=/`)
    expect(rendered.status).toBeLessThan(500)
    const tree = join(resolve(`${s.h.server.config.componentsCacheDir}-workspaces`), key, 'src')
    expect(existsSync(resolve(tree, '../../../outside.tsx'))).toBe(false)
    const merge = await s.send(s.h, 'POST', `${WORKSPACES}/${key}/publish`, { rehearse: true })
    expect(await merge.text()).toContain('is not written as one place inside the site')
  }, 30_000)

  test('a tree takes only a key in one place inside it', () => {
    const root = resolve('output', 'tree')
    expect(insideTree(root, 'content-types/page.tsx')).toBe(join(root, 'content-types', 'page.tsx'))
    for (const rel of ['../outside.tsx', 'a/../../b.tsx', '/etc/x.tsx', 'a//b.tsx', 'a\\b.tsx'])
      expect(insideTree(root, rel), rel).toBeUndefined()
  })
})
