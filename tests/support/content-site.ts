/**
 * A site with what the content commands change (story 831): nestable pages with blocks, pages in
 * two languages, a block the Library offers and menus; and someone asking its operations.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import { operatorActor, userActor } from '@crombolo/content'
import {
  DocumentPermissions,
  ElementPermissions,
  MediaPermissions,
  ROOT_ACCESS,
} from '@crombolo/core'
import {
  type CromboloConfig,
  openNamed,
  type ServerOptions,
  siteDocumentOperations,
  siteElementOperations,
  siteMediaOperations,
  siteTriedOperations,
  siteUnopenedOperations,
} from '@crombolo/server'
import type { ContentAsked } from '@crombolo/server/content-commands'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup } from './harness.ts'
import { publishedAsMade } from './in-main.ts'
import { SCHEMA_TS, writeFiles } from './schema-files.ts'

const S = "from '@crombolo/crombolo/schema'"

export const CONTENT_SITE: Record<string, string> = {
  'components/content-types/highlight.type.ts': `import { blockType, textarea, textstring } ${S}
export const highlight = blockType({ name: 'Highlight', allowInLibrary: true, properties: { heading: { type: textstring, name: 'Heading' }, detail: { type: textarea, name: 'Detail' } } })
`,
  'components/content-types/look.type.ts': `import { blockType, textstring } ${S}
export const look = blockType({ name: 'Look', properties: { tone: { type: textstring, name: 'Tone' } } })
`,
  'components/data-types/pageBlocks.type.ts': `import { dataType } ${S}
import { highlight } from '../../components/content-types/highlight.type.ts'
import { look } from '../../components/content-types/look.type.ts'
export const pageBlocks = dataType({ name: 'Page blocks', editor: 'Umbraco.BlockList', blocks: [{ element: highlight, settings: look }] })
`,
  'components/content-types/contentPage.type.ts': `import { contentPicker, pageType, richtext, textstring, trueFalse } ${S}
import { pageBlocks } from '../../components/data-types/pageBlocks.type.ts'
export const contentPage = pageType({ name: 'Page', allowAtRoot: true, get allowChildren() { return [contentPage] }, properties: { title: { type: textstring, name: 'Title' }, body: { type: richtext, name: 'Body' }, related: { type: contentPicker, name: 'Related' }, featured: { type: trueFalse, name: 'Featured' }, blocks: { type: pageBlocks, name: 'Blocks' } } })
`,
  'components/content-types/contentPage.tsx': `export default ({ model }) => <main>{model.text('title')}</main>
`,
  'components/content-types/news.type.ts': `import { pageType, textstring } ${S}
export const news = pageType({ name: 'News page', allowAtRoot: true, variesByCulture: true, properties: { title: { type: textstring, name: 'Title', variesByCulture: true, mandatory: true }, summary: { type: textstring, name: 'Summary' } } })
`,
  'components/content-types/note.type.ts': `import { pageType } ${S}
export const note = pageType({ name: 'Note' })
`,
}

/** The site served in this process, on the database under test. */
export async function contentSite(
  config: Partial<CromboloConfig> = {},
  files: Record<string, string> = {},
  server: ServerOptions = {},
): Promise<{ h: Harness; root: string; close(): Promise<void> }> {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'content-site-'))
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, ...CONTENT_SITE, ...files })
  const h = await signedInServer({
    eachPublished: true,
    server,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      workspaces: true,
      ...config,
    },
  })
  return {
    h,
    root,
    async close() {
      await h.db.close().catch(() => {})
      rmSync(root, { recursive: true, force: true })
    },
  }
}

const EVERY_VERB = [
  ...Object.values(DocumentPermissions),
  ...Object.values(ElementPermissions),
  ...Object.values(MediaPermissions),
]

/** Someone in the groups' sections, who starts where `start` says. */
export function someone(
  given: {
    /** An account's, for what is recorded as theirs. */
    id?: string
    sections?: string[]
    start?: Partial<Principal['startNodes']>
    verbs?: string[]
    languages?: string[]
  } = {},
): Principal {
  const verbs = given.verbs ?? EVERY_VERB
  return {
    id: given.id ?? crypto.randomUUID(),
    userName: 'ada',
    name: 'Ada',
    email: 'ada@example.com',
    isAdmin: false,
    languageIsoCode: undefined,
    avatarUrls: [],
    allowedSections: given.sections ?? [
      'site',
      'pages',
      'media',
      'library',
      'settings',
      'translation',
    ],
    permissions: verbs,
    groupKeys: [],
    hasAccessToAllLanguages: given.languages === undefined,
    languages: given.languages ?? [],
    startNodes: {
      document: ROOT_ACCESS,
      media: ROOT_ACCESS,
      element: ROOT_ACCESS,
      ...given.start,
    },
    groups: [{ key: 'g', alias: 'g', defaults: verbs, granular: new Map(), properties: new Map() }],
  }
}

/** The key of a new account in a group. */
export async function accountOf({ h }: { h: Harness }, group: string, email: string) {
  await signInAsGroup(h, group, email)
  const row = await h.server.db.q
    .selectFrom('user_account')
    .select('key')
    .where('email', '=', email)
    .executeTakeFirstOrThrow()
  return String(row.key)
}

/** A request for a content operation on the site, from `person` or the command line itself. */
export function askedOf(
  { h }: { h: Harness },
  person: Principal | undefined,
  workspace?: string,
): ContentAsked {
  const { db, config } = h.server
  const actor = () => (person ? userActor(person, { source: 'cli' }) : operatorActor('test'))
  return {
    person,
    principal: person ?? someone(),
    actor,
    libraryActor: actor,
    ...(workspace === undefined ? {} : { workspace, opens: true }),
    withSite: (work) =>
      work({
        db,
        config,
        by: 'test',
        openWorkspace: (name) =>
          openNamed(db, config, name, { key: person?.id ?? crypto.randomUUID(), name: 'Ada' }),
        unopened: (name) => siteUnopenedOperations(db, config, name),
        tried: (workspace) => siteTriedOperations(db, config, workspace),
        documents: async (workspace) =>
          (await siteDocumentOperations(db, config, { workspace })).operations,
        media: (workspace) => siteMediaOperations(db, config, { workspace }),
        library: (workspace) => siteElementOperations(db, config, { workspace }),
      }),
  }
}

/** What the site has before a test, made by the content operations in a workspace that is then published. */
export async function madeBy<T>(
  site: { h: Harness },
  make: (asked: ContentAsked, workspace: string) => Promise<T>,
): Promise<T> {
  const name = `Set up ${crypto.randomUUID()}`
  const made = await make(askedOf(site, undefined, name), name)
  const { items } = await site.h.json<{ items: Array<{ key: string; name: string }> }>(
    `${BACKOFFICE}/crombolo/api/workspaces`,
  )
  const key = items.find((one) => one.name === name)?.key
  if (!key) throw new Error('The set-up changed nothing.')
  await publishedAsMade(site.h, key)
  return made
}
