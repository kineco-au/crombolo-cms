/**
 * Every component on disk is listed; a page type's template answers to the key
 * made from its type's, and nothing makes a template of any other (story 498).
 */
import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { typeTemplateKey } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { BACKOFFICE, type Harness, signedInServer } from './support/harness.ts'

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

const TEMPLATES = `${BACKOFFICE}/crombolo/api/templates`
const HERO = 'export default function Hero() { return <section /> }\n'

test("every component is listed, a page type's template by its key, and none is made a template", async () => {
  const root = mkdtempSync(join(process.cwd(), 'output', 'component-templates-'))
  dirs.push(root)
  const dir = join(root, 'components')
  mkdirSync(join(root, 'schema', 'content-types'), { recursive: true })
  mkdirSync(join(dir, 'blocks'), { recursive: true })
  mkdirSync(join(dir, 'pages'), { recursive: true })
  writeFileSync(join(root, 'schema', 'schema.toml'), '[schema]\nversion = "1.0.0"\n')
  writeFileSync(
    join(root, 'schema', 'content-types', 'home.toml'),
    '[content-type]\nalias = "home"\nname = "Home"\nallow-at-root = true\n',
  )
  writeFileSync(join(dir, 'blocks', 'hero.tsx'), HERO)
  writeFileSync(join(dir, 'pages', 'home.tsx'), 'export default function Home() { return null }\n')
  const h = await signedInServer({
    config: { schemaDir: join(root, 'schema'), componentsDir: dir },
  })
  open.push(h)

  const items = (await h.json<{ items: { alias: string; id: string | null }[] }>(TEMPLATES)).items
  expect(items.find((c) => c.alias === 'blocks/hero')).toEqual({ alias: 'blocks/hero', id: null })
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('home'))?.key as string
  expect(items.find((c) => c.alias === 'pages/home')).toEqual({
    alias: 'pages/home',
    id: typeTemplateKey(typeKey),
  })

  // A template is the file of its type's name: no other component is made one.
  expect((await h.post(TEMPLATES, { alias: 'blocks/hero' })).status).toBe(405)
  expect(readFileSync(join(dir, 'blocks', 'hero.tsx'), 'utf8')).toBe(HERO)
})
