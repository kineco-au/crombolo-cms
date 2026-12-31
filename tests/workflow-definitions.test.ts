/**
 * Story 503: an approval workflow written in TypeScript, read and never run; a save
 * changes it where it differs.
 */

import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { followingSetup, loadSchemaDirectory, setupText } from '@crombolo/schema'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { BACKOFFICE, type Harness, signedInServer } from './support/harness.ts'
import { localSite } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

function site(files: Record<string, string>, under = tmpdir()): string {
  const root = mkdtempSync(join(under, 'crombolo-workflow-'))
  made.push(root)
  mkdirSync(join(root, 'schema'), { recursive: true })
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return join(root, 'schema')
}

const said = (schemaDir: string) =>
  loadSchemaDirectory(schemaDir).problems.map(
    (p) => `${p.file}:${p.line ?? '-'} ${p.path ? `${p.path}: ` : ''}${p.message}`,
  )

const ARTICLE = `import { pageType } from '@crombolo/crombolo/schema'

export const article = pageType({ name: 'Article' })
`
const SUB_EDITORS = `import { userGroup } from '@crombolo/crombolo/schema'

export const subEditors = userGroup({
  name: 'Sub-editors',
  sections: ['site'],
  permissions: ['Umb.Document.Read'],
  languages: 'all',
})
`
const DESK_TS = `import { workflow } from '@crombolo/crombolo/schema'
import { article } from '../../content-types/article.type.ts'

export const articleApproval = workflow({
  name: 'Article approval',
  appliesTo: { contentTypes: [article] },
  publishersMaySkip: false,
  comments: 'on-send-back',
  unpublish: true,
  onChange: 'restart',
  scheduling: true,
  stages: [
    {
      alias: 'subEdit',
      name: 'Sub-edit',
      approvers: ['subEditors'],
      next: ['edit'],
      position: { x: 0, y: 0 },
    },
    {
      alias: 'edit',
      name: "Editor's sign-off",
      approvers: ['editor'],
      sendBack: 'subEdit',
      position: { x: 280, y: 0 },
    },
  ],
})
`
/** The workflow at the top of `components/workflows/`, a folder nearer the site's root. */
const WORKFLOW_TS = DESK_TS.replace('../../content-types', '../content-types')
const BASE = {
  'components/content-types/article.type.ts': ARTICLE,
  'schema/user-groups/subEditors.ts': SUB_EDITORS,
}

const workflowIn = (schemaDir: string) => {
  const loaded = loadSchemaDirectory(schemaDir)
  expect(loaded.problems).toEqual([])
  return loaded.set.workflows?.[0]
}
const desk = () =>
  workflowIn(site({ ...BASE, 'components/workflows/desk/articleApproval.ts': DESK_TS }))

describe('an approval workflow written in TypeScript', () => {
  test('is read from a folder of its own', () => {
    const ts = site({ ...BASE, 'components/workflows/desk/articleApproval.ts': DESK_TS })
    expect(workflowIn(ts)).toMatchObject({
      alias: 'articleApproval',
      name: 'Article approval',
      appliesTo: { branches: [], contentTypes: ['article'] },
      onChange: 'restart',
      stages: [
        { alias: 'subEdit', approvers: ['subEditors'], next: ['edit'] },
        { alias: 'edit', approvers: ['editor'], sendBack: 'subEdit' },
      ],
    })
    expect(loadSchemaDirectory(ts).files.get('workflow:articleApproval')).toEndWith(
      'workflows/desk/articleApproval.ts',
    )
  })

  test('refuses approvers named by importing their groups, and a type it does not import (story 552)', () => {
    const schemaDir = site({
      ...BASE,
      'components/workflows/desk/articleApproval.ts': DESK_TS.replace(
        "import { workflow } from '@crombolo/crombolo/schema'",
        "import { editor, workflow } from '@crombolo/crombolo/schema'\nimport { subEditors } from '../../../schema/user-groups/subEditors.ts'",
      )
        .replace("approvers: ['subEditors']", 'approvers: [subEditors]')
        .replace("approvers: ['editor']", "approvers: ['writer', editor]")
        .replace("import { article } from '../../content-types/article.type.ts'\n", ''),
    })
    expect(said(schemaDir)).toEqual([
      'components/workflows/desk/articleApproval.ts:6 appliesTo.contentTypes[0]: `article` is not imported',
      `components/workflows/desk/articleApproval.ts:16 stages[0].approvers: "Article approval" names its approvers by importing group files: name them by alias, approvers: ['subEditors']`,
      `components/workflows/desk/articleApproval.ts:23 stages[1].approvers: "Article approval" names its approvers by importing group files: name them by alias, approvers: ['writer', 'editor']`,
    ])
  })
})

