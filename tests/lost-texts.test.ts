/**
 * Story 924: a file whose text is lost is said by name wherever it is used, never taken for an
 * empty or a removed one, and is put right by saving it again or undoing its changes.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ChangeRepository,
  fileHash,
  LostTextError,
  SiteFileRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { reconcileSiteFiles } from '../packages/server/src/site-files.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const API = `${BACKOFFICE}/crombolo/api`
const WORKSPACES = `${API}/workspaces`
const VIEW = 'components/content-types/contentPage.tsx'
const BEFORE = 'export default () => <main />\n'
const SALE = 'export default () => <main>Sale</main>\n'
const LOST = `The text of ${VIEW} is lost`
const typeOf = (name: string, title = 'Title') =>
  `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const ${name} = pageType({
  name: '${name}',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: '${title}' } },
})
`
const PAGE = 'components/content-types/contentPage.type.ts'
const NEWS = 'components/content-types/newsPage.type.ts'

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'lost-texts-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    [VIEW]: BEFORE,
    [PAGE]: typeOf('contentPage'),
    [NEWS]: typeOf('newsPage'),
  })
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
  const send = async (method: string, path: string, body?: unknown, workspace?: string) => {
    const response = await h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: response.status, text: await response.text() }
  }
  const opened = async (name: string) => {
    const made = await send('POST', WORKSPACES, { name })
    expect(made.status, made.text).toBe(201)
    const { key } = JSON.parse(made.text) as { key: string }
    return { key, id: Number((await new WorkspaceRepository(db).byKey(key))?.id) }
  }
  const lose = (...texts: string[]) =>
    db.q.deleteFrom('file_blob').where('hash', 'in', texts.map(fileHash)).execute()
  const view = `${V1}/partial-view/${encodeURIComponent('/content-types/contentPage.tsx')}`
  return { h, db, root, send, opened, lose, view }
}

/** A workspace whose changed view has lost its text. */
async function lostIn() {
  const s = await site()
  const own = await s.opened('Spring sale')
  const saved = await s.send('PUT', s.view, { content: SALE }, own.key)
  expect(saved.status, saved.text).toBe(200)
  await s.lose(SALE)
  return { ...s, ...own }
}

