import { BaseCommand } from '../../base.ts'
import { publishArgs, publishAsked, publishFlags, publishSpec } from '../../support/publish.ts'

export default class ContentPublish extends BaseCommand {
  static override summary =
    'make a page go live with its workspace; --descendants for the branch below it'
  static override description = [
    'A page that is down goes live once the workspace is published, as `content bring-back` has it. One that is live already, or was made in the workspace, goes live with it as it is, so nothing is changed and it says which.',
    '`crombolo workspace publish` publishes the workspace, now or at a time.',
    'A Library element is named `library:/…`.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content publish "/Home/Visit us" --workspace "Spring"',
    '<%= config.bin %> content publish library:/Menus/Main --workspace "Spring"',
  ]
  static override args = publishArgs
  static override flags = publishFlags
  static override access = 'site' as const
  static override section = ['site', 'library'] as const
  static override spec = publishSpec

  async run() {
    const { args, flags } = await this.parse(ContentPublish)
    const done = await publishAsked(this, true, args.page, flags)
    if (!done.changed) this.changedNothing = true
    return done
  }
}
