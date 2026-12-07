/**
 * Story 521: a site in the layout before 0.94 moved into this one by `crombolo upgrade
 * definitions`, its open workspaces with it, and the old layout refused wherever it arrives.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { OLD_LAYOUT_BUNDLE_MESSAGE, OLD_LAYOUT_MESSAGE } from '@crombolo/core'
import { type Db, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { loadSchemaDirectory } from '@crombolo/schema'
import { extensionPackageProblems } from '@crombolo/server'
import { BUNDLE_FORMAT_VERSION, type ContentSet, loadBundle, writeBundle } from '@crombolo/transfer'
import { ConversionError } from '../packages/cli/src/support/upgrade-definitions.ts'
import {
  applyLayout,
  movedKey,
  moveWorkspaceFiles,
  planLayout,
} from '../packages/cli/src/support/upgrade-layout.ts'
import { freshDb, migratedDb } from './support/db.ts'
import { cli, localSite } from './support/local-site.ts'

const made: string[] = []
const dbs: Db[] = []
afterEach(async () => {
  while (dbs.length > 0) await dbs.pop()?.close()
  while (made.length > 0) rmSync(made.pop() as string, { recursive: true, force: true })
})

const POST = `import { pageType, textstring } from '@crombolo/crombolo/schema'
import { seo } from '../../compositions/seo.type.ts'
import { stars } from '../../../schema/data-types/stars.type.ts'

export const post = pageType({
  name: 'Post',
  allowAtRoot: true,
  compositions: [seo],
  properties: { rating: { type: stars, name: 'Rating' }, title: { type: textstring, name: 'Title' } },
})
`
const POST_VIEW = `import type { PageProps } from '@crombolo/crombolo'
import { Layout } from '../../shared/layout.tsx'
import type { post } from './post.type.ts'

export default function Post({ model }: PageProps<typeof post>) {
  return <Layout>{model.value('title')}</Layout>
}
`
const HERO = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const hero = blockType({ name: 'Hero', properties: { heading: { type: textstring, name: 'Heading' } } })
`
const SEO = `import { composition, textstring } from '@crombolo/crombolo/schema'

export const seo = composition({ name: 'SEO', properties: { metaTitle: { type: textstring, name: 'Meta title' } } })
`
const LAYOUT = `import type { post } from '../pages/blog/post.type.ts'

export type Post = typeof post
export function Layout({ children }: { children?: unknown }) {
  return <main>{children}</main>
}
`
const STARS = `import { dataType } from '@crombolo/crombolo/schema'

export const stars = dataType({
  name: 'Stars',
  editor: 'Umbraco.TextBox',
  folder: 'Ratings',
})
`
const CONTACT = `import { form } from '@crombolo/crombolo/schema'

export const contact = form({
  name: 'Contact',
  pages: [{ groups: [{ fields: [{ alias: 'email', type: 'email', caption: 'Email' }] }] }],
})
`
const SIGN_OFF = `import { workflow } from '@crombolo/crombolo/schema'
import { post } from '../../components/pages/blog/post.type.ts'
import { editors } from '../user-groups/editors.ts'

export const signOff = workflow({
  name: 'Sign-off',
  appliesTo: { contentTypes: [post] },
  stages: [{ alias: 'review', approvers: [editors] }],
})
`
const EDITORS = `import { userGroup } from '@crombolo/crombolo/schema'

export const editors = userGroup({ name: 'Editors', sections: ['content'] })
`

/** A site as 0.93 laid it out. */
function oldSite() {
  const local = localSite('upgrade-layout')
  made.push(local.dir)
  const files: Record<string, string> = {
    'components/pages/blog/post.type.ts': POST,
    'components/pages/blog/post.tsx': POST_VIEW,
    'components/blocks/blog/hero.type.ts': HERO,
    'components/compositions/seo.type.ts': SEO,
    'components/shared/layout.tsx': LAYOUT,
    'schema/data-types/stars.type.ts': STARS,
    'schema/forms/contact.ts': CONTACT,
    'schema/workflows/signOff.ts': SIGN_OFF,
    'schema/user-groups/editors.ts': EDITORS,
  }
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(local.dir, path)), { recursive: true })
    writeFileSync(join(local.dir, path), text)
  }
  const dirs = {
    siteDir: local.dir,
    schemaDir: join(local.dir, 'schema'),
    componentsDir: join(local.dir, 'components'),
  }
  const at = (path: string) => join(local.dir, path)
  return { local, dirs, at }
}

