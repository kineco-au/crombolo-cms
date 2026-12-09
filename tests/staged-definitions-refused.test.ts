/**
 * Story 550: a staged change whose definitions do not hold together on this site is
 * refused, 409 with `refused: true` and each problem the sync found, and nothing of it
 * stays in the workspace.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { ChangeBundle, ChangeBundleFile } from '@crombolo/transfer'
import { packCheckout } from '../packages/cli/src/support/site-bundle.ts'
import { packChange } from '../packages/server/src/remote-changes.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  giveAdminsInstallCode,
  type Harness,
  ORIGIN,
  signedInServer,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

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

const PAGE_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

/** A workflow naming a page type whose file this site does not have. */
const WORKFLOW_PATH = 'components/workflows/articleSignOff.ts'
const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { article } from '../content-types/article.type.ts'

export const articleSignOff = workflow({
  name: 'Article sign-off',
  appliesTo: { branches: [], contentTypes: [article] },
  stages: [{ alias: 'review', name: 'Review', approvers: ['editor'] }],
})
`

/** A second file claiming the page type's alias. */
const DUPLICATE_PATH = 'components/content-types/more/contentPage.type.ts'

const BASE = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/contentPage.type.ts': PAGE_TYPE,
  'components/content-types/contentPage.tsx': 'export default () => <main />\n',
}

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const tokenOf = (h: Harness) => /umbAccessToken[^=]*=([^;]+)/.exec(h.cookie())?.[1] as string

interface Answer {
  workspace?: string | null
  refused?: boolean
  conflicts: Array<{
    change: string
    item: string
    says: string
    file?: string
    path?: string
    message?: string
  }>
}

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'staged-definitions-'))
  dirs.push(root)
  writeFiles(root, BASE)
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      workspaces: true,
    },
  })
  open.push(h)
  // A change carrying a file under components/ needs Install code (story 509).
  await giveAdminsInstallCode(h)
  const sent = async (path: string, bytes: Uint8Array) => {
    const response = await h.server.fetch(
      new Request(`${ORIGIN}${path}`, {
        method: 'PUT',
        body: bytes as BodyInit,
        headers: {
          'content-type': 'application/gzip',
          'crombolo-sha256': new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
          authorization: `Bearer ${tokenOf(h)}`,
        },
      }),
    )
    return { status: response.status, body: (await response.json()) as Answer }
  }
  const putChange = (change: ChangeBundle, query: string) =>
    sent(`${CHANGES}?${query}`, packChange(change, new Map()))
  /** Every workspace but Shared. */
  const workspaces = async () =>
    (
      (await (await h.call(WORKSPACES)).json()) as {
        items: Array<{ key: string; shared?: boolean }>
      }
    ).items.filter((w) => !w.shared)
  /** A workspace's files, by path, as its list holds them. */
  const filesOf = async (key: string) =>
    (
      await h.server.db.q
        .selectFrom('workspace_file as f')
        .innerJoin('workspace as w', 'w.id', 'f.workspace_id')
        .select(['f.path', 'f.base_hash', 'f.hash', 'f.class'])
        .where('w.key', '=', key)
        .orderBy('f.path')
        .execute()
    ).map((row) => JSON.stringify(row))
  return { h, root, sent, putChange, workspaces, filesOf }
}

const carrying = (...files: Array<[string, string]>): ChangeBundle =>
  ({
    key: crypto.randomUUID(),
    name: 'From elsewhere',
    kind: 'merge',
    madeBy: null,
    createdAt: new Date().toISOString(),
    source: 'elsewhere',
    depends: [],
    files: files.map(
      ([path, after]): ChangeBundleFile => ({
        path,
        kind: 'definition',
        class: 'additive',
        before: null,
        after,
        lastChange: null,
      }),
    ),
    media: [],
    pages: [],
  }) as ChangeBundle

describe(`a staged change whose definitions cannot be used here (${dialectUnderTest})`, () => {
  test('a file it imports that the site lacks is refused with a 409 naming it, staged or checked', async () => {
    const s = await site()
    const change = carrying([WORKFLOW_PATH, WORKFLOW])
    for (const query of ['stage=true', 'check=true', '']) {
      const refused = await s.putChange(change, query)
      expect(refused.status, `${query}: ${JSON.stringify(refused.body)}`).toBe(409)
      expect(refused.body.conflicts).toContainEqual({
        change: change.key,
        item: WORKFLOW_PATH,
        says: 'appliesTo.contentTypes[0]: imports ../content-types/article.type.ts, which this site does not have',
        file: WORKFLOW_PATH,
        path: 'appliesTo.contentTypes[0]',
        message: 'imports ../content-types/article.type.ts, which this site does not have',
      })
      if (query) expect(refused.body.refused, query).toBe(true)
    }
    expect(await s.workspaces()).toEqual([])
  }, 60_000)

  test('a workflow importing its approver groups is refused, saying to name them by alias (story 552)', async () => {
    const s = await site()
    const importing = `import { editor, workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../content-types/contentPage.type.ts'

export const pageSignOff = workflow({
  name: 'Page sign-off',
  appliesTo: { branches: [], contentTypes: [contentPage] },
  stages: [{ alias: 'review', name: 'Review', approvers: [editor] }],
})
`
    const path = 'components/workflows/pageSignOff.ts'
    const change = carrying([path, importing])
    for (const query of ['stage=true', 'check=true', '']) {
      const refused = await s.putChange(change, query)
      expect(refused.status, `${query}: ${JSON.stringify(refused.body)}`).toBe(409)
      expect(refused.body.conflicts.map((c) => c.says)).toContain(
        `stages[0].approvers: "Page sign-off" names its approvers by importing group files: name them by alias, approvers: ['editor']`,
      )
    }
    expect(await s.workspaces()).toEqual([])
    const byAlias = carrying([
      path,
      importing.replace('editor, workflow', 'workflow').replace('[editor]', "['editor']"),
    ])
    const taken = await s.putChange(byAlias, 'check=true')
    expect(taken.status, JSON.stringify(taken.body)).toBe(200)
  }, 60_000)

  test('a second type under one alias is refused naming both files', async () => {
    const s = await site()
    const change = carrying([DUPLICATE_PATH, PAGE_TYPE])
    const refused = await s.putChange(change, 'stage=true')
    expect(refused.status, JSON.stringify(refused.body)).toBe(409)
    expect(refused.body.refused).toBe(true)
    expect(refused.body.workspace).toBeNull()
    const problem = refused.body.conflicts.find((c) => c.message?.includes('is also the alias'))
    expect(problem, JSON.stringify(refused.body)).toBeDefined()
    expect(problem?.item).toMatch(/^components\/content-types\/(more\/)?contentPage\.type\.ts$/)
    expect(problem?.says).toContain('"contentPage" is also the alias in components/content-types/')
    expect(await s.workspaces()).toEqual([])
  }, 60_000)

  test('staged into a workspace, it leaves that workspace’s files as they were', async () => {
    const s = await site()
    const first = await s.putChange(
      carrying([
        'components/content-types/contentPage.type.ts',
        PAGE_TYPE.replace("name: 'Page'", "name: 'Plain page'"),
      ]),
      'stage=true',
    )
    expect(first.status, JSON.stringify(first.body)).toBe(200)
    const into = first.body.workspace as string
    const before = await s.filesOf(into)
    const refused = await s.putChange(
      carrying([WORKFLOW_PATH, WORKFLOW]),
      `stage=true&into=${into}`,
    )
    expect(refused.status, JSON.stringify(refused.body)).toBe(409)
    expect(refused.body.refused).toBe(true)
    expect(await s.filesOf(into)).toEqual(before)
    expect((await s.workspaces()).map((w) => w.key)).toEqual([into])
  }, 60_000)

  test('a checkout staged from a site is refused the same way', async () => {
    const s = await site()
    const checkout = mkdtempSync(join(s.root, 'checkout-'))
    writeFiles(checkout, { ...BASE, [WORKFLOW_PATH]: WORKFLOW })
    const refused = await s.sent(
      `${CHANGES}/from-site?source=ci&into=CI&base=now`,
      packCheckout(checkout, 'riverside'),
    )
    expect(refused.status, JSON.stringify(refused.body)).toBe(409)
    expect(refused.body.refused).toBe(true)
    expect(refused.body.conflicts.map((c) => c.message)).toContain(
      'imports ../content-types/article.type.ts, which this site does not have',
    )
    expect(await s.workspaces()).toEqual([])
  }, 60_000)
})
