/** A site whose types, words, media and code a replace has taken out, for undoing it (stories 1041, 1064). */

import { expect } from 'bun:test'
import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import {
  ContentTypeRepository,
  currentSchemaState,
  type Db,
  DocumentRepository,
  FolderRepository,
} from '@crombolo/data'
import { cli, localSite, withSiteDb } from './local-site.ts'
import type { Cleanup } from './one-language-sites.ts'
import { cliLive } from './published.ts'
import { schemaTs, writeFiles } from './schema-files.ts'

const itemsIn = async (db: Db, kind: 'document' | 'element') => {
  const { version, revision } = await currentSchemaState(db)
  return new DocumentRepository(db, { kind, nodeState: { version, revision } })
}

/** A whole site's file, of another site: one page, of a type of its own, and a media file where one is named. */
export async function otherSite(cleanup: Cleanup, version = '1.0.0', media?: string) {
  const other = localSite('types-back-other')
  cleanup.push(() => rmSync(other.dir, { recursive: true, force: true }))
  writeFiles(other.dir, {
    'schema/schema.ts': schemaTs(version),
    'components/content-types/article.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'
export const article = pageType({ name: 'Article', allowAtRoot: true, properties: { title: { type: textstring, name: 'Title' } } })
`,
    'components/content-types/article.tsx': 'export default () => <main />\n',
  })
  const synced = await cli(other, ['types', 'sync'])
  expect(synced.code, synced.err).toBe(0)
  await withSiteDb(other, async (db) => {
    const pages = await itemsIn(db, 'document')
    const type = await new ContentTypeRepository(db).byAlias('article')
    const { key } = await pages.create({
      key: crypto.randomUUID(),
      contentTypeKey: type?.key as string,
      parentKey: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Their front page' }],
    })
    await pages.publish(key, null)
  })
  if (media) {
    writeFiles(other.dir, { [media]: 'theirs' })
    const brought = await cliLive(other, ['media', 'import', join(other.dir, media)])
    expect(brought.code, brought.err).toBe(0)
  }
  const file = join(other.dir, 'site-file.tgz')
  const made = await cli(other, ['site', 'export', '--out', file])
  expect(made.code, made.err).toBe(0)
  const key = await cli(other, ['site', 'key', '-o', 'json'])
  expect(key.code, key.err).toBe(0)
  const said = JSON.parse(key.out)
  return { file, key: (said.data ?? said).publicKey as string }
}

/** A Library item in a folder, which a replace puts in the recycle bin with it. */
export async function shelved(db: Db) {
  const folder = crypto.randomUUID()
  await new FolderRepository(db, ObjectTypes.ElementContainer, ObjectTypes.Element).create({
    key: folder,
    name: 'Shelf',
    parentKey: null,
  })
  const type = await new ContentTypeRepository(db).byAlias('highlight')
  await (await itemsIn(db, 'element')).create({
    key: crypto.randomUUID(),
    contentTypeKey: type?.key as string,
    parentKey: folder,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Offer' }],
  })
}

export const filesOf = (dir: string) =>
  ['schema', 'components'].flatMap((folder) =>
    readdirSync(join(dir, folder), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
      .toSorted(),
  )

/** What the site has: its pages, media and Library, live or in the bin, its types and its files. */
export const siteOf = (way: { dir: string; inDb<T>(work: (db: Db) => Promise<T>): Promise<T> }) =>
  way.inDb(async (db) => {
    const nodes = await db.q
      .selectFrom('node as n')
      .leftJoin('content as c', 'c.node_id', 'n.id')
      .leftJoin('content_type as t', 't.node_id', 'c.content_type_id')
      .leftJoin('document as d', 'd.node_id', 'n.id')
      .select(['n.text', 'n.trashed', 'd.published', 't.alias', 't.retired_at'])
      .where('n.workspace_id', 'is', null)
      .where('n.node_object_type', 'in', [
        ObjectTypes.Document,
        ObjectTypes.Element,
        ObjectTypes.ElementContainer,
      ])
      .orderBy('n.text')
      .orderBy('n.id')
      .execute()
    const here = nodes.filter(({ trashed }) => !trashed)
    return {
      here: here.map(({ text, published }) => [text, Boolean(published)]),
      typeless: here.flatMap(({ text, alias, retired_at }) =>
        alias !== null && retired_at !== null ? [text] : [],
      ),
      types: (await new ContentTypeRepository(db).all()).map(({ alias }) => alias).toSorted(),
      files: filesOf(way.dir),
    }
  })
