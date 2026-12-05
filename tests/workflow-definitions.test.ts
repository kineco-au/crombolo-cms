/**
 * Story 503: an approval workflow written in TypeScript, read and never run, is the
 * workflow its TOML gives; a save changes it where it differs.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { followingSetup, loadSchemaDirectory, setupText } from '@crombolo/schema'
import { BACKOFFICE, type Harness, signedInServer } from './support/harness.ts'
import { cli, localSite } from './support/local-site.ts'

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
  sections: ['content'],
  permissions: ['Umb.Document.Read'],
  languages: 'all',
})
`
const WORKFLOW_TOML = `[workflow]
alias = "articleApproval"
name = "Article approval"
applies-to = { branches = [], content-types = ["article"] }
publishers-may-skip = false
on-edit = "approve-latest"
comments = "on-send-back"
unpublish = true
on-change = "restart"
scheduling = true

[[stage]]
alias = "subEdit"
name = "Sub-edit"
approvers = ["subEditors"]
next = ["edit"]
position = { x = 0, y = 0 }

[[stage]]
alias = "edit"
name = "Editor's sign-off"
approvers = ["editor"]
send-back = "subEdit"
position = { x = 280, y = 0 }
`
const DESK_TS = `import { editor, workflow } from '@crombolo/crombolo/schema'
import { article } from '../../../components/pages/article.type.ts'
import { subEditors } from '../../user-groups/subEditors.ts'

export const articleApproval = workflow({
  name: 'Article approval',
  appliesTo: { contentTypes: [article] },
  publishersMaySkip: false,
  onEdit: 'approve-latest',
  comments: 'on-send-back',
  unpublish: true,
  onChange: 'restart',
  scheduling: true,
  stages: [
    {
      alias: 'subEdit',
      name: 'Sub-edit',
      approvers: [subEditors],
      next: ['edit'],
      position: { x: 0, y: 0 },
    },
    {
      alias: 'edit',
      name: "Editor's sign-off",
      approvers: [editor],
      sendBack: 'subEdit',
      position: { x: 280, y: 0 },
    },
  ],
})
`
/** The workflow at the top of `schema/workflows/`, a folder nearer the site's root. */
const WORKFLOW_TS = DESK_TS.replace('../../../components', '../../components').replace(
  '../../user-groups',
  '../user-groups',
)
const BASE = {
  'components/pages/article.type.ts': ARTICLE,
  'schema/user-groups/subEditors.ts': SUB_EDITORS,
}

const workflowIn = (schemaDir: string) => {
  const loaded = loadSchemaDirectory(schemaDir)
  expect(loaded.problems).toEqual([])
  return loaded.set.workflows?.[0]
}

describe('an approval workflow written in TypeScript', () => {
  test('is the workflow written in TOML, in a folder of its own', () => {
    const ts = site({ ...BASE, 'schema/workflows/desk/articleApproval.ts': DESK_TS })
    const toml = site({ ...BASE, 'schema/workflows/desk/article-approval.toml': WORKFLOW_TOML })
    expect(workflowIn(ts)).toEqual(workflowIn(toml) as never)
    expect(loadSchemaDirectory(ts).files.get('workflow:articleApproval')).toEndWith(
      'workflows/desk/articleApproval.ts',
    )
  })

  test('refuses an approver that is not a group, and a type it does not import', () => {
    const schemaDir = site({
      ...BASE,
      'schema/workflows/desk/articleApproval.ts': DESK_TS.replace(
        'approvers: [subEditors]',
        "approvers: ['subEditors']",
      ).replace("import { article } from '../../../components/pages/article.type.ts'\n", ''),
    })
    expect(said(schemaDir)).toEqual([
      'schema/workflows/desk/articleApproval.ts:6 appliesTo.contentTypes[0]: `article` is not imported',
      'schema/workflows/desk/articleApproval.ts:17 stages[0].approvers[0]: expected a user group by name, imported at the top of the file',
      'schema/workflows/desk/articleApproval.ts:17 stages[0].approvers: a stage needs an approver group',
    ])
  })
})

describe('a save', () => {
  const places = (schemaDir: string) => ({
    schemaDir,
    typeFile: (alias: string) =>
      alias === 'article'
        ? join(dirname(schemaDir), 'components/pages/article.type.ts')
        : undefined,
  })

  test('writes a new workflow importing its groups and types', () => {
    const schemaDir = site(BASE)
    const workflow = workflowIn(site({ ...BASE, 'schema/workflows/a.toml': WORKFLOW_TOML }))
    const file = join(schemaDir, 'workflows', 'desk', 'articleApproval.ts')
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
    const schemaDir = site({ ...BASE, 'schema/workflows/articleApproval.ts': commented })
    const workflow = workflowIn(schemaDir)
    const file = join(schemaDir, 'workflows', 'articleApproval.ts')
    const next = { ...workflow, name: 'Desk approval', onChange: 'keep' } as never
    expect(
      setupText(file, commented, { kind: 'workflow', workflow: next }, places(schemaDir)),
    ).toBe(
      commented
        .replace("name: 'Article approval'", "name: 'Desk approval'")
        .replace("onChange: 'restart'", "onChange: 'keep'"),
    )
  })

  test('refuses an approver group kept in TOML', () => {
    const schemaDir = site(BASE)
    const workflow = workflowIn(site({ ...BASE, 'schema/workflows/a.toml': WORKFLOW_TOML }))
    const file = join(schemaDir, 'workflows', 'articleApproval.ts')
    const legacy = {
      ...workflow,
      stages: workflow?.stages.map((s) => ({ ...s, approvers: ['legacyDesk'] })),
    } as never
    expect(() =>
      setupText(file, undefined, { kind: 'workflow', workflow: legacy }, places(schemaDir)),
    ).toThrow('"articleApproval" cannot name "legacyDesk" as an approver')
  })
})

