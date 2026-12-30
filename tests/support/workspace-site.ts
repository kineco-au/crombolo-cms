/** A site with a page and a Library item to change in workspaces, and people held to part of it. */
import { afterEach, expect } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  DocumentPermissions as D,
  ElementPermissions as E,
  MediaPermissions as M,
  SYSTEM_MEDIA_TYPE_KEYS,
  typeTemplateKey,
} from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './harness.ts'
import { inMain } from './in-main.ts'
import { SCHEMA_TS, writeFiles } from './schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
/** Closes and removes what a test opened: called once at the top of a test file. */
export const closeSites = () =>
  afterEach(async () => {
    while (open.length > 0)
      await open
        .pop()
        ?.db.close()
        .catch(() => {})
    while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
  })

export const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
export const KINDS = ['document', 'element', 'media', 'document-blueprint'] as const
export type Kind = (typeof KINDS)[number]
const START: Record<Kind, string> = {
  document: 'document',
  element: 'element',
  media: 'media',
  'document-blueprint': 'documentBlueprint',
}

const PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { body: { type: textstring, name: 'Body' } },
})
`
const PROMO = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const promo = blockType({
  name: 'Promo',
  allowInLibrary: true,
  properties: { body: { type: textstring, name: 'Body' } },
})
`

export async function workspaceSite(
  files: Record<string, string> = {},
  /** Its database in a file of its folder, for a command to open too. */
  { onDisk = false }: { onDisk?: boolean } = {},
) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-site-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'components/content-types/promo.type.ts': PROMO,
    ...files,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      ...(onDisk ? { sqliteFile: join(root, 'site.sqlite') } : {}),
      schemaWritable: true,
      workspaces: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
      },
    },
  })
  open.push(h)
  const types = new ContentTypeRepository(h.server.db)
  const page = (await types.byAlias('contentPage'))?.key as string
  const promo = (await types.byAlias('promo'))?.key as string
  const send = (who: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const status = async (...asked: Parameters<typeof send>) => (await send(...asked)).status
  const body = (kind: Kind, name: string, parent: string | null) => ({
    ...(kind === 'media'
      ? { mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder } }
      : { documentType: { id: kind === 'element' ? promo : page } }),
    ...(kind === 'document' ? { template: { id: typeTemplateKey(page) } } : {}),
    parent: parent ? { id: parent } : null,
    values: [],
    variants: [{ culture: null, segment: null, name }],
  })
  const make = async (
    kind: Kind,
    name: string,
    parent: string | null,
    workspace?: string,
    id?: string,
  ): Promise<string> => {
    if (!workspace) return inMain(h, (main) => make(kind, name, parent, main.workspace, id))
    const made = await send(
      h,
      'POST',
      `${V1}/${kind}`,
      { ...body(kind, name, parent), ...(id ? { id } : {}) },
      workspace,
    )
    expect(made.status, `${kind} ${name}: ${await made.clone().text()}`).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  /** Something of the kind's to start at: a folder, or for pages and media an item. */
  const folder = async (kind: Kind, name: string) => {
    if (kind === 'document' || kind === 'media') return make(kind, name, null)
    const made = await h.post(`${V1}/${kind}/folder`, { name, parent: null })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  const workspace = async (name: string) =>
    ((await (await send(h, 'POST', WORKSPACES, { name })).json()) as { key: string }).key
  /** Someone with every permission but for what `group` says, in the workspaces named. */
  const person = async (
    alias: string,
    workspaces: readonly string[],
    group: Record<string, unknown> = {},
  ) => {
    const made = await h.post(`${V1}/user-group`, {
      name: alias,
      alias,
      sections: [
        'Umb.Section.Content',
        'Crombolo.Section.Pages',
        'Umb.Section.Media',
        'Umb.Section.Library',
      ],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: true,
      documentStartNode: null,
      mediaRootAccess: true,
      mediaStartNode: null,
      elementRootAccess: true,
      elementStartNode: null,
      documentBlueprintRootAccess: true,
      documentBlueprintStartNode: null,
      fallbackPermissions: [...Object.values(D), ...Object.values(E), ...Object.values(M)],
      permissions: [],
      ...group,
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const who = await signInAsGroup(h, alias)
    open.push(who)
    for (const key of workspaces)
      expect(
        await status(h, 'POST', `${WORKSPACES}/${key}/members`, { email: `${alias}@example.com` }),
      ).toBe(200)
    return who
  }
  const startingAt = (kind: Kind, id: string) => ({
    [`${START[kind]}RootAccess`]: false,
    [`${START[kind]}StartNode`]: { id },
  })
  const nameOf = async (kind: Kind, key: string, where?: string) => {
    const read = await send(h, 'GET', `${V1}/${kind}/${key}`, undefined, where)
    return read.status === 200
      ? ((await read.json()) as { variants: Array<{ name: string }> }).variants[0]?.name
      : read.status
  }
  const typeKey = async (alias: string) => (await types.byAlias(alias))?.key as string
  return { h, typeKey, send, status, body, make, folder, workspace, person, startingAt, nameOf }
}
