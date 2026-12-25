import { mkdirSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { mediaFiles } from '@crombolo/core'
import type { NodeRow } from '@crombolo/data'
import { bootstrapDatabase, languageFileName, safeFileName } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { here } from '../../support/describe.ts'
import { cultureFlag, languageOf } from '../../support/media-library.ts'
import { childrenByName, mediaParent, openMedia } from '../../support/media-tree.ts'
import { siteConfig } from '../../support/site.ts'

/** The media library, or a folder of it, back out as files in folders. */
export default class MediaExport extends BaseCommand {
  static override summary = 'write media files back out as a folder tree'
  static override description =
    'An item in several languages has a file for each: `hero.jpg` for the default, and `hero.de-DE.jpg` beside it, which `media import` reads back. --culture writes that language alone, and leaves out what is not in it.'
  static override examples = [
    '<%= config.bin %> media export /Gallery --out ./gallery',
    '<%= config.bin %> media export /Gallery --culture de-DE --out ./gallery-de',
  ]
  static override args = {
    folder: Args.string({
      description: 'a media folder, as a path or uuid; everything when not given',
    }),
  }
  static override flags = {
    out: Flags.string({ summary: 'the folder to write into', helpValue: '<dir>', required: true }),
    culture: cultureFlag('only the files in this language'),
  }
  static override access = 'site' as const
  static override section = 'media' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'bounded',
    outputFields: [
      { name: 'out', type: 'string' },
      { name: 'files', type: 'integer' },
      { name: 'bytes', type: 'integer' },
      {
        name: 'missing',
        type: 'array',
        items: { type: 'string' },
        description: 'items whose file is not in the store',
      },
    ],
    errors: ['not_found'],
  } as const

  async run() {
    const { args, flags } = await this.parse(MediaExport)
    const config = await siteConfig()
    const { db } = await bootstrapDatabase(config)
    try {
      const tree = await openMedia(db, config)
      const culture = await languageOf(db, flags.culture)
      const start = await mediaParent(db, args.folder)
      const out = resolve(flags.out)
      let count = 0
      let bytes = 0
      const missing: string[] = []

      const write = async (node: NodeRow, dir: string) => {
        const media = await tree.repo.byKey(node.key)
        const files = (media ? mediaFiles(media.values) : []).filter(
          (f) => f.culture === null || media?.languages?.names[f.culture],
        )
        const name = node.text ?? node.key
        if (files.length === 0) {
          // A folder, or an item with nothing uploaded: its children follow.
          const children = await childrenByName(tree, node)
          if (children.size === 0 && media) return
          const into = join(dir, safeFileName(name))
          for (const child of children.values()) await write(child, into)
          return
        }
        const main = media?.languages?.default ?? null
        const plain = files.some((f) => f.culture === main) ? main : undefined
        for (const { culture: iso, src } of files) {
          if (culture && iso !== null && iso !== culture) continue
          const extension = extname(src)
          const whole =
            extname(name).toLowerCase() === extension.toLowerCase() ? name : `${name}${extension}`
          const own = iso !== null && iso !== plain && !culture
          const plainName = safeFileName(whole)
          const fileName = own
            ? languageFileName(extname(name) ? safeFileName(name) : plainName, iso, extension)
            : plainName
          const stored = await tree.files.open(src)
          if (!stored) {
            missing.push(own ? `${name} (${iso})` : name)
            continue
          }
          const content = await stored.bytes()
          mkdirSync(dir, { recursive: true })
          writeFileSync(join(dir, fileName), content)
          count += 1
          bytes += content.length
        }
      }

      if (start) await write(start, out)
      else for (const child of (await childrenByName(tree, null)).values()) await write(child, out)
      mkdirSync(out, { recursive: true })
      this.say(`  wrote    ${count} file(s) to ${here(out)}`)
      for (const name of missing)
        this.warning(`  missing  ${name}: its file is not in the media store`)
      return { out: here(out), files: count, bytes, missing }
    } finally {
      await db.close()
    }
  }
}
