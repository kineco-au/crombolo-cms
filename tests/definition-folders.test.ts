/**
 * Story 289: forms and workflows in folders. A folder is a real subfolder of
 * `components/` (story 527), so it travels with the code. A form in one still loads, and two
 * files claiming an alias are named.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { loadSchemaDirectory, siteFormsIn } from '@crombolo/schema'
import {
  buildBundleFromDirectory,
  createFolder,
  deleteFolder,
  folderPath,
  foldersIn,
  renameFolder,
} from '@crombolo/server'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const FORM = (alias: string) => `import { defineForm } from '@crombolo/crombolo'
import { enquiry } from '../../content-types/enquiry.type.ts'

export const ${alias.replace(/^\w/, (first) => first.toUpperCase())} = defineForm({ name: '${alias}', type: enquiry })
`

const ENQUIRY = `import { formType, textstring } from '@crombolo/crombolo/schema'

export const enquiry = formType({
  name: 'Enquiry',
  properties: { email: { type: textstring, name: 'Email' } },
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
    'components/content-types/enquiry.type.ts': ENQUIRY,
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
  const said = ({ schemaDir, componentsDir }: ReturnType<typeof site>) =>
    siteFormsIn(componentsDir, () => loadSchemaDirectory(schemaDir).set)

  test('load from any depth, and know their file', () => {
    const { forms, problems } = said(
      site({
        'forms/contact/top.tsx': FORM('top'),
        'forms/contact/sales/deep.tsx': FORM('deep').replace("'../../", "'../../../"),
      }),
    )
    expect(problems).toEqual([])
    expect(forms.map((form) => [form.alias, form.file]).sort()).toEqual([
      ['deep', 'forms/contact/sales/deep.tsx'],
      ['top', 'forms/contact/top.tsx'],
    ])
  })

  test('two files with one alias are both named', () => {
    const { problems } = said(
      site({ 'forms/a/same.tsx': FORM('same'), 'forms/b/same.tsx': FORM('same') }),
    )
    const messages = problems.map(({ file, message }) => `${file} ${message}`).join()
    expect(messages).toContain('forms/a/same.tsx')
    expect(messages).toContain('forms/b/same.tsx')
  })
})

describe('a bundle', () => {
  test('carries a form in its folder, and a site that installs it finds it there', async () => {
    const { schemaDir } = site({ 'forms/contact/enquiry.tsx': FORM('enquiry') })
    const built = await buildBundleFromDirectory(dirname(schemaDir))
    expect(built.problems).toEqual([])
    const paths = built.files?.map((file) => file.path) ?? []
    expect(paths).toContain('components/forms/contact/enquiry.tsx')
  })
})

describe('managing folders', () => {
  test('makes, lists and renames, what is in one with it', async () => {
    const { componentsDir, options } = site({ 'forms/Contact/enquiry.tsx': FORM('enquiry') })
    expect(await createFolder('forms', 'Contact/Sales', options)).toMatchObject({ ok: true })
    expect(foldersIn(componentsDir, 'forms')).toEqual(['Contact', 'Contact/Sales'])
    expect(await renameFolder('forms', 'Contact', 'People', options)).toMatchObject({ ok: true })
    expect(existsSync(join(componentsDir, 'forms', 'People', 'enquiry.tsx'))).toBe(true)
    expect(existsSync(join(componentsDir, 'forms', 'People', 'Sales'))).toBe(true)
  })

  test('refuses a non-empty delete, a clash and a folder inside itself', async () => {
    const { options } = site({ 'forms/a/one.tsx': FORM('one') })
    await createFolder('forms', 'b', options)
    expect(await deleteFolder('forms', 'a', options)).toMatchObject({ status: 'conflict' })
    expect(await createFolder('forms', 'a', options)).toMatchObject({ status: 'conflict' })
    expect(await renameFolder('forms', 'a', 'b', options)).toMatchObject({ status: 'conflict' })
    expect(await renameFolder('forms', 'a', 'a/c', options)).toMatchObject({ status: 'invalid' })
    expect(await deleteFolder('forms', 'b', options)).toMatchObject({ ok: true })
  })

  test('a read-only site changes nothing', async () => {
    const { componentsDir } = site({ 'forms/one.tsx': FORM('one') })
    const options = { componentsDir, writable: false }
    expect(await createFolder('forms', 'a', options)).toMatchObject({ status: 'readOnly' })
    expect(foldersIn(componentsDir, 'forms')).toEqual([])
  })
})
