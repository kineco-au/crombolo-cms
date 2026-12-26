import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { onComments, type Thread, threadFields, threadLines } from '../../support/comments.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** An answer to an item's rejection, or a question about one nobody has commented on (story 849). */
export default class WorkspaceComment extends BaseCommand {
  static override summary = 'comment on an item an approver rejected in a workspace'
  static override description =
    'Answers the thread of its rejection, or starts it where nobody has commented. Everyone in the thread and whoever rejected the item is told in their Inbox. Accepting the item resolves the thread. A page is commented on without being rejected by `content comment --workspace`.'
  static override examples = [
    '<%= config.bin %> workspace comment "Spring sale" "Our story" --text "Changed to 1987"',
    '<%= config.bin %> workspace comment "Spring sale" property-retired:article.subtitle --text "Why keep it?" --mention sam@example.com',
  ]
  static override args = {
    workspace: Args.string({ required: true, description: 'the workspace, by its name or key' }),
    item: Args.string({
      required: true,
      description:
        'the rejected item, by its name or key, or something it takes away, by its id or title',
    }),
  }
  static override flags = {
    ...profileFlags,
    text: Flags.string({ summary: 'what to say', required: true }),
    mention: Flags.string({
      summary: 'someone it is for, by @handle, e-mail, sign-in name or key',
      multiple: true,
      multipleNonGreedy: true,
    }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'thread', type: 'object', fields: threadFields }],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceComment)
    return onComments(
      this,
      flags,
      async (ask) => {
        const thread = await ask<Thread>(
          'POST',
          `comments/workspace?workspace=${encodeURIComponent(args.workspace)}`,
          { item: args.item, text: flags.text, mentions: flags.mention ?? [] },
        )
        for (const line of threadLines(thread, { named: true })) this.say(line)
        return { thread }
      },
      'workspace-comments',
    )
  }
}