describe('a save', () => {
  const places = (schemaDir: string) => ({
    schemaDir,
    typeFile: (alias: string) =>
      alias === 'article'
        ? join(dirname(schemaDir), 'components/content-types/article.type.ts')
        : undefined,
  })

  test('writes a new workflow importing its types and naming its groups by alias', () => {
    const schemaDir = site(BASE)
    const workflow = desk()
    const file = join(schemaDir, '..', 'components', 'workflows', 'desk', 'articleApproval.ts')
    const text = setupText(
      file,
      undefined,
      { kind: 'workflow', workflow: workflow as never },
      places(schemaDir),
    )
    expect(text).toBe(DESK_TS)
  })

  test('changes what differs and keeps the comments', () => {
    const commented = WORKFLOW_TS.replace(
      '  stages: [',
      '  // The desk reads every article first.\n  stages: [',
    )
    const schemaDir = site({ ...BASE, 'components/workflows/articleApproval.ts': commented })
    const workflow = workflowIn(schemaDir)
    const file = join(schemaDir, '..', 'components', 'workflows', 'articleApproval.ts')
    const next = { ...workflow, name: 'Desk approval', onChange: 'keep' } as never
    expect(
      setupText(file, commented, { kind: 'workflow', workflow: next }, places(schemaDir)),
    ).toBe(
      commented
        .replace("name: 'Article approval'", "name: 'Desk approval'")
        .replace("onChange: 'restart'", "onChange: 'keep'"),
    )
  })

  test('names an approver group with no file of its own, by alias', () => {
    const schemaDir = site(BASE)
    const workflow = desk()
    const file = join(schemaDir, '..', 'components', 'workflows', 'articleApproval.ts')
    const legacy = {
      ...workflow,
      stages: workflow?.stages.map((s) => ({ ...s, approvers: ['legacyDesk'] })),
    } as never
    expect(
      setupText(file, undefined, { kind: 'workflow', workflow: legacy }, places(schemaDir)),
    ).toContain("approvers: ['legacyDesk']")
  })
})

describe('a type moved or renamed', () => {
  test('is followed into the workflows that import it, at any depth', () => {
    const schemaDir = site({ ...BASE, 'components/workflows/desk/articleApproval.ts': DESK_TS })
    const root = dirname(schemaDir)
    const [edit] = followingSetup(
      { schemaDir, componentsDir: join(root, 'components') },
      { file: join(root, 'components/content-types/article.type.ts'), alias: 'article' },
      { file: join(root, 'components/content-types/news/story.type.ts'), alias: 'story' },
    )
    expect(edit?.file).toEndWith('workflows/desk/articleApproval.ts')
    expect(edit?.next).toBe(
      DESK_TS.replace(
        "import { article } from '../../content-types/article.type.ts'",
        "import { story } from '../../content-types/news/story.type.ts'",
      ).replace('[article]', '[story]'),
    )
  })
})

