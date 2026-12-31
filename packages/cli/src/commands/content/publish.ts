import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { publishedField, toMainFlags } from '../../support/merge-at-once.ts'
import { publishArgs, publishAsked, publishFlags, publishSpec } from '../../support/publish.ts'

export default class ContentPublish extends BaseCommand {
  static override summary = 'take a page live; --descendants for the branch below it'
  static override description = [
    '--culture per culture.',
    'In a workspace nothing is published: its pages go live when it is, and `content bring-back` brings back one taken down. A page has no time of its own: `workspace publish --at` schedules the whole of a workspace.',
    'A Library element, named `library:/…`, is published now. A menu reaches templates and the Delivery API only once it is published.',
    '--to-main, where Main takes changes only from a workspace, publishes it in a workspace named after the page and publishes that at once; refused, writing nothing, where a workflow covers it or you may not publish it.',
  ].join('\n\n')
  static override examples = ['<%= config.bin %> content publish "/Home/Visit us"']
  static override args = publishArgs
  static override flags = {
    ...publishFlags,
    ...toMainFlags,
    'dry-run': Flags.boolean({
      summary: 'say what it would do, changing nothing',
      exclusive: ['workspace'],
    }),
  }
  static override access = 'site' as const
  static override section = ['site', 'library'] as const
  static override spec = {
    ...publishSpec,
    outputFields: [...publishSpec.outputFields, publishedField],
  }

  async run() {
    const { args, flags } = await this.parse(ContentPublish)
    return publishAsked(this, true, args.page, flags)
  }
}
