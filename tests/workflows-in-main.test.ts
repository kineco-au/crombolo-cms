/**
 * Story 674: workflows are set in Main, on a Settings card. A workspace holds none, writes none
 * and is not marked for one; a change never carries one; the upgrade takes them out of open
 * workspaces and `upgrade check` names each workspace it takes changes from; Settings reads
 * them and Code as well changes them; the command line refuses `--workspace`.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SECTION_ALIASES } from '@crombolo/core'
import {
  WorkspaceFileRepository,
  WorkspaceRepository,
  workflowChangesInWorkspaces,
  workflowsInMainMigration,
} from '@crombolo/data'
import { workflowsReadOnlyWords } from '../packages/backoffice-host/plugin/definition-tree-model.js'
import { settingsCards } from '../packages/backoffice-host/plugin/settings-cards.js'
import { isWorkflowKey } from '../packages/server/src/definition-tree.ts'
import { changeFileProblem, WORKFLOW_PLACE } from '../packages/server/src/workspace-schema.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { cli, localSite } from './support/local-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const WORKFLOWS = `${BACKOFFICE}/crombolo/api/approvals/workflows`

const PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const SIGN_OFF = `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../content-types/contentPage.type.ts'

export const signOff = workflow({
  name: 'Sign-off',
  appliesTo: { contentTypes: [contentPage] },
  stages: [{ alias: 'review', approvers: ['admin'] }],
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

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workflows-in-main-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'components/workflows/signOff.ts': SIGN_OFF,
  })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
    },
  })
  open.push(h)
  const send = (method: string, path: string, body?: unknown, workspace?: string, as = h) =>
    as.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const opened = async (name: string) => {
    const response = await send('POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    const key = ((await response.json()) as { key: string }).key
    const id = (await new WorkspaceRepository(h.server.db).byKey(key))?.id as number
    return { key, id }
  }
  return { h, root, send, opened }
}

const group = (alias: string, sections: string[]) => ({
  name: alias,
  alias,
  sections,
  languages: [],
  hasAccessToAllLanguages: true,
  documentRootAccess: true,
  documentStartNode: null,
  mediaRootAccess: true,
  mediaStartNode: null,
  elementRootAccess: false,
  elementStartNode: null,
  fallbackPermissions: ['Umb.Document.Read'],
  permissions: [],
})

describe('what is a workflow’s, and its words', () => {
  test('a file in components/workflows/ is Main’s, and a change never carries one', () => {
    expect(isWorkflowKey('components/workflows/signOff.ts')).toBe(true)
    expect(isWorkflowKey('components/workflows/legal/review.ts')).toBe(true)
    expect(isWorkflowKey('components/forms/contact.form.ts')).toBe(false)
    expect(changeFileProblem('components/workflows/signOff.ts')).toBe(WORKFLOW_PLACE)
    expect(changeFileProblem('components/forms/contact.form.ts')).toBeUndefined()
  })

  test('without Code the card says what any page does; the other reasons stay', () => {
    expect(workflowsReadOnlyWords('code')).toBe("You don't have permissions to edit this page")
    expect(workflowsReadOnlyWords('locked')).toBe(
      "Workflows are kept with the site's code, which can't be changed on this site.",
    )
    expect(workflowsReadOnlyWords(null)).toBeUndefined()
  })

  test('the Workflows card is in Settings, beside Webhooks', () => {
    const groups = settingsCards({
      dashboards: [
        { alias: 'Crombolo.Dashboard.Workflows', label: 'Workflows', path: 'dashboard/workflows' },
      ],
      advanced: [{ alias: 'Umb.MenuItem.Webhook', label: 'Webhooks', entityType: 'webhook-root' }],
    })
    const site = groups.find((g) => g.group === 'Site')
    expect(site?.cards.map((c: { title: string }) => c.title)).toEqual(['Webhooks', 'Workflows'])
    expect(site?.cards[1]).toMatchObject({ path: 'dashboard/workflows' })
  })
})

describe(`a workspace holds no workflow (${dialectUnderTest})`, () => {
  test('it takes no copy, and a write there through its files is refused, naming it', async () => {
    const { h, root, send, opened } = await site()
    const sale = await opened('Spring sale')
    const held = await new WorkspaceFileRepository(h.server.db).files(sale.id, 'components/')
    expect([...held.keys()].filter(isWorkflowKey)).toEqual([])
    expect(held.has('components/content-types/contentPage.tsx')).toBe(true)

    const made = await send(
      'POST',
      `${V1}/partial-view`,
      { name: 'more.ts', parent: { path: '/workflows' }, content: SIGN_OFF },
      sale.key,
    )
    expect(made.status).not.toBe(201)
    expect(JSON.stringify(await made.json())).toContain(
      '\\"components/workflows/more.ts\\" is a workflow, and workflows are set in Main, in Settings.',
    )
    const changed = await send(
      'PUT',
      `${V1}/partial-view/${encodeURIComponent('/workflows/signOff.ts')}`,
      { content: SIGN_OFF.replace('Sign-off', 'Changed') },
      sale.key,
    )
    expect(changed.status).not.toBe(200)
    expect(readFileSync(join(root, 'components/workflows/signOff.ts'), 'utf8')).toBe(SIGN_OFF)
  })

  test('Main’s components neither list nor read them, and refuse a write there', async () => {
    const { root, send } = await site()
    const read = await send(
      'GET',
      `${V1}/partial-view/${encodeURIComponent('/workflows/signOff.ts')}`,
    )
    expect(read.status).toBe(404)
    const changed = await send(
      'PUT',
      `${V1}/partial-view/${encodeURIComponent('/workflows/signOff.ts')}`,
      { content: SIGN_OFF.replace('Sign-off', 'Changed') },
    )
    expect(changed.status).not.toBe(200)
    expect(readFileSync(join(root, 'components/workflows/signOff.ts'), 'utf8')).toBe(SIGN_OFF)
  })

  test('a copy from before is neither marked nor merged, and the upgrade takes it out, naming it', async () => {
    const { h, root, send, opened } = await site()
    const sale = await opened('Spring sale')
    const changedText = SIGN_OFF.replace('Sign-off', 'Changed in a workspace')
    // As a workspace opened before 0.106 could hold it.
    await new WorkspaceFileRepository(h.server.db).write(
      sale.id,
      'components/workflows/signOff.ts',
      changedText,
      'none',
    )
    const marks = (await (await send('GET', `${WORKSPACES}/${sale.key}/marks`)).json()) as {
      items: Record<string, string>
    }
    expect(Object.keys(marks.items).filter((k) => k.includes('signOff'))).toEqual([])
    const diff = (await (await send('GET', `${WORKSPACES}/${sale.key}/diff`)).json()) as {
      files: Array<{ path: string }>
    }
    expect(diff.files.map((f) => f.path).filter(isWorkflowKey)).toEqual([])

    expect(await workflowChangesInWorkspaces(h.server.db)).toEqual([
      { workspace: 'Spring sale', files: ['components/workflows/signOff.ts'] },
    ])
    await workflowsInMainMigration.up(h.server.db)
    expect(await workflowChangesInWorkspaces(h.server.db)).toEqual([])
    const held = await new WorkspaceFileRepository(h.server.db).files(sale.id, 'components/')
    expect([...held.keys()].filter(isWorkflowKey)).toEqual([])

    expect((await send('POST', `${WORKSPACES}/${sale.key}/publish`, {})).status).toBe(200)
    expect(readFileSync(join(root, 'components/workflows/signOff.ts'), 'utf8')).toBe(SIGN_OFF)
  })
})

describe(`Settings to read, Code as well to change (${dialectUnderTest})`, () => {
  test('Types and forms reads none; Settings reads them; Settings and Code change them', async () => {
    const { h, root, send } = await site()
    for (const [alias, sections] of [
      ['modellers', [SECTION_ALIASES.site, SECTION_ALIASES.types, SECTION_ALIASES.code]],
      ['setters', [SECTION_ALIASES.settings]],
      ['coders', [SECTION_ALIASES.settings, SECTION_ALIASES.site, SECTION_ALIASES.code]],
    ] as const)
      expect((await h.post(`${V1}/user-group`, group(alias, [...sections]))).status).toBe(201)
    const modeller = await signInAsGroup(h, 'modellers')
    const setter = await signInAsGroup(h, 'setters')
    const coder = await signInAsGroup(h, 'coders')
    open.push(modeller, setter, coder)

    expect((await send('GET', WORKFLOWS, undefined, undefined, modeller)).status).toBe(403)
    const read = (await (await send('GET', WORKFLOWS, undefined, undefined, setter)).json()) as {
      items: Array<Record<string, unknown>>
      editable: boolean
      readOnlyBecause: string
    }
    expect(read).toMatchObject({ editable: false, readOnlyBecause: 'code' })
    const workflow = read.items[0] as Record<string, unknown>
    const refused = await send(
      'PUT',
      `${WORKFLOWS}/signOff`,
      { workflow: { ...workflow, name: 'By a setter' } },
      undefined,
      setter,
    )
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { message: string }).message).toBe(
      "You don't have permissions to edit this page",
    )

    const listed = (await (await send('GET', WORKFLOWS, undefined, undefined, coder)).json()) as {
      editable: boolean
    }
    expect(listed.editable).toBe(true)
    const saved = await send(
      'PUT',
      `${WORKFLOWS}/signOff`,
      { workflow: { ...workflow, name: 'By a coder' } },
      undefined,
      coder,
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(readFileSync(join(root, 'components/workflows/signOff.ts'), 'utf8')).toContain(
      "name: 'By a coder'",
    )
  })
})

describe('the command line', () => {
  test('workflows new, update and remove refuse --workspace, saying where workflows are set', () => {
    const local = localSite('workflows-in-main')
    dirs.push(local.dir)
    const said =
      'Workflows are set in Main, in Settings, never in a workspace: nothing was changed.'
    const made = cli(local, ['workflows', 'new', 'review', '--workspace', 'Spring sale'])
    expect(made.code).not.toBe(0)
    expect(made.out + made.err).toContain(said)
    expect(cli(local, ['workflows', 'new', 'review']).code).toBe(0)
    for (const args of [
      ['workflows', 'update', 'review', '--name', 'Again', '--workspace', 'Spring sale'],
      ['workflows', 'remove', 'review', '--workspace', 'Spring sale'],
      ['workflows', 'stage', 'remove', 'review', 'review', '--workspace', 'Spring sale'],
    ]) {
      const refused = cli(local, args)
      expect(refused.code, args.join(' ')).not.toBe(0)
      expect(refused.out + refused.err).toContain(said)
    }
    expect(readFileSync(join(local.dir, 'components/workflows/review.ts'), 'utf8')).not.toContain(
      'Again',
    )
  })
})