describe('where a file of the old layout goes', () => {
  test('each kind to its folder, a form named .form.ts, a type’s folder line its folder', () => {
    expect(movedKey('components/pages/blog/post.tsx', null)).toBe(
      'components/content-types/blog/post.tsx',
    )
    expect(movedKey('components/compositions/seo.type.ts', SEO)).toBe(
      'components/content-types/seo.type.ts',
    )
    expect(movedKey('schema/data-types/stars.type.ts', STARS)).toBe(
      'components/data-types/Ratings/stars.type.ts',
    )
    expect(movedKey('schema/forms/contact.ts', CONTACT)).toBe('components/forms/contact.form.ts')
    expect(movedKey('schema/workflows/desk/signOff.ts', SIGN_OFF)).toBe(
      'components/workflows/desk/signOff.ts',
    )
    expect(movedKey('schema/user-groups/editors.ts', EDITORS)).toBeUndefined()
    expect(movedKey('components/shared/layout.tsx', LAYOUT)).toBeUndefined()
  })
})

describe('a site moved', () => {
  test('is refused at start, naming each folder and the command', () => {
    const { dirs } = oldSite()
    const loaded = loadSchemaDirectory(dirs.schemaDir, { componentsDir: dirs.componentsDir })
    const old = loaded.problems.filter((p) => p.message === OLD_LAYOUT_MESSAGE).map((p) => p.file)
    expect(old).toEqual([
      'components/pages/',
      'components/blocks/',
      'components/compositions/',
      'schema/data-types/',
      'schema/forms/',
      'schema/workflows/',
    ])
    expect(OLD_LAYOUT_MESSAGE).toContain('crombolo upgrade definitions')
  })

  test('loads afterwards, every import following, and a second run changes nothing', () => {
    const { dirs, at } = oldSite()
    const plan = planLayout(dirs)
    expect(plan.report.moved).toContainEqual({
      from: 'components/blocks/blog/hero.type.ts',
      to: 'components/content-types/blog/hero.type.ts',
    })
    expect(plan.report.edited).toEqual(['components/shared/layout.tsx'])
    // Planning writes nothing.
    expect(existsSync(at('components/content-types'))).toBe(false)
    applyLayout(plan)

    const loaded = loadSchemaDirectory(dirs.schemaDir, { componentsDir: dirs.componentsDir })
    expect(loaded.problems).toEqual([])
    expect(loaded.set.dataTypes.find((d) => d.alias === 'stars')?.folder).toBe('Ratings')
    expect(loaded.set.forms?.map((f) => f.alias)).toEqual(['contact'])
    expect(loaded.set.workflows?.map((w) => w.alias)).toEqual(['signOff'])
    for (const old of [
      'components/pages',
      'components/blocks',
      'schema/data-types',
      'schema/forms',
    ])
      expect(existsSync(at(old))).toBe(false)

    const post = readFileSync(at('components/content-types/blog/post.type.ts'), 'utf8')
    expect(post).toContain("from '../seo.type.ts'")
    expect(post).toContain("from '../../data-types/Ratings/stars.type.ts'")
    expect(readFileSync(at('components/content-types/blog/post.tsx'), 'utf8')).toContain(
      "from '../../shared/layout.tsx'",
    )
    expect(readFileSync(at('components/shared/layout.tsx'), 'utf8')).toContain(
      "from '../content-types/blog/post.type.ts'",
    )
    const signOff = readFileSync(at('components/workflows/signOff.ts'), 'utf8')
    expect(signOff).toContain("from '../content-types/blog/post.type.ts'")
    expect(signOff).toContain("from '../../schema/user-groups/editors.ts'")
    expect(readFileSync(at('components/data-types/Ratings/stars.type.ts'), 'utf8')).not.toContain(
      'folder',
    )

    expect(planLayout(dirs).moves.size).toBe(0)
  })

  test('two files that would meet are refused, both named, and nothing is moved', () => {
    const { dirs, at } = oldSite()
    writeFileSync(at('components/blocks/blog/post.tsx'), 'export default () => null\n')
    expect(() => planLayout(dirs)).toThrow(ConversionError)
    expect(() => planLayout(dirs)).toThrow(
      'components/pages/blog/post.tsx and components/blocks/blog/post.tsx would both be components/content-types/blog/post.tsx',
    )
    expect(existsSync(at('components/pages/blog/post.type.ts'))).toBe(true)
  })

  test('the command says what it would do, then does it, and once is enough', () => {
    const { local, at } = oldSite()
    const dry = cli(local, ['upgrade', 'definitions', '--dry-run'])
    expect(dry.code, dry.out + dry.err).toBe(0)
    expect(dry.out).toContain(
      'components/pages/blog/post.type.ts -> components/content-types/blog/post.type.ts',
    )
    expect(existsSync(at('components/pages/blog/post.type.ts'))).toBe(true)

    const run = cli(local, ['upgrade', 'definitions'])
    expect(run.code, run.out + run.err).toBe(0)
    expect(existsSync(at('components/content-types/blog/post.type.ts'))).toBe(true)
    expect(existsSync(at('components/forms/contact.form.ts'))).toBe(true)

    const again = cli(local, ['upgrade', 'definitions'])
    expect(again.code, again.out + again.err).toBe(0)
    expect(again.out).toContain('Nothing to convert')
  }, 60_000)
})

