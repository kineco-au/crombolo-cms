/**
 * Story 720: the bottom bar of media, a Library item, and the types, code and settings a workflow
 * covers by kind (story 684), open in Main, as the server answers it. Which choices show
 * (`GET workspaces/save-choices?kind=`), an administrator's plain Save keeping a Library item's
 * draft in Main and refused on anything with no draft, and a save into a workspace already
 * changing the item refused.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DRAFT_IN_MAIN_DETAIL } from '@crombolo/content'
import { SYSTEM_CONTENT_TYPE_KEYS, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { AuditLog } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const PLUGIN = `${BACKOFFICE}/crombolo/api`
const WORKSPACES = `${PLUGIN}/workspaces`
const DRAFT = { 'crombolo-draft-in-main': 'true' }
const REASON = (reason: string) => ({
  'crombolo-without-approval': 'true',
  'crombolo-without-approval-reason': reason,
})
const FROM_MAIN = (workspace: string, item: string) => ({
  'crombolo-workspace': workspace,
  'crombolo-saved-from-main': 'true',
  'crombolo-saved-item': item,
})

const covering = (alias: string, name: string, kinds: string) =>
  `import { workflow } from '@crombolo/crombolo/schema'

export const ${alias} = workflow({
  name: '${name}',
  appliesTo: { kinds: ${kinds} },
  stages: [{ alias: 'review', approvers: ['admin'] }],
})
`

const WORKFLOWS = {
  'components/workflows/brand.ts': covering('brand', 'Brand', "['media', 'library']"),
  'components/workflows/codeReview.ts': covering('codeReview', 'Code review', "['types']"),
  'components/workflows/settingsReview.ts': covering(
    'settingsReview',
    'Settings review',
    "['settings']",
  ),
}

interface Choices {
  covered: boolean
  saveInMain: boolean
  withoutApproval: boolean
  publish: string
  offered?: boolean
  into: boolean
  workspaces?: Array<{ key: string; name: string; changesThis: boolean }>
}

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

async function site(workflows: Record<string, string> = WORKFLOWS) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'covered-save-kinds-'))
  dirs.push(root)
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, 'css/site.css': 'body {}\n', ...workflows })
  const admin = await signedInServer({
    writesMain: '1119',
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
    },
  })
  open.push(admin)
  const editor = await signInAsGroup(admin, 'editor')
  open.push(editor)
  const call = (
    who: Harness,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    who.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const status = async (answer: Response, expected: number) => {
    expect(answer.status, await answer.clone().text()).toBe(expected)
    return answer
  }
  const choices = async (who: Harness, kind: string, item = '', list = item !== '') =>
    (await (
      await status(
        await call(
          who,
          'GET',
          `${WORKSPACES}/save-choices?${new URLSearchParams({ kind, item, ...(list ? { workspaces: 'true' } : {}) })}`,
        ),
        200,
      )
    ).json()) as Choices
  const opened = async (name: string) =>
    (
      (await (await status(await call(admin, 'POST', WORKSPACES, { name }), 201)).json()) as {
        key: string
      }
    ).key
  const made = async (answer: Response) =>
    (await status(answer, 201)).headers.get('umb-generated-resource') as string
  const folder = (name: string) => ({
    mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name }],
  })
  const menu = (name: string) => ({
    documentType: { id: SYSTEM_CONTENT_TYPE_KEYS.Menu },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name }],
  })
  const renamed = (name: string) => ({
    values: [],
    variants: [{ culture: null, segment: null, name }],
  })
  const audit = async (action: string) =>
    (
      await new AuditLog(admin.server.db).query({ ascending: true }, { skip: 0, take: 200 })
    ).items.filter((entry) => entry.action === action)
  return { admin, editor, call, status, choices, opened, made, folder, menu, renamed, audit }
}

describe(`which choices an item of a kind shows (${dialectUnderTest}, story 720)`, () => {
  test('nothing covers a kind no workflow names: the bar is as it was', async () => {
    const s = await site({})
    for (const kind of ['media', 'library', 'types', 'settings'])
      expect(await s.choices(s.admin, kind)).toEqual({
        covered: false,
        saveInMain: false,
        withoutApproval: false,
        publish: 'keep',
        offered: true,
        into: false,
      })
  })

  test('nothing covers it: a workspace is offered, listed only when asked for (story 777)', async () => {
    const s = await site({})
    const media = await s.made(await s.call(s.admin, 'POST', `${V1}/media`, s.folder('Logos')))
    const spring = await s.opened('Spring')
    await s.status(
      await s.call(
        s.admin,
        'PUT',
        `${V1}/media/${media}`,
        s.renamed('Spring logos'),
        FROM_MAIN(spring, media),
      ),
      200,
    )
    for (const kind of ['media', 'library', 'types', 'settings']) {
      const opened = await s.choices(s.admin, kind, '', false)
      expect([kind, opened.offered, opened.into]).toEqual([kind, true, true])
      expect(opened).not.toHaveProperty('workspaces')
    }
    const listed = (await s.choices(s.admin, 'media', media)).workspaces
    expect(listed?.map((w) => [w.name, w.changesThis])).toEqual([['Spring', true]])
    const again = await s.call(
      s.admin,
      'PUT',
      `${V1}/media/${media}`,
      s.renamed('Again'),
      FROM_MAIN(spring, media),
    )
    expect(again.status).toBe(409)
  })

  test('an administrator keeps a Library item’s draft in Main, and saves the rest without approval', async () => {
    const s = await site()
    const library = await s.choices(s.admin, 'library')
    expect([library.covered, library.saveInMain, library.withoutApproval, library.publish]).toEqual(
      [true, true, false, 'reason'],
    )
    for (const kind of ['media', 'types', 'settings']) {
      const shown = await s.choices(s.admin, kind)
      expect([kind, shown.covered, shown.saveInMain, shown.withoutApproval]).toEqual([
        kind,
        true,
        false,
        true,
      ])
    }
  })

  test('an editor has the two saves alone, and no publish on a Library item', async () => {
    const s = await site()
    const library = await s.choices(s.editor, 'library')
    expect([library.covered, library.saveInMain, library.publish]).toEqual([true, false, 'none'])
    const media = await s.choices(s.editor, 'media')
    expect([media.covered, media.saveInMain, media.withoutApproval]).toEqual([true, false, false])
  })

  test('a kind the bar does not know is refused', async () => {
    const s = await site()
    const answer = await s.call(s.admin, 'GET', `${WORKSPACES}/save-choices?kind=pages`)
    expect(answer.status).toBe(400)
  })
})

describe(`an administrator’s plain Save (${dialectUnderTest}, story 720)`, () => {
  test('keeps a Library item’s draft in Main, on the record, and publishes nothing', async () => {
    const s = await site()
    const key = await s.made(
      await s.call(s.admin, 'POST', `${V1}/element`, s.menu('Footer'), DRAFT),
    )
    await s.status(
      await s.call(s.admin, 'PUT', `${V1}/element/${key}`, s.renamed('Bottom'), DRAFT),
      200,
    )
    const saved = await s.admin.json<{ variants: Array<{ name: string; state?: string }> }>(
      `${V1}/element/${key}`,
    )
    expect(saved.variants[0]?.name).toBe('Bottom')
    const said = (await s.audit('Save')).concat(await s.audit('Create'))
    expect(said.some((entry) => entry.detail === DRAFT_IN_MAIN_DETAIL(['Brand']))).toBe(true)
    // A publish is not a draft: it meets the refusal.
    const published = await s.call(
      s.admin,
      'PUT',
      `${V1}/element/${key}/publish`,
      { cultures: [] },
      DRAFT,
    )
    expect(published.status).toBe(409)
  })

  test('is refused to anyone else, and on anything with no draft', async () => {
    const s = await site()
    expect((await s.call(s.editor, 'POST', `${V1}/element`, s.menu('Header'), DRAFT)).status).toBe(
      409,
    )
    const media = await s.call(s.admin, 'POST', `${V1}/media`, s.folder('Logos'), DRAFT)
    expect(media.status).toBe(409)
    expect(((await media.json()) as { operationStatus?: string }).operationStatus).toBe('Covered')
    const setting = await s.call(
      s.admin,
      'PUT',
      `${PLUGIN}/seo/settings`,
      { siteName: 'Harbour' },
      DRAFT,
    )
    expect(setting.status).toBe(409)
    expect(((await setting.json()) as { operationStatus?: string }).operationStatus).toBe('Covered')
    const stylesheet = await s.call(
      s.admin,
      'POST',
      `${V1}/stylesheet`,
      { name: 'more.css', parent: null, content: 'a {}' },
      DRAFT,
    )
    expect(stylesheet.status).toBe(409)
    expect(((await stylesheet.json()) as { operationStatus?: string }).operationStatus).toBe(
      'Covered',
    )
  })

  test('Save without approval goes through the reason, on the record', async () => {
    const s = await site()
    await s.made(await s.call(s.admin, 'POST', `${V1}/media`, s.folder('Urgent'), REASON('recall')))
    const entries = await s.audit('Without approval')
    expect(entries.map((entry) => entry.detail)).toEqual([
      'Without the approval of "Brand": recall',
    ])
  })
})

describe(`saving into a workspace from Main (${dialectUnderTest}, story 720)`, () => {
  test('one already changing the item is refused and listed so; another takes it', async () => {
    const s = await site()
    const media = await s.made(
      await s.call(s.admin, 'POST', `${V1}/media`, s.folder('Logos'), REASON('setup')),
    )
    const element = await s.made(
      await s.call(s.admin, 'POST', `${V1}/element`, s.menu('Footer'), REASON('setup')),
    )
    const spring = await s.opened('Spring')
    const harbour = await s.opened('Harbour')
    await s.status(
      await s.call(s.admin, 'PUT', `${V1}/media/${media}`, s.renamed('Spring logos'), {
        'crombolo-workspace': spring,
      }),
      200,
    )
    await s.status(
      await s.call(s.admin, 'PUT', `${V1}/element/${element}`, s.renamed('Spring footer'), {
        'crombolo-workspace': spring,
      }),
      200,
    )
    for (const [kind, item, path] of [
      ['media', media, `${V1}/media/${media}`],
      ['library', element, `${V1}/element/${element}`],
    ] as const) {
      const listed = await s.choices(s.admin, kind, item)
      expect(listed.workspaces?.map((w) => [w.name, w.changesThis]).sort(), kind).toEqual([
        ['Harbour', false],
        ['Spring', true],
      ])
      const refused = await s.call(
        s.admin,
        'PUT',
        path,
        s.renamed('Typed'),
        FROM_MAIN(spring, item),
      )
      expect(refused.status, kind).toBe(409)
      expect(((await refused.json()) as { title: string }).title).toBe(
        'Spring already changes this item.',
      )
      await s.status(
        await s.call(s.admin, 'PUT', path, s.renamed('Typed'), FROM_MAIN(harbour, item)),
        200,
      )
    }
    const kept = await s.admin.json<{ variants: Array<{ name: string }> }>(`${V1}/media/${media}`, {
      headers: { 'crombolo-workspace': spring },
    })
    expect(kept.variants[0]?.name).toBe('Spring logos')
  })

  test('a setting is known by its file: one already changing it is refused, another takes it', async () => {
    const s = await site()
    const spring = await s.opened('Spring')
    const harbour = await s.opened('Harbour')
    await s.status(
      await s.call(
        s.admin,
        'PUT',
        `${PLUGIN}/seo/settings`,
        { siteName: 'Spring' },
        { 'crombolo-workspace': spring },
      ),
      200,
    )
    const listed = async (item: string) =>
      (await s.choices(s.admin, 'settings', item)).workspaces
        ?.map((w) => [w.name, w.changesThis])
        .sort()
    expect(await listed('settings/seo.jsonl')).toEqual([
      ['Harbour', false],
      ['Spring', true],
    ])
    expect(await listed('settings/media-access.jsonl')).toEqual([
      ['Harbour', false],
      ['Spring', false],
    ])
    const seo = (workspace: string) =>
      s.call(
        s.admin,
        'PUT',
        `${PLUGIN}/seo/settings`,
        { siteName: 'Typed' },
        FROM_MAIN(workspace, 'settings/seo.jsonl'),
      )
    const refused = await seo(spring)
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { title: string }).title).toBe(
      'Spring already changes this item.',
    )
    await s.status(await seo(harbour), 200)
  })

  test('a file is known by its tree’s name for it', async () => {
    const s = await site()
    const styles = await s.opened('Styles')
    await s.status(
      await s.call(
        s.admin,
        'PUT',
        `${V1}/stylesheet/${encodeURIComponent('/site.css')}`,
        { content: 'body { color: red; }' },
        { 'crombolo-workspace': styles },
      ),
      200,
    )
    const listed = await s.choices(s.admin, 'types', '%2Fsite%dot%css')
    expect(listed.workspaces?.find((w) => w.name === 'Styles')?.changesThis).toBe(true)
  })
})
