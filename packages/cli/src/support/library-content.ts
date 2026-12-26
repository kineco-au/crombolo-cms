/**
 * The `content` commands on a Library path (story 361): what each does for an
 * element or a folder, through the Library operations. The page commands hand
 * over here when they are given `library:/…`.
 */
import { ObjectTypes } from '@crombolo/core'
import { type Db, NodeRepository, type NodeRow } from '@crombolo/data'
import {
  findElement,
  findLibraryItem,
  isFolder,
  refusedInLibrary,
  withLibrary,
} from '@crombolo/server/content-commands'
import { CliError } from '../errors.ts'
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

/** `content bring-back library:/…`: an element taken down, going live with its workspace again. */
export async function bringBackElement(
  io: Io,
  ref: string,
  cultures: readonly string[],
  workspace: string,
) {
  const asked = askedHere({ workspace })
  needSection(true)
  return withLibrary(asked, async (site) => {
    const element = await findElement(site, ref)
    const back = await site.items.bringBack(
      asked.actor(),
      element.doc.key,
      cultures.length > 0 ? [...cultures] : null,
    )
    if (!back.ok) throw refusedInLibrary(back)
    io.say(
      `  brought back ${element.path}${cultures.length > 0 ? ` in ${cultures.join(', ')}` : ''}`,
    )
    return { key: element.doc.key, name: nameOf(element.node), cultures: [...cultures] }
  })
}

/** `content publish|unpublish library:/…`: one element, now; a menu changes the site once published. */
export async function publishElement(
  io: Io,
  publishing: boolean,
  ref: string,
  flags: {
    descendants: boolean
    culture: string[]
    at?: string
    until?: string
    workspace?: string
  },
) {
  const asked = askedHere({ workspace: flags.workspace })
  if (flags.descendants)
    throw new CliError('usage', 'A Library element has nothing below it: leave out --descendants.')
  if (flags.at !== undefined || flags.until !== undefined)
    throw new CliError(
      'usage',
      `A Library element is ${publishing ? 'published' : 'unpublished'} now from here: leave out --at and --until.`,
      { hint: "Its Publish dialog in the back office's Library schedules it." },
    )
  needSection(true)
  return withLibrary(asked, async (site) => {
    const element = await findLibraryItem(site, ref)
    if (element.folder)
      throw new CliError(
        'refused',
        `${element.path} is a folder: ${publishing ? 'publish' : 'unpublish'} the elements in it.`,
      )
    const cultures = flags.culture.length > 0 ? flags.culture : null
    const result = publishing
      ? await site.items.publish(asked.actor(), element.doc.key, cultures)
      : await site.items.unpublish(asked.actor(), element.doc.key, cultures)
    if (!result.ok) throw refusedInLibrary(result)
    const name = nameOf(element.node)
    io.say(
      `  ${publishing ? 'published' : 'unpublished'} ${element.path}${cultures ? ` in ${cultures.join(', ')}` : ''}`,
    )
    return {
      pages: [{ key: element.doc.key, name, changed: true }],
      scheduled: false,
      cultures: flags.culture,
    }
  })
}

/** The Library place `find --under` or `--parent` names, by key; undefined for the top. */
export async function libraryScope(site: { db: Db }, ref: string | undefined) {
  if (ref === undefined || isLibraryTop(ref)) return undefined
  const node = await resolveLibrary(site.db, ref)
  return node?.key
}