describe('the designer', () => {
  const open: Harness[] = []
  afterEach(async () => {
    while (open.length > 0)
      await open
        .pop()
        ?.db.close()
        .catch(() => {})
  })

  async function server(files: Record<string, string>) {
    const schemaDir = site(
      {
        'schema/schema.ts': SCHEMA_TS,
        'components/content-types/article.tsx':
          'export default function Article({ model }) { return <main>{model.name}</main> }\n',
        ...BASE,
        ...files,
      },
      join(process.cwd(), 'output'),
    )
    const root = dirname(schemaDir)
    const h = await signedInServer({
      config: {
        siteDir: root,
        schemaDir,
        componentsDir: join(root, 'components'),
        schemaWritable: true,
      },
    })
    open.push(h)
    return { h, schemaDir }
  }
  const api = `${BACKOFFICE}/crombolo/api/approvals/workflows`

  test('saves a workflow kept in TypeScript in place, its comments kept', async () => {
    const commented = `// The desk's own rules.\n${WORKFLOW_TS}`
    const { h, schemaDir } = await server({ 'components/workflows/articleApproval.ts': commented })
    const listed = await h.json<{ items: { alias: string }[] }>(api)
    const workflow = listed.items.find((w) => w.alias === 'articleApproval')
    const saved = await h.put(`${api}/articleApproval`, {
      workflow: { ...workflow, name: 'Desk approval' },
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    const file = join(schemaDir, '..', 'components', 'workflows', 'articleApproval.ts')
    expect(readFileSync(file, 'utf8')).toBe(
      commented.replace("name: 'Article approval'", "name: 'Desk approval'"),
    )
  })

  test('starts a new workflow in TypeScript when the types are', async () => {
    const { h, schemaDir } = await server({})
    const saved = await h.put(`${api}/articleApproval`, { workflow: desk(), folder: 'desk' })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(
      readFileSync(
        join(schemaDir, '..', 'components', 'workflows', 'desk', 'articleApproval.ts'),
        'utf8',
      ),
    ).toBe(DESK_TS)
  })

  test('shows its source, and refuses a source that breaks it, putting the file back', async () => {
    const { h, schemaDir } = await server({
      'components/workflows/articleApproval.ts': WORKFLOW_TS,
    })
    const read = await h.json<{ source: { path: string; language: string; content: string } }>(
      `${api}/articleApproval/source`,
    )
    expect(read.source).toEqual({
      path: 'components/workflows/articleApproval.ts',
      language: 'typescript',
      content: WORKFLOW_TS,
    })
    const file = join(schemaDir, '..', 'components', 'workflows', 'articleApproval.ts')
    const broken = await h.put(`${api}/articleApproval/source`, {
      content: WORKFLOW_TS.replace("comments: 'on-send-back'", "comments: 'whenever'"),
    })
    expect(broken.status).toBe(400)
    expect(readFileSync(file, 'utf8')).toBe(WORKFLOW_TS)
    const next = WORKFLOW_TS.replace("'Sub-edit'", "'Desk read'")
    const saved = await h.put(`${api}/articleApproval/source`, { content: next })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(readFileSync(file, 'utf8')).toBe(next)
  })
})

describe('the command line', () => {
  test('starts a workflow in TypeScript where the types are, and changes it in place', () => {
    const local = localSite('workflow-definitions')
    made.push(local.dir)
    writeFiles(local.dir, {
      'components/content-types/article.tsx':
        'export default function Article({ model }) { return <main>{model.name}</main> }\n',
      ...BASE,
    })
    const created = cliLive(local, [
      'workflows',
      'new',
      'deskCheck',
      '--name',
      'Desk check',
      '--content-type',
      'article',
      '--approver',
      'subEditors',
    ])
    expect(created.code, created.out + created.err).toBe(0)
    const file = join(local.dir, 'components', 'workflows', 'deskCheck.ts')
    const written = readFileSync(file, 'utf8')
    expect(written).toContain("approvers: ['subEditors']")
    expect(written).not.toContain('user-groups')
    expect(written).toContain('appliesTo: { contentTypes: [article] },')
    writeFileSync(file, `// Kept by the desk.\n${written}`)
    const changed = cliLive(local, ['workflows', 'update', 'deskCheck', '--name', 'Copy check'])
    expect(changed.code, changed.out + changed.err).toBe(0)
    expect(readFileSync(file, 'utf8')).toBe(
      `// Kept by the desk.\n${written.replace("name: 'Desk check'", "name: 'Copy check'")}`,
    )
  }, 120_000)

  test('covers a branch named by its path, kept by its key (story 686)', () => {
    const local = localSite('workflow-branch')
    made.push(local.dir)
    writeFiles(local.dir, {
      'components/content-types/article.type.ts': ARTICLE.replace(
        "name: 'Article'",
        "name: 'Article', allowAtRoot: true",
      ),
      'components/content-types/article.tsx':
        'export default function Article({ model }) { return <main>{model.name}</main> }\n',
    })
    const run = (...args: string[]) => {
      const done = cliLive(local, args)
      expect(done.code, done.out + done.err).toBe(0)
      return done.out
    }
    run('workflows', 'new', 'deskCheck', '--name', 'Desk check')
    run('content', 'new', '/Desk', '--type', 'article')
    const key = (JSON.parse(run('content', 'show', '/Desk', '-o', 'json')) as { key: string }).key
    run('workflows', 'update', 'deskCheck', '--branch', '/Desk')
    const file = join(local.dir, 'components', 'workflows', 'deskCheck.ts')
    expect(readFileSync(file, 'utf8')).toContain(`branches: ['${key}']`)
    const nowhere = cliLive(local, ['workflows', 'update', 'deskCheck', '--branch', '/Nowhere'])
    expect(nowhere.code).toBe(ERROR_KINDS.not_found.exitCode)
    run('workflows', 'update', 'deskCheck', '--remove-branch', '/Desk')
    expect(readFileSync(file, 'utf8')).not.toContain(key)
  }, 120_000)
})
