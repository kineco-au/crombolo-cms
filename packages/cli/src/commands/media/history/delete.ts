import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { dryRun } from '../../../support/flags.ts'
import { kindFlags } from '../../../support/kinds.ts'
import { pickMediaVersion, withMediaLibrary } from '../../../support/media-library.ts'
import { confirm } from '../../../support/prompt.ts'
import { profileFlags } from '../../../support/remote.ts'
import { describeVersion } from '../../../support/undo.ts'

const nameOf = (src: string) => decodeURIComponent(src.split('/').at(-1) ?? src)
const { workspace: _, ...mainFlags } = kindFlags

/** One earlier version of a media item deleted for good (story 846). */
export default class MediaHistoryDelete extends BaseCommand {
  static override summary = 'delete one earlier version of a media item for good, with its file'
  static override description = [
    'For someone who may delete the item. Its file goes too, unless another version, language, item or workspace has it. The current version stays, and so does one an open workspace started from.',
    'Asks first, unless --yes; --dry-run says what would go.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> media history delete /Gallery/hero.jpg 1040',
    '<%= config.bin %> media history delete /Gallery/hero.jpg previous --yes --profile production',
  ]
  static override args = {
    item: Args.string({ required: true, description: 'the media item: a path or a uuid' }),
    version: Args.string({ required: true, description: 'the version: its key, or `previous`' }),
  }
  static override flags = {
    yes: Flags.boolean({ summary: "don't ask" }),
    'dry-run': dryRun,
    ...profileFlags,
    ...mainFlags,
  }
  static override access = 'site' as const
  static override section = 'media' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      { name: 'key', type: 'string' },
      { name: 'name', type: 'string' },
      { name: 'version', type: 'string' },
      {
        name: 'files',
        type: 'array',
        description: 'the addresses of the files that go with it',
        items: { type: 'string' },
      },
      { name: 'changed', type: 'boolean' },
    ],
    errors: ['confirmation_required', 'not_found', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(MediaHistoryDelete)
    return withMediaLibrary(flags, 'media-history', async (site) => {
      const history = await site.history(args.item)
      const { key, name } = history.page
      const version = pickMediaVersion(history, args.version)
      if (version.draft) this.fail('refused', 'This is the current version, so it stays.')
      const going = (await site.versionFiles(key, version.id)).flatMap((f) =>
        f.goes ? [f.src] : [],
      )
      const said = `version ${version.id} of ${name} (${describeVersion(version)})${going.length > 0 ? ` and ${going.map(nameOf).join(', ')}` : ''}`
      if (flags['dry-run']) {
        this.changedNothing = true
        this.say(`  would delete ${said}`)
        return { key, name, version: version.id, files: going, changed: false }
      }
      if (!flags.yes) await confirm(`  Delete ${said}, for good? [y/N]`, { bypass: '--yes' })
      const files = await site.deleteVersion(key, version.id)
      this.say(`  deleted ${said}`)
      return { key, name, version: version.id, files, changed: true }
    })
  }
}