describe('a type moved or renamed', () => {
  test('is followed into the workflows that import it, at any depth', () => {
    const schemaDir = site({ ...BASE, 'schema/workflows/desk/articleApproval.ts': DESK_TS })
    const root = dirname(schemaDir)
    const [edit] = followingSetup(
      schemaDir,
      { file: join(root, 'components/pages/article.type.ts'), alias: 'article' },
      { file: join(root, 'components/pages/news/story.type.ts'), alias: 'story' },
    )
    expect(edit?.file).toEndWith('workflows/desk/articleApproval.ts')
    expect(edit?.next).toBe(
      DESK_TS.replace(
        "import { article } from '../../../components/pages/article.type.ts'",
        "import { story } from '../../../components/pages/news/story.type.ts'",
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
        'schema/schema.ts': `import { siteSettings } from '@crombolo/crombolo/schema'\n\nexport const settings = siteSettings({ version: '1.0.0' })\n`,
        'components/pages/article.tsx':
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
    const { h, schemaDir } = await server({ 'schema/workflows/articleApproval.ts': commented })
    const listed = await h.json<{ items: { alias: string }[] }>(api)
    const workflow = listed.items.find((w) => w.alias === 'articleApproval')
    const saved = await h.put(`${api}/articleApproval`, {
      workflow: { ...workflow, name: 'Desk approval' },
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    const file = join(schemaDir, 'workflows', 'articleApproval.ts')
    expect(readFileSync(file, 'utf8')).toBe(
      commented.replace("name: 'Article approval'", "name: 'Desk approval'"),
    )
    expect(existsSync(join(schemaDir, 'workflows', 'article-approval.toml'))).toBe(false)
  })

  test('starts a new workflow in TypeScript when the types are', async () => {
    const { h, schemaDir } = await server({})
    const toml = workflowIn(site({ ...BASE, 'schema/workflows/a.toml': WORKFLOW_TOML }))
    const saved = await h.put(`${api}/articleApproval`, { workflow: toml, folder: 'desk' })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(readFileSync(join(schemaDir, 'workflows', 'desk', 'articleApproval.ts'), 'utf8')).toBe(
      DESK_TS,
    )
  })

  test('shows its source, and refuses a source that breaks it, putting the file back', async () => {
    const { h, schemaDir } = await server({ 'schema/workflows/articleApproval.ts': WORKFLOW_TS })
    const read = await h.json<{ source: { path: string; language: string; content: string } }>(
      `${api}/articleApproval/source`,
    )
    expect(read.source).toEqual({
      path: 'schema/workflows/articleApproval.ts',
      language: 'typescript',
      content: WORKFLOW_TS,
    })
    const file = join(schemaDir, 'workflows', 'articleApproval.ts')
    const broken = await h.put(`${api}/articleApproval/source`, {
      content: WORKFLOW_TS.replace("onEdit: 'approve-latest'", "onEdit: 'whenever'"),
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
    rmSync(join(local.dir, 'schema', 'schema.toml'), { force: true })
    for (const [path, text] of Object.entries({
      'schema/schema.ts': `import { siteSettings } from '@crombolo/crombolo/schema'\n\nexport const settings = siteSettings({ version: '1.0.0' })\n`,
      'components/pages/article.tsx':
        'export default function Article({ model }) { return <main>{model.name}</main> }\n',
      ...BASE,
    })) {
      mkdirSync(dirname(join(local.dir, path)), { recursive: true })
      writeFileSync(join(local.dir, path), text)
    }
    const created = cli(local, [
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
    const file = join(local.dir, 'schema', 'workflows', 'deskCheck.ts')
    const written = readFileSync(file, 'utf8')
    expect(written).toContain("import { subEditors } from '../user-groups/subEditors.ts'")
    expect(written).toContain('appliesTo: { contentTypes: [article] },')
    writeFileSync(file, `// Kept by the desk.\n${written}`)
    const changed = cli(local, ['workflows', 'update', 'deskCheck', '--name', 'Copy check'])
    expect(changed.code, changed.out + changed.err).toBe(0)
    expect(readFileSync(file, 'utf8')).toBe(
      `// Kept by the desk.\n${written.replace("name: 'Desk check'", "name: 'Copy check'")}`,
    )
    expect(existsSync(join(local.dir, 'schema', 'workflows', 'desk-check.toml'))).toBe(false)
  }, 120_000)
})
