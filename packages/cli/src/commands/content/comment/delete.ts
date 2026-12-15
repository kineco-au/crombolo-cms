import { Args } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { onComments } from '../../../support/comments.ts'
import { profileFlags } from '../../../support/remote.ts'
import { whereField } from '../../../support/site-flags.ts'

export default class ContentCommentDelete extends BaseCommand {
  static override summary = 'delete a comment, or a whole thread'
  static override description =
    'One of your comments, or a thread where only you wrote; an administrator deletes any.'
  static override examples = ['<%= config.bin %> content comment delete 3f2a…']
  static override args = {
    id: Args.string({ required: true, description: 'the comment or the thread, by its id' }),
  }
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'deleted', type: 'string' }],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentCommentDelete)
    return onComments(this, flags, async (ask) => {
      await ask('DELETE', `comments/${encodeURIComponent(args.id)}`)
      this.say(`  deleted ${args.id}`)
      return { deleted: args.id }
    })
  }
}
