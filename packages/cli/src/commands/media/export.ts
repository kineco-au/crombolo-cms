import { resolve } from 'node:path'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { here } from '../../support/describe.ts'
import { exportInto, withMediaExport } from '../../support/media-export.ts'
import { cultureFlag } from '../../support/media-library.ts'
import { profileFlags } from '../../support/remote.ts'

/** The media library, or a folder of it, back out as files in folders. */
export default class MediaExport extends BaseCommand {
  static override summary = 'write media files back out as a folder tree'
  static override description = [
    'An item in several languages has a file for each: `hero.jpg` for the default, and `hero.de-DE.jpg` beside it, which `media import` reads back. --culture writes that language alone, and leaves out what is not in it.',
    'Run it again after a stop: a file already there with the same bytes is left, and one whose bytes differ is written again. Two names a disk would take for one are kept apart, the second as `name-2`.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> media export /Gallery --out ./gallery',
    '<%= config.bin %> media export /Gallery --culture de-DE --out ./gallery-de',
    '<%= config.bin %> media export /Gallery --out ./gallery --profile production',
  ]
  static override args = {
    folder: Args.string({
      description: 'a media folder, as a path or uuid; everything when not given',
    }),
  }
  static override flags = {
    out: Flags.string({ summary: 'the folder to write into', helpValue: '<dir>', required: true }),
    culture: cultureFlag('only the files in this language'),
    ...profileFlags,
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
        name: 'skipped',
        type: 'integer',
        description: 'files already there with the same bytes',
      },
      {
        name: 'missing',
        type: 'array',
        items: { type: 'string' },
        description: 'items whose file is not in the store',
      },
    ],
    errors: ['not_found', 'io', 'refused', 'auth', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(MediaExport)
    const out = resolve(flags.out)
    const { files, bytes, skipped, missing } = await withMediaExport(flags, (site) =>
      exportInto(site, out, { folder: args.folder, culture: flags.culture }),
    )
    this.say(
      `  wrote    ${files} file(s) to ${here(out)}${skipped > 0 ? `, ${skipped} already there` : ''}`,
    )
    for (const name of missing)
      this.warning(`  missing  ${name}: its file is not in the media store`)
    return { out: here(out), files, bytes, skipped, missing }
  }
}
