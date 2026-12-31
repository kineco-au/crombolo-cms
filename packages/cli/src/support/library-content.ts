/**
 * The `content` commands on a Library path (story 361): what each does for an
 * element or a folder, through the Library operations. The page commands hand
 * over here when they are given `library:/…`.
 */
import { ObjectTypes } from '@crombolo/core'
import { type Db, NodeRepository, type NodeRow } from '@crombolo/data'
import { shownFor } from '@crombolo/server'
import {
  findLibraryItem,
  isFolder,
  type LibrarySite,
  withLibrary,
} from '@crombolo/server/content-commands'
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
export async function showLibraryItem(io: Io, ref: string, workspace?: string) {
  const asked = askedHere(workspace === undefined ? {} : { workspace })
  needSection(true)
  needLibraryVerb('read')
  const show = async (site: LibrarySite) => {
    const found = await findLibraryItem(site, ref)
    if (found.folder) {
      const nodes = new NodeRepository(site.db, { workspace: site.workspace?.id })
      const inside = await nodes.childrenOf(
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
      const editor = found.editors.get(v.alias)?.editor ?? ''
      values.push({
        ...shownFor(v),
        value: await site.reader.shorthand(editor, v.value),
      })
    }
    io.say(`${found.path}  (${type.name}, ${type.alias})`)
    io.say(`  key      ${doc.key}`)
    if (site.place.name !== null) io.say(`  in       the workspace "${site.place.name}"`)
    for (const variant of doc.variants)
      io.say(
        `  ${variant.culture ? `${variant.culture.padEnd(8)} ` : ''}"${variant.name}", ${STATES[variant.state] ?? variant.state}`,
      )
    sayValues(io, values)
    return {
      key: doc.key,
      path: found.path,
      type: type.alias,
      workspace: site.place.name,
      folder: false,
      variants: doc.variants.map((v) => ({ culture: v.culture, name: v.name, state: v.state })),
      values,
    }
  }
  return withLibrary(asked, show, { reading: true })
}

/** The Library place `find --under` or `--parent` names, by key; undefined for the top. */
export async function libraryScope(site: { db: Db }, ref: string | undefined, workspace?: number) {
  if (ref === undefined || isLibraryTop(ref)) return undefined
  const node = await resolveLibrary(site.db, ref, workspace)
  return node?.key
}
