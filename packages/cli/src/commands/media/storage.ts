import { BaseCommand } from '../../base.ts'
import { sizeWords, withMediaLibrary } from '../../support/media-library.ts'
import { profileFlags } from '../../support/remote.ts'

/** What files kept for earlier versions of media take (story 846). */
export default class MediaStorageCommand extends BaseCommand {
  static override summary = 'how much the files of earlier media versions take'
  static override description =
    'A replaced file stays with its version. It goes when the version is deleted or cleaned up, or its item is deleted for good.'
  static override examples = [
    '<%= config.bin %> media storage',
    '<%= config.bin %> media storage --profile production -o json',
  ]
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override section = 'media' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      {
        name: 'earlier',
        type: 'object',
        description: 'files only earlier versions have',
        fields: [
          { name: 'files', type: 'integer' },
          { name: 'bytes', type: 'integer' },
        ],
      },
    ],
    errors: ['refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(MediaStorageCommand)
    return withMediaLibrary(
      flags,
      'media-history',
      async (site) => {
        const storage = await site.storage()
        const { files, bytes } = storage.earlier
        this.say(
          files === 0
            ? '  No files are kept for earlier versions.'
            : `  ${files} ${files === 1 ? 'file' : 'files'} kept for earlier versions, ${sizeWords(bytes)}`,
        )
        return storage
      },
      { reading: true },
    )
  }
}
