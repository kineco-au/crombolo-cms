/**
 * Writing a site's content out as the files `site apply` reads back (stories
 * 163, 164, 167): pages to content/pages, and with --all every Library element
 * and media item too, in the shorthand a person writes.
 */

import { hasSection } from '@crombolo/api-management/domain'
import { ObjectTypes } from '@crombolo/core'
import { NodeRepository } from '@crombolo/data'
import { definitionPlaces } from '@crombolo/schema'
import { bootstrapDatabase, exportSeed, MediaFileStore, mediaStoreFor } from '@crombolo/server'
import { holdsSectionOf, reachOf } from '@crombolo/server/content-commands'
import { CliError } from '../errors.ts'
import { signedInPerson } from './acting.ts'
import { needSection } from './library.ts'
import { type Io, siteConfig } from './site.ts'
import { resolveItem } from './tree.ts'
import { loadTypes } from './types.ts'

/** Refused where whoever is signed in may not open the whole of what --all writes. */
function needEverything(): void {
  const person = signedInPerson()
  if (!person) return
  const { document, media, element } = person.startNodes
  const everywhere = document.root && media.root && (element?.root ?? true)
  const sections =
    holdsSectionOf(person, false) && holdsSectionOf(person, true) && hasSection(person, 'media')
  if (!everywhere || !sections)
    throw new CliError(
      'refused',
      '--all writes every page, Library element and media item, and you may not open all of them.',
      { hint: 'Name the pages to write with --root.' },
    )
}

export async function exportContentFiles(
  io: Io,
  refs: readonly string[],
  all: boolean,
): Promise<{
  written: string[]
  leftOut: string[]
  unsaid: Array<{ file: string; what: string[] }>
  withheld: number
  removed: string[]
  left: Array<{ file: string; why: string }>
}> {
  if (refs.length === 0 && !all)
    throw new CliError('usage', 'Name the pages to write with --root, or pass --all.')
  needSection(false)
  if (all) needEverything()
  const config = await siteConfig()
  const { db } = await bootstrapDatabase(config)
  try {
    const pages = []
    if (all)
      pages.push(
        ...(
          await new NodeRepository(db).children(
            -1,
            ObjectTypes.Document,
            0,
            Number.MAX_SAFE_INTEGER,
          )
        ).items,
      )
    else
      for (const ref of refs) {
        pages.push(await resolveItem(db, 'content', ref))
      }
    // A site whose types are in TypeScript has its content written that way too (story 504).
    const loaded = loadTypes(config)
    const typescript =
      loaded.definitions.size > 0
        ? definitionPlaces(loaded, {
            schemaDir: config.schemaDir,
            componentsDir: config.componentsDir,
          })
        : undefined
    const result = await exportSeed(db, config.siteDir, {
      ...(typescript ? { typescript } : {}),
      pages,
      everyPage: all,
      opens: reachOf(db, signedInPerson()).holds,
      library: all,
      media: all,
      files: all ? new MediaFileStore(await mediaStoreFor(config)) : undefined,
    })
    for (const file of result.written) io.say(`  wrote    ${file}`)
    for (const file of result.removed) io.say(`  removed  ${file}`)
    for (const { file, why } of result.left) io.say(`  left     ${file}: ${why}`)
    for (const file of result.leftOut) io.say(`  left out the edits not yet published of ${file}`)
    for (const { file, what } of result.unsaid) io.say(`  not in ${file}: ${what.join(', ')}`)
    if (result.withheld > 0)
      io.say(`  left out ${result.withheld} page(s) you may not open, and any below them`)
    return result
  } finally {
    await db.close()
  }
}
