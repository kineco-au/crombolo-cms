import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { onComments, type Thread, threadFields, threadLines } from '../../../support/comments.ts'
import { profileFlags } from '../../../support/remote.ts'
import { whereField } from '../../../support/site-flags.ts'

export default class ContentCommentEdit extends BaseCommand {
  static override summary = 'change what one of your comments says'
  static override examples = [
    '<%= config.bin %> content comment edit 3f2a… --text "Shorter, please"',
  ]
  static override args = {
    comment: Args.string({ required: true, description: 'the comment, by its id' }),
  }
  static override flags = {
    ...profileFlags,
    text: Flags.string({ summary: 'what it says now', required: true }),
    mention: Flags.string({
      summary:
        'everyone it mentions now, by @handle, e-mail, sign-in name or key; left out, as before',
      multiple: true,
      multipleNonGreedy: true,
    }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'thread', type: 'object', fields: threadFields }],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentCommentEdit)
    return onComments(this, flags, async (ask) => {
      const thread = await ask<Thread>('PUT', `comments/${encodeURIComponent(args.comment)}`, {
        text: flags.text,
        ...(flags.mention ? { mentions: flags.mention } : {}),
      })
      for (const line of threadLines(thread)) this.say(line)
      return { thread }
    })
  }
}