describe('a workspace open across the move', () => {
  test('its copies move with the site, base and its own, so only its change is left', async () => {
    const { dirs } = oldSite()
    const db = await migratedDb()
    dbs.push(db)
    const workspace = await new WorkspaceRepository(db).open({
      name: 'Spring sale',
      ownerKey: crypto.randomUUID(),
      quiet: true,
    })
    const files = new WorkspaceFileRepository(db)
    await files.snapshot(
      workspace.id,
      new Map([
        ['components/pages/blog/post.type.ts', POST],
        ['components/shared/layout.tsx', LAYOUT],
        ['schema/data-types/stars.type.ts', STARS],
      ]),
    )
    await files.write(
      workspace.id,
      'components/pages/blog/post.type.ts',
      POST.replace("'Post'", "'Blog post'"),
    )
    // A form only the workspace has.
    await files.write(
      workspace.id,
      'schema/forms/signUp.ts',
      CONTACT.replaceAll('contact', 'signUp'),
    )

    const plan = planLayout(dirs)
    expect(await moveWorkspaceFiles(db, dirs, plan.moves)).toEqual(['Spring sale'])
    applyLayout(plan)

    const changes = await files.changes(workspace.id)
    expect(changes.map((c) => c.path)).toEqual([
      'components/content-types/blog/post.type.ts',
      'components/forms/signUp.form.ts',
    ])
    const post = changes[0]
    expect(post?.base).toBe(
      readFileSync(join(dirs.componentsDir, 'content-types/blog/post.type.ts'), 'utf8'),
    )
    expect(post?.now).toContain("name: 'Blog post'")
    expect(post?.now).toContain("from '../seo.type.ts'")
    const now = await files.files(workspace.id)
    expect([...now.keys()]).toContain('components/data-types/Ratings/stars.type.ts')
    expect(now.get('components/shared/layout.tsx')).toContain(
      "from '../content-types/blog/post.type.ts'",
    )
  })
})

