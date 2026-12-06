/**
 * Story 289: forms and workflows in folders. A folder is a real subfolder of
 * `components/` (story 527), so it travels with the code. A form in one still loads, saves where
 * it is and deletes from there, and two files claiming an alias are named.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { loadSchemaDirectory } from '@crombolo/schema'
import {
  buildBundleFromDirectory,
  createFolder,
  deleteFolder,
  deleteForm,
  folderOf,
  folderPath,
  foldersIn,
  moveDefinition,
  renameFolder,
  saveForm,
} from '@crombolo/server'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const FORM = (alias: string) => `import { form } from '@crombolo/crombolo/schema'

export const ${alias} = form({
  name: '${alias}',
  pages: [{ groups: [{ fields: [{ alias: 'email', type: 'shortAnswer', caption: 'Email' }] }] }],
})
`

const PAGE_TYPE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`

function site(files: Record<string, string> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'definition-folders-'))
  dirs.push(root)
  const schemaDir = join(root, 'schema')
  const componentsDir = join(root, 'components')
  mkdirSync(schemaDir)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
  })
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(componentsDir, path)), { recursive: true })
    writeFileSync(join(componentsDir, path), text)
  }
  return { schemaDir, componentsDir, options: { schemaDir, componentsDir, writable: true } }
}

describe('a folder name', () => {
  test('is a path of plain names, and nothing that climbs', () => {
    expect(folderPath('Contact')).toBe('Contact')
    expect(folderPath('Contact/Sales team')).toBe('Contact/Sales team')
    expect(folderPath('')).toBe('')
    for (const bad of ['..', 'a/..', '/a', 'a/', '.hidden', 'a\\b', 12]) {
      expect(folderPath(bad), String(bad)).toBeUndefined()
    }
  })
})

describe('forms in folders', () => {
  test('load from any depth, and know their folder', () => {
    const { schemaDir, componentsDir } = site({
      'forms/top.form.ts': FORM('top'),
      'forms/contact/sales/deep.form.ts': FORM('deep'),
    })
    const loaded = loadSchemaDirectory(schemaDir)
    expect(loaded.problems).toEqual([])
    expect(loaded.set.forms?.map((form) => form.alias).sort()).toEqual(['deep', 'top'])
    expect(folderOf(componentsDir, 'forms', loaded.files.get('form:deep') as string)).toBe(
      'contact/sales',
    )
    expect(folderOf(componentsDir, 'forms', loaded.files.get('form:top') as string)).toBe('')
  })

  test('two files with one alias are both named', () => {
    const { schemaDir } = site({
      'forms/a/same.form.ts': FORM('same'),
      'forms/b/same.form.ts': FORM('same'),
    })
    const messages = loadSchemaDirectory(schemaDir).problems.map((p) => `${p.file} ${p.message}`)
    expect(messages.join()).toContain('components/forms/a/same.form.ts')
    expect(messages.join()).toContain('components/forms/b/same.form.ts')
  })

  test('a saved form stays in its folder, with no second copy', async () => {
    const { schemaDir, componentsDir, options } = site({
      'forms/contact/enquiry.form.ts': FORM('enquiry'),
    })
    const form = loadSchemaDirectory(schemaDir).set.forms?.[0]
    if (!form) throw new Error('no form')
    const saved = await saveForm({ ...form, name: 'Changed' }, options)
    expect(saved.ok).toBe(true)
    expect(existsSync(join(componentsDir, 'forms', 'enquiry.form.ts'))).toBe(false)
    expect(loadSchemaDirectory(schemaDir).set.forms?.[0]?.name).toBe('Changed')
  })

  test('a new form goes in the folder it was made in', async () => {
    const { schemaDir, componentsDir, options } = site({
      'forms/contact/enquiry.form.ts': FORM('enquiry'),
    })
    const form = loadSchemaDirectory(schemaDir).set.forms?.[0]
    if (!form) throw new Error('no form')
    const { key: _key, ...rest } = form
    await saveForm({ ...rest, alias: 'other' }, { ...options, folder: 'sales' })
    expect(existsSync(join(componentsDir, 'forms', 'sales', 'other.form.ts'))).toBe(true)
  })

  test('deleting takes the file from its folder', async () => {
    const { componentsDir, options } = site({
      'forms/contact/enquiry.form.ts': FORM('enquiry'),
    })
    expect((await deleteForm('enquiry', options)).ok).toBe(true)
    expect(existsSync(join(componentsDir, 'forms', 'contact', 'enquiry.form.ts'))).toBe(false)
  })
})

describe('a bundle', () => {
  test('carries a form in its folder, and a site that installs it finds it there', async () => {
    const { schemaDir } = site({ 'forms/contact/enquiry.form.ts': FORM('enquiry') })
    const built = await buildBundleFromDirectory(dirname(schemaDir))
    expect(built.problems).toEqual([])
    const paths = built.files?.map((file) => file.path) ?? []
    expect(paths).toContain('components/forms/contact/enquiry.form.ts')
  })
})

describe('managing folders', () => {
  test('makes, lists, renames and moves', async () => {
    const { componentsDir, options } = site({ 'forms/enquiry.form.ts': FORM('enquiry') })
    expect(await createFolder('forms', 'Contact/Sales', options)).toMatchObject({ ok: true })
    expect(foldersIn(componentsDir, 'forms')).toEqual(['Contact', 'Contact/Sales'])
    const file = join(componentsDir, 'forms', 'enquiry.form.ts')
    expect(await moveDefinition('forms', file, 'Contact/Sales', options)).toMatchObject({
      ok: true,
    })
    expect(existsSync(join(componentsDir, 'forms', 'Contact', 'Sales', 'enquiry.form.ts'))).toBe(
      true,
    )
    expect(await renameFolder('forms', 'Contact', 'People', options)).toMatchObject({ ok: true })
    expect(existsSync(join(componentsDir, 'forms', 'People', 'Sales', 'enquiry.form.ts'))).toBe(
      true,
    )
  })

  test('refuses a non-empty delete, a clash and a folder inside itself', async () => {
    const { options } = site({ 'forms/a/one.form.ts': FORM('one') })
    await createFolder('forms', 'b', options)
    expect(await deleteFolder('forms', 'a', options)).toMatchObject({ status: 'conflict' })
    expect(await createFolder('forms', 'a', options)).toMatchObject({ status: 'conflict' })
    expect(await renameFolder('forms', 'a', 'b', options)).toMatchObject({ status: 'conflict' })
    expect(await renameFolder('forms', 'a', 'a/c', options)).toMatchObject({ status: 'invalid' })
    expect(await deleteFolder('forms', 'b', options)).toMatchObject({ ok: true })
  })

  test('a read-only site changes nothing', async () => {
    const { componentsDir } = site({ 'forms/one.form.ts': FORM('one') })
    const options = { componentsDir, writable: false }
    expect(await createFolder('forms', 'a', options)).toMatchObject({ status: 'readOnly' })
    expect(foldersIn(componentsDir, 'forms')).toEqual([])
  })
})
