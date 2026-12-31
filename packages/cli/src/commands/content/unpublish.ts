import { BaseCommand } from '../../base.ts'
import { publishArgs, publishAsked, publishFlags, publishSpec } from '../../support/publish.ts'

export default class ContentUnpublish extends BaseCommand {
  static override summary =
    'take a page down with its workspace; --descendants for the branch below it'
  static override description = [
    'It is taken down once the workspace is published, now or at a time: `crombolo workspace publish`. `content bring-back` undoes it there. A page made there is deleted instead.',
    'A Library element is named `library:/…`.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content unpublish "/Home/Visit us" --workspace "Spring"',
  ]
  static override args = publishArgs
  static override flags = publishFlags
  static override access = 'site' as const
  static override section = ['site', 'library'] as const
  static override spec = publishSpec

  async run() {
    const { args, flags } = await this.parse(ContentUnpublish)
    const done = await publishAsked(this, false, args.page, flags)
    if (!done.changed) this.changedNothing = true
    return done
  }
}
