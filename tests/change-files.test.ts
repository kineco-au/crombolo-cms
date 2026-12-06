/**
 * Stories 481 and 482: which files a change may carry, which of them are code, and who
 * may bring a user group's definition.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import { type ChangeBundle, isPlainFilePath, isPublicPath } from '@crombolo/transfer'
import { groupChanges } from '../packages/server/src/bundle-sections.ts'
import { codeFilesOf, stylesheetModules } from '../packages/server/src/change-code.ts'
import type { CromboloConfig } from '../packages/server/src/config.ts'
import { isGroupFile, mayChangeGroups } from '../packages/server/src/group-files.ts'
import { changeFileProblem } from '../packages/server/src/workspace-schema.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

describe("story 481: a change's files", () => {
  test('a path is one place: no empty, dot or dot-dot part, backslash or NUL', () => {
    for (const path of ['components/a.tsx', 'components/data-types/blocks.type.ts', 'a'])
      expect(isPlainFilePath(path), path).toBe(true)
    for (const path of ['', '/a', 'a/', 'a//b', 'a/./b', 'a/../b', '..', 'a\\b', 'a\0b', 7, null])
      expect(isPlainFilePath(path), String(path)).toBe(false)
  })

  test('story 483: a public file is held to the same rule', () => {
    expect(isPublicPath('public/img/logo.png')).toBe(true)
    for (const path of [
      'public',
      'public/',
      'public/./a.png',
      'public/a/../b.png',
      'public/a\\b',
      'other/a.png',
    ])
      expect(isPublicPath(path), path).toBe(false)
  })

  test('each area takes its own files, and nothing else is carried', () => {
    for (const path of [
      'components/content-types/home.tsx',
      'components/lib/dates.ts',
      'stylesheets/site.css',
      'scripts/menu.js',
      'site/package.json',
      'site/crombolo.config.ts',
      'site/routes/api/ping.ts',
      'components/content-types/contentPage.type.ts',
      'schema/schema.ts',
      'schema/languages.ts',
      'components/data-types/blocks.type.ts',
      'schema/user-groups/editors.ts',
      'components/forms/jobs/apply.form.ts',
      'content/dictionary.jsonl',
    ])
      expect(changeFileProblem(path), path).toBeUndefined()
    for (const path of [
      'stylesheets/../components/evil.tsx',
      'components/evil.sh',
      'stylesheets/evil.js',
      'scripts/evil.ts',
      'site/.env',
      'site/routes/../crombolo.config.ts',
      'schema/migrations/evil.ts',
      'components/data-types/blocks.json',
      'schema/unknown/blocks.ts',
      'content/other.jsonl',
      'node_modules/x/index.js',
    ])
      expect(changeFileProblem(path), path).toBeString()
  })

  test('the modules a stylesheet loads are those its @plugin and @config lines name', () => {
    expect(
      stylesheetModules(
        `@import "tailwindcss";\n@plugin "@tailwindcss/typography";\n@config '../tailwind.config.js';\nmain { color: red }`,
      ),
    ).toEqual(['@tailwindcss/typography', '../tailwind.config.js'])
    expect(stylesheetModules('@import "./other.css";\n.plugin { content: "@plugin" }')).toEqual([])
  })

  test('code is a template, a start-up file, a stylesheet loading a module, and a module one loads', () => {
    const root = mkdtempSync(join(tmpdir(), 'crombolo-change-code-'))
    dirs.push(root)
    mkdirSync(join(root, 'css'))
    writeFileSync(
      join(root, 'css', 'site.css'),
      '@plugin "../scripts/plug.js";\n@config "./theme";\n',
    )
    const config = {
      siteDir: root,
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
    } as CromboloConfig
    const change = (paths: Record<string, string | null>) =>
      ({
        files: Object.entries(paths).map(([path, after]) => ({
          path,
          kind: 'file',
          class: 'additive',
          before: null,
          after,
          lastChange: null,
        })),
      }) as ChangeBundle

    expect(
      codeFilesOf(
        change({
          'components/a.tsx': 'x',
          'site/package.json': '{}',
          'scripts/menu.js': 'x',
          'stylesheets/plain.css': 'main {}',
          'components/data-types/blocks.type.ts': 'x',
        }),
        config,
      ),
    ).toEqual(['components/a.tsx', 'site/package.json', 'components/data-types/blocks.type.ts'])
    // A module the site's own stylesheet loads, changed without touching the stylesheet.
    expect(codeFilesOf(change({ 'scripts/plug.js': 'x', 'scripts/menu.js': 'x' }), config)).toEqual(
      ['scripts/plug.js'],
    )
    // Named without its extension, and a stylesheet standing in for a module.
    expect(codeFilesOf(change({ 'stylesheets/theme.css': 'main {}' }), config)).toEqual([
      'stylesheets/theme.css',
    ])
    // A stylesheet that starts loading one, with the module it brings.
    expect(
      codeFilesOf(
        change({ 'stylesheets/new.css': '@plugin "../scripts/new.js";', 'scripts/new.js': 'x' }),
        config,
      ),
    ).toEqual(['stylesheets/new.css', 'scripts/new.js'])
    // Removing one is no code arriving.
    expect(codeFilesOf(change({ 'stylesheets/plain.css': null }), config)).toEqual([])
  })
})

describe('story 482: who brings a user group', () => {
  test('a group file is one that lands in user-groups, however it is written', () => {
    for (const path of [
      'user-groups/a.ts',
      'User-Groups/a.ts',
      './user-groups/a.ts',
      '/user-groups/a.ts',
    ])
      expect(isGroupFile(path), path).toBe(true)
    for (const path of ['data-types/user-groups.type.ts', 'forms/user-groups/a.ts'])
      expect(isGroupFile(path), path).toBe(false)
  })

  test('only an administrator signed in as themselves, a command-line token included', () => {
    const admin = { isAdmin: true } as Principal
    expect(mayChangeGroups(admin)).toBe(true)
    expect(mayChangeGroups({ ...admin, viaToken: { key: 'k', name: 'laptop' } })).toBe(true)
    expect(mayChangeGroups({ ...admin, isAdmin: false })).toBe(false)
    expect(mayChangeGroups({ ...admin, ci: { rule: 'r', claims: {} } })).toBe(false)
    expect(mayChangeGroups({ ...admin, viaClient: 'client' })).toBe(false)
    expect(mayChangeGroups({ ...admin, viaExchange: { provider: 'corp' } })).toBe(false)
  })

  test('a bundle changes a group where its file is new here or differs from the one here', () => {
    const root = mkdtempSync(join(tmpdir(), 'crombolo-group-files-'))
    dirs.push(root)
    const schemaDir = join(root, 'site', 'schema')
    const bundle = join(root, 'bundle', 'schema')
    for (const dir of [schemaDir, bundle])
      for (const sub of ['user-groups', 'data-types'])
        mkdirSync(join(dir, sub), { recursive: true })
    const files = new Map<string, string>()
    const carry = (path: string, text: string, here?: string) => {
      writeFileSync(join(bundle, path), text)
      files.set(`schema/${path}`, join(bundle, path))
      if (here !== undefined) writeFileSync(join(schemaDir, path), here)
    }
    carry('user-groups/same.ts', 'a', 'a')
    carry('user-groups/altered.ts', 'b', 'a')
    carry('user-groups/new.ts', 'c')
    carry('data-types/blocks.type.ts', 'd')
    const changed = groupChanges({ schemaDir } as CromboloConfig, {
      carries: { schema: [...files.keys()] },
      files,
    })
    expect(changed.map((file) => [file.path, file.action])).toEqual([
      ['schema/user-groups/altered.ts', 'overwrite'],
      ['schema/user-groups/new.ts', 'create'],
    ])
  })
})
