import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { exportContentFiles } from '../../support/content-files.ts'
import { many } from '../../support/flags.ts'

/** The site's content as the files `site apply` reads back (story 306; was `bundle export --source`). */
export default class ContentExport extends BaseCommand {
  static override summary = "write this site's content as content files, to edit and apply again"
  static override description =
    'The pages named by --root and those below them into content/pages, or with --all every page, Library element and media item with its file. Values are written as a person would write them: rich text as { html }, pickers and links as paths, blocks as tables. A page keeps its key in its file, so applying the files again names the same pages. A page that is live is written as it is live, and edits not yet published are left out and named. A file of a page, Library element or media item that has moved or is gone is removed, and one that names nothing on the site is left and named. With --root, only the files below the pages named are looked at. Signed in, it writes only the pages you may open, and --all needs you to be able to open them all.'
  static override examples = [
    '<%= config.bin %> content export --root /blog',
    '<%= config.bin %> content export --all',
  ]
  static override flags = {
    root: many('a subtree to write; repeatable', '<path|uuid>'),
    all: Flags.boolean({ summary: 'every page, Library element and media item, with its file' }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'written', type: 'array', items: { type: 'string' } },
      { name: 'leftOut', type: 'array', items: { type: 'string' } },
      {
        name: 'unsaid',
        type: 'array',
        items: { type: 'object' },
        description: 'what a content file can’t say of its item: `file`, and `what` in words',
      },
      {
        name: 'withheld',
        type: 'integer',
        description:
          'how many pages were left out as ones you may not open, not counting those below',
      },
      {
        name: 'removed',
        type: 'array',
        items: { type: 'string' },
        description: 'the content files taken away, as what they were of has moved or is gone',
      },
      {
        name: 'left',
        type: 'array',
        items: { type: 'object' },
        description: 'the files it found and left: `file`, and `why` in words',
      },
    ],
    errors: ['usage', 'not_found', 'refused', 'auth'],
  } as const

  async run() {
    const { flags } = await this.parse(ContentExport)
    return exportContentFiles(this, flags.root, flags.all)
  }
}