describe(`a workspace's file whose text is lost (${dialectUnderTest})`, () => {
  test('is an error naming it when opened, renamed, exported, copied or drawn', async () => {
    const s = await lostIn()
    const other = await s.opened('Summer')
    for (const [method, path, body, workspace] of [
      ['GET', s.view, undefined, s.key],
      ['PUT', `${s.view}/rename`, { name: 'homePage.tsx' }, s.key],
      ['GET', `${REMOTE_API_PATH}/environments/production/workspaces/${s.key}/change`],
      ['POST', `${WORKSPACES}/${s.key}/changes/copy`, { path: VIEW, to: other.key, confirm: true }],
    ] as Array<[string, string, unknown?, string?]>) {
      const answered = await s.send(method, path, body, workspace)
      expect(answered.status, `${method} ${path}: ${answered.text}`).toBe(409)
      expect(answered.text).toContain(LOST)
    }
    const drawn = await s.send('GET', `${WORKSPACES}/${s.key}/render?path=/`)
    expect(drawn.text).not.toContain('<main></main>')
    const files = new WorkspaceFileRepository(s.db)
    await expect(files.files(s.id)).rejects.toThrow(LostTextError)
    await expect(files.held(s.id, VIEW)).rejects.toThrow(LOST)
  }, 30_000)

  test('is listed and compared as lost, neither empty nor removed', async () => {
    const s = await lostIn()
    const listed = JSON.parse((await s.send('GET', `${WORKSPACES}/${s.key}/files`)).text)
    expect(listed.changes).toEqual([
      expect.objectContaining({ path: VIEW, added: false, removed: false, lost: true }),
    ])
    expect(listed.problems.join()).toContain(LOST)
    const tree = await s.send(
      'GET',
      `${V1}/tree/partial-view/children?parentPath=${encodeURIComponent('/content-types')}`,
      undefined,
      s.key,
    )
    expect(tree.text).toContain('contentPage.tsx')
    for (const against of ['main', 'base']) {
      const diff = await s.send('GET', `${WORKSPACES}/${s.key}/diff?against=${against}`)
      expect(diff.status, diff.text).toBe(200)
      expect(JSON.parse(diff.text).files).toEqual([
        expect.objectContaining({ path: VIEW, lost: true, says: expect.stringContaining(LOST) }),
      ])
    }
  }, 30_000)

  test('is not published, and says so', async () => {
    const s = await lostIn()
    for (const body of [{ rehearse: true }, {}]) {
      const answered = await s.send('POST', `${WORKSPACES}/${s.key}/publish`, body)
      expect(answered.text).toContain(LOST)
    }
    expect(readFileSync(join(s.root, VIEW), 'utf8')).toBe(BEFORE)
    expect((await new WorkspaceRepository(s.db).byKey(s.key))?.state).toBe('open')
  }, 30_000)

  test('is put right by saving it again, and then published', async () => {
    const s = await lostIn()
    const saved = await s.send('PUT', s.view, { content: SALE }, s.key)
    expect(saved.status, saved.text).toBe(200)
    expect((await s.send('GET', s.view, undefined, s.key)).text).toContain('Sale')
    const published = await s.send('POST', `${WORKSPACES}/${s.key}/publish`, {})
    expect(published.status, published.text).toBe(200)
    expect(readFileSync(join(s.root, VIEW), 'utf8')).toBe(SALE)
  }, 30_000)

  test("is put right by undoing its changes, which has Main's", async () => {
    const s = await lostIn()
    const undone = await s.send('DELETE', `${WORKSPACES}/${s.key}/changes`, { path: VIEW })
    expect(undone.status, undone.text).toBe(200)
    expect((await new WorkspaceFileRepository(s.db).files(s.id)).get(VIEW)).toBe(BEFORE)
  }, 30_000)

  test('two types lost are put back one after the other', async () => {
    const s = await site()
    const { key, id } = await s.opened('Spring sale')
    const files = new WorkspaceFileRepository(s.db)
    const [page, news] = [typeOf('contentPage', 'Heading'), typeOf('newsPage', 'Heading')]
    await files.write(id, PAGE, page, 'none')
    await files.write(id, NEWS, news, 'none')
    await new WorkspaceRepository(s.db).setSchemaBuilt(id, true)
    await s.lose(page, news)
    for (const path of [PAGE, NEWS]) {
      const undone = await s.send('DELETE', `${WORKSPACES}/${key}/changes`, { path })
      expect(undone.status, undone.text).toBe(200)
    }
    const now = await files.files(id)
    expect([now.get(PAGE), now.get(NEWS)]).toEqual([typeOf('contentPage'), typeOf('newsPage')])
  }, 30_000)

  test('health names it', async () => {
    const s = await lostIn()
    const answered = await s.send('POST', `${V1}/health-check-group/Content/check`, {})
    expect(answered.text).toContain(
      `The text of ${VIEW} in the workspace \\"Spring sale\\" is lost`,
    )
  }, 30_000)
})

describe(`Main's lost texts (${dialectUnderTest})`, () => {
  test("a change that kept one can't be shown or undone, and says which file", async () => {
    const s = await site()
    const id = await new ChangeRepository(s.db).recordEdit(crypto.randomUUID(), {
      path: VIEW,
      kind: 'file-changed',
      class: 'none',
      before: SALE,
      after: BEFORE,
    })
    await s.lose(SALE)
    for (const path of [`${API}/changes/${id}`, `${API}/changes/${id}/revert`]) {
      const answered = await s.send('GET', path)
      expect(answered.status, answered.text).toBe(409)
      expect(answered.text).toContain(VIEW)
    }
    expect(existsSync(join(s.root, VIEW))).toBe(true)
  }, 30_000)

  test('one the site still has is kept again; one changed since is no new file', async () => {
    const db = await migratedDb()
    try {
      const files = new SiteFileRepository(db)
      const source = (text: string) => ({
        copiedNow: async () => new Map([[VIEW, text]]),
        textNow: async () => null,
      })
      await reconcileSiteFiles(db, source(BEFORE), { by: 'node' })
      const lose = () => db.q.deleteFrom('file_blob').where('hash', '=', fileHash(BEFORE)).execute()
      await lose()
      await reconcileSiteFiles(db, source(BEFORE), { by: 'node' })
      expect([...(await files.texts([fileHash(BEFORE)])).values()]).toEqual([BEFORE])

      await lose()
      const { changeId } = await reconcileSiteFiles(db, source(SALE), { by: 'node' })
      const [item] = await new ChangeRepository(db).itemsOf(changeId as string)
      expect(item).toMatchObject({ kind: 'file-changed', lost: ['before'] })
      expect(item?.after).toBe(SALE)
      expect(() => item?.before).toThrow(VIEW)
    } finally {
      await db.close()
    }
  }, 30_000)
})