describe('a database from before workspaces', () => {
  test('has none to move, and the files move', async () => {
    const { dirs, at } = oldSite()
    const db = await freshDb()
    dbs.push(db)
    const plan = planLayout(dirs)
    expect(await moveWorkspaceFiles(db, dirs, plan.moves)).toEqual([])
    applyLayout(plan)
    expect(existsSync(at('components/content-types/blog/post.type.ts'))).toBe(true)
  })
})

describe('what arrives in the old layout', () => {
  /** A format 10 bundle carrying these files, written to a folder, as 0.93 wrote one. */
  const bundleCarrying = (files: Array<{ path: string; text: string }>) => {
    const dir = mkdtempSync(join(process.cwd(), 'output', 'old-layout-bundle-'))
    made.push(dir)
    const empty: ContentSet = {
      manifest: {
        formatVersion: BUNDLE_FORMAT_VERSION,
        id: 'old-bundle',
        bundleType: 'site',
        createdAt: '2026-10-01T09:12:04.000Z',
        createdBy: 'test',
        integrity: '',
        snapshot: 'published',
        provenance: {
          siteName: 'Old',
          schemaVersion: '1.0.0',
          schemaRevision: '0',
          schemaHash: null,
        },
        selector: { roots: [], descendants: false, asGiven: [] },
        counts: {},
        dependencies: {
          carried: [],
          expected: [],
          schema: { contentTypes: [], components: [], languages: [] },
        },
        blobs: [],
      },
      nodes: [],
    }
    const written = writeBundle(empty, undefined, files, { bundleType: 'site' })
    for (const file of written) {
      mkdirSync(dirname(join(dir, file.path)), { recursive: true })
      writeFileSync(join(dir, file.path), file.bytes ?? (file.text as string))
    }
    return loadBundle(dir).problems.map((p) => p.message)
  }
  const oldLayout = (messages: string[]) =>
    messages.filter((m) => m.startsWith(OLD_LAYOUT_BUNDLE_MESSAGE))

  test('a bundle is refused, naming its files', () => {
    expect(bundleCarrying([{ path: 'components/pages/post.type.ts', text: POST }])).toContain(
      `${OLD_LAYOUT_BUNDLE_MESSAGE}: components/pages/post.type.ts`,
    )
  })

  test('a bundle made by 0.93 carrying none of the old folders is taken as it is', () => {
    expect(
      oldLayout(
        bundleCarrying([
          { path: 'schema/schema.ts', text: "export const version = '1.0.0'\n" },
          { path: 'components/content-types/post.tsx', text: 'export default () => null\n' },
        ]),
      ),
    ).toEqual([])
  })

  test('an extension is refused, naming its folders', () => {
    const dir = mkdtempSync(join(process.cwd(), 'output', 'old-layout-extension-'))
    made.push(dir)
    mkdirSync(join(dir, 'components', 'blocks'), { recursive: true })
    writeFileSync(join(dir, 'components', 'blocks', 'hero.type.ts'), HERO)
    expect(extensionPackageProblems(dir, { bundleType: 'extension' })).toContain(
      `${OLD_LAYOUT_BUNDLE_MESSAGE}: components/blocks/`,
    )
  })

  test('an extension of server code only, or with an old folder left empty, is taken', () => {
    const dir = mkdtempSync(join(process.cwd(), 'output', 'old-layout-extension-'))
    made.push(dir)
    writeFileSync(join(dir, 'index.ts'), 'export default {}\n')
    const problems = () =>
      extensionPackageProblems(dir, { bundleType: 'extension' }).filter((p) =>
        p.startsWith(OLD_LAYOUT_BUNDLE_MESSAGE),
      )
    expect(problems()).toEqual([])
    mkdirSync(join(dir, 'components', 'pages'), { recursive: true })
    expect(problems()).toEqual([])
  })
})
