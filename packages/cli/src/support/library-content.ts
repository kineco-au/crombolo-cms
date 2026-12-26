/**
 * The `content` commands on a Library path (story 361): what each does for an
 * element or a folder, through the Library operations. The page commands hand
 * over here when they are given `library:/…`.
 */
import { ObjectTypes } from '@crombolo/core'
import { type Db, NodeRepository, type NodeRow } from '@crombolo/data'
import { findLibraryItem, isFolder, withLibrary } from '@crombolo/server/content-commands'
import { askedHere } from './asked.ts'
import { isLibraryTop, needLibraryVerb, needSection, resolveLibrary } from './library.ts'
import { sayValues } from './pages.ts'
import type { Io } from './site.ts'

const nameOf = (node: NodeRow | null) => node?.text ?? node?.key ?? ''

const STATES: Record<string, string> = {
  Draft: 'a draft',
  Published: 'published',
  PublishedPendingChanges: 'published, with changes not published yet',
  NotCreated: 'not made in this language',
}

/** `content show library:/…`: an element as a page is shown, or what a folder holds. */
export async function showLibraryItem(io: Io, ref: string) {
  const asked = askedHere()
  needSection(true)
  needLibraryVerb('read')
  return withLibrary(asked, async (site) => {
    const found = await findLibraryItem(site, ref)
    if (found.folder) {
      const inside = await new NodeRepository(site.db).childrenOf(
        found.node.id,
        [ObjectTypes.ElementContainer, ObjectTypes.Element],
        0,
        Number.MAX_SAFE_INTEGER,
      )
      const items = inside.items.map((node) => ({
        key: node.key,
        name: nameOf(node),
        folder: isFolder(node),
      }))
      io.say(`${found.path}  (a Library folder)`)
      io.say(`  key      ${found.node.key}`)
      for (const item of items) io.say(`  ${item.folder ? 'folder ' : '       '} ${item.name}`)
      if (items.length === 0) io.say('  Nothing is in it.')
      return { key: found.node.key, path: found.path, folder: true, items }
    }
    const { doc, type } = found
    const values = []
    for (const v of doc.values) {
      if (v.segment !== null) continue
      const editor = found.editors.get(v.alias)?.editor ?? ''
      values.push({
        property: v.alias,
        culture: v.culture,
        value: await site.reader.shorthand(editor, v.value),
      })
    }
    io.say(`${found.path}  (${type.name}, ${type.alias})`)
    io.say(`  key      ${doc.key}`)
    for (const variant of doc.variants)
      io.say(
        `  ${variant.culture ? `${variant.culture.padEnd(8)} ` : ''}"${variant.name}", ${STATES[variant.state] ?? variant.state}`,
      )
    sayValues(io, values)
    return {
      key: doc.key,
      path: found.path,
      type: type.alias,
      folder: false,
      variants: doc.variants.map((v) => ({ culture: v.culture, name: v.name, state: v.state })),
      values,
    }
  })
}

/** The Library place `find --under` or `--parent` names, by key; undefined for the top. */
export async function libraryScope(site: { db: Db }, ref: string | undefined) {
  if (ref === undefined || isLibraryTop(ref)) return undefined
  const node = await resolveLibrary(site.db, ref)
  return node?.key
}
