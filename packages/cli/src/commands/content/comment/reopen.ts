import { Args } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { onComments, type Thread, threadFields, threadLines } from '../../../support/comments.ts'
import { profileFlags } from '../../../support/remote.ts'
import { whereField } from '../../../support/site-flags.ts'

export default class ContentCommentReopen extends BaseCommand {
  static override summary = 'open a resolved thread again'
  static override examples = ['<%= config.bin %> content comment reopen 3f2a…']
  static override args = {
    thread: Args.string({ required: true, description: 'the thread, by its id' }),
  }
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'thread', type: 'object', fields: threadFields }],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentCommentReopen)
    return onComments(this, flags, async (ask) => {
      const thread = await ask<Thread>(
        'POST',
        `comments/threads/${encodeURIComponent(args.thread)}/reopen`,
      )
      for (const line of threadLines(thread)) this.say(line)
      return { thread }
    })
  }
}
