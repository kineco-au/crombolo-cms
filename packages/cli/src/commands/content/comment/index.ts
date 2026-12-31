import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { CliError } from '../../../errors.ts'
import { onComments, type Thread, threadFields, threadLines } from '../../../support/comments.ts'
import { profileFlags } from '../../../support/remote.ts'
import { whereField } from '../../../support/site-flags.ts'

/** A comment on a page, or an answer to one (story 583). */
export default class ContentComment extends BaseCommand {
  static override summary = 'comment on a page or one of its properties, or answer a thread'
  static override description =
    'Starts a thread on the page, or on --property; --reply answers one instead, by the id `content comments` lists. --mention puts it in someone’s Inbox.'
  static override examples = [
    '<%= config.bin %> content comment /Home --text "Ready for a look"',
    '<%= config.bin %> content comment /Home --property title --culture en-US --text "Shorter?" --mention sam@example.com',
    '<%= config.bin %> content comment --reply 3f2a… --text "Done"',
  ]
  static override args = {
    page: Args.string({ description: 'the page: a path or a uuid; left out with --reply' }),
  }
  static override flags = {
    ...profileFlags,
    workspace: Flags.string({ summary: 'the workspace to say it in, by name or key' }),
    text: Flags.string({ summary: 'what to say', required: true }),
    property: Flags.string({ summary: 'the property it is about, by its alias' }),
    culture: Flags.string({ summary: 'the language, for a property with a value in each' }),
    mention: Flags.string({
      summary: 'someone it is for, by @handle, e-mail, sign-in name or key',
      multiple: true,
      multipleNonGreedy: true,
    }),
    reply: Flags.string({
      summary: 'the thread it answers',
      exclusive: ['property', 'culture', 'workspace'],
    }),
  }
  static override workspaceUse = 'asks' as const
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'thread', type: 'object', fields: threadFields }],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentComment)
    if (Boolean(args.page) === Boolean(flags.reply))
      throw new CliError('usage', 'Name a page to comment on, or a thread to answer with --reply.')
    // A thread answered is where it is.
    if (flags.reply === undefined) await this.readIn(flags)
    const said = { text: flags.text, mentions: flags.mention ?? [] }
    return onComments(this, flags, async (ask) => {
      const thread = flags.reply
        ? await ask<Thread>(
            'POST',
            `comments/threads/${encodeURIComponent(flags.reply)}/reply`,
            said,
          )
        : await ask<Thread>('POST', 'comments', {
            ...said,
            page: args.page,
            ...(flags.property ? { property: flags.property } : {}),
            ...(flags.culture ? { culture: flags.culture } : {}),
          })
      for (const line of threadLines(thread)) this.say(line)
      return { thread }
    })
  }
}
