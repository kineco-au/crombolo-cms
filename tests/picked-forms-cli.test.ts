/**
 * Story 749 from the command line: a form picker is set by a form's alias, in Main and by a
 * workspace's own form; entries are listed and exported by the page they were sent from; and
 * `forms show` says what a form takes from its page.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { FormEntryRepository, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ADMIN } from './support/harness.ts'
import {
  keepSignIn,
  type LocalSite,
  localSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

const KEY = '9c4a7d1e-0750-4b2a-9f31-6d8e2c5a7b40'
const FORM = (name: string, more = '') => `import { defineForm } from '@crombolo/crombolo'
import { enquiry } from '../content-types/enquiry.type.ts'

export const ${name} = defineForm({ name: '${name}', type: enquiry${more} })
`

describe('forms an editor picks, from the command line (story 749)', () => {
  let here: LocalSite
  const run = (...args: string[]) => cliLive(here, args, { CROMBOLO_CLI_ACCESS: 'sign-in' })
  const ok = <T>(...args: string[]): T => {
    const done = run(...args, '-o', 'json')
    expect(done.code, done.err + done.out).toBe(0)
    return JSON.parse(done.out) as T
  }
  const picked = (path: string, ...more: string[]) =>
    ok<{ values: Array<{ property: string; value: unknown }> }>(
      'content',
      'show',
      path,
      ...more,
    ).values.find(({ property }) => property === 'form')?.value

  beforeAll(async () => {
    here = localSite('picked-forms-cli')
    writeFiles(here.dir, {
      'crombolo.config.ts': 'export default { workspaces: true }\n',
      'components/content-types/enquiry.type.ts': `import { formType, textstring } from '@crombolo/crombolo/schema'

export const enquiry = formType({
  name: 'Enquiry',
  properties: { name: { type: textstring, name: 'Your name' } },
})
`,
      'components/content-types/formsPage.type.ts': `import { formPicker, pageType } from '@crombolo/crombolo/schema'

export const formsPage = pageType({
  name: 'Forms page',
  allowAtRoot: true,
  properties: { form: { type: formPicker, name: 'Form' } },
})
`,
      'components/forms/enquiries.tsx': FORM(
        'Enquiries',
        `, key: '${KEY}', values: ['button', 'recipients']`,
      ),
      'components/forms/callbacks.tsx': FORM('Callbacks'),
    })
    const synced = cliLive(here, ['types', 'sync'])
    expect(synced.code, synced.err).toBe(0)
    await keepSignIn(here, await sessionFor(here, ADMIN.username))
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('a picker takes a form’s alias, and holds its key or, with none, its alias', () => {
    ok('content', 'new', '/Contact', '--type', 'formsPage', '--set', 'form=enquiries')
    expect(picked('/Contact')).toBe(KEY)
    ok('content', 'update', '/Contact', '--set', 'form=callbacks')
    expect(picked('/Contact')).toBe('callbacks')
    const wrong = run('content', 'update', '/Contact', '--set', 'form=enquires')
    expect(wrong.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(wrong.err).toContain(
      'form: "enquires" is not a form, or a Library element that shows one',
    )
    expect(picked('/Contact')).toBe('callbacks')
  }, 120_000)

  test('that is the key `forms list` and `forms show` say, and entries are found by (story 781)', async () => {
    const { items } = ok<{ items: Array<{ alias: string; key: string }> }>('forms', 'list')
    const keys = Object.fromEntries(items.map(({ alias, key }) => [alias, key]))
    expect(keys).toEqual({ enquiries: KEY, callbacks: 'callbacks' })
    for (const [alias, key] of Object.entries(keys)) {
      expect(ok<{ key: string }>('forms', 'show', alias).key).toBe(key)
      ok('content', 'update', '/Contact', '--set', `form=${alias}`)
      expect(picked('/Contact')).toBe(key)
      await withSiteDb(here, (db) =>
        new FormEntryRepository(db).create({
          formKey: key,
          formAlias: alias,
          culture: null,
          pageKey: null,
          ipHash: null,
          userAgent: null,
          values: [{ fieldAlias: 'name', values: ['Ada'] }],
        }),
      )
      expect(ok<{ total: number }>('entries', 'list', alias).total).toBe(1)
      await withSiteDb(here, (db) => db.exec('DELETE FROM form_entry'))
    }
    ok('content', 'update', '/Contact', '--set', 'form=callbacks')
  }, 120_000)

  test('and in a workspace, a form of the workspace’s own', async () => {
    ok('workspace', 'open', 'Spring')
    await withSiteDb(here, async (db) => {
      const [space] = await new WorkspaceRepository(db).all()
      await new WorkspaceFileRepository(db).write(
        space?.id as number,
        'components/forms/raffles.tsx',
        FORM('Raffles'),
        'additive',
      )
    })
    expect(run('content', 'update', '/Contact', '--set', 'form=raffles').code).toBe(
      ERROR_KINDS.refused.exitCode,
    )
    ok('content', 'update', '/Contact', '--set', 'form=raffles', '--workspace', 'Spring')
    expect(picked('/Contact', '--workspace', 'Spring')).toBe('raffles')
    expect(picked('/Contact')).toBe('callbacks')
  }, 120_000)

  test('`forms show` says what a form takes from its page', () => {
    expect(ok<{ values: string[] }>('forms', 'show', 'enquiries').values).toEqual([
      'button',
      'recipients',
    ])
    expect(run('forms', 'show', 'enquiries').out).toContain(
      'takes from its page: button, recipients',
    )
    expect(ok<{ values: string[] }>('forms', 'show', 'callbacks').values).toEqual([])
  }, 60_000)

  test('entries are listed and exported by the page they were sent from', async () => {
    const { key } = ok<{ key: string }>('content', 'show', '/Contact')
    const [sent, from] = await withSiteDb(here, async (db) => {
      const entries = new FormEntryRepository(db)
      const add = (name: string, pageKey: string | null) =>
        entries.create({
          formKey: KEY,
          formAlias: 'enquiries',
          culture: null,
          pageKey,
          ipHash: null,
          userAgent: null,
          values: [{ fieldAlias: 'name', values: [name] }],
        })
      return [(await add('Ada', key)).id, (await add('Bo', null)).id]
    })
    type Listed = { total: number; items: Array<{ id: string; pageKey: string | null }> }
    const listed = (...args: string[]) =>
      ok<Listed>('entries', 'list', ...args).items.map((entry) => entry.id)
    expect(listed('enquiries')).toHaveLength(2)
    for (const page of ['/Contact', key])
      expect(listed('enquiries', '--page', page)).toEqual([sent as string])
    expect(listed('--page', 'none')).toEqual([from as string])

    const file = join(here.dir, 'contact.csv')
    ok('entries', 'export', 'enquiries', '--page', '/Contact', '--out', file)
    const csv = readFileSync(file, 'utf8')
    expect(csv).toContain('Ada')
    expect(csv).not.toContain('Bo')

    expect(run('entries', 'show', sent as string).out).toContain('from Contact')
    const missing = run('entries', 'list', '--page', '/Nowhere')
    expect(missing.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(missing.err).toContain('nothing named "Nowhere"')
  }, 120_000)
})
