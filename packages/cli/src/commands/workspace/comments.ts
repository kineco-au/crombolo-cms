import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  type Item,
  itemFields,
  onComments,
  type Thread,
  threadFields,
  threadLines,
} from '../../support/comments.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** What is said in a workspace (story 849). */
export default class WorkspaceComments extends BaseCommand {
  static override summary = 'the comments in a workspace, by thread'
  static override description =
    'The threads on its pages and on each item an approver rejected, oldest first, then the items rejected with no comments. `workspace comment` answers a rejected item; `content comment --reply` answers any thread by its id. A published workspace keeps its threads, read only.'
  static override examples = [
    '<%= config.bin %> workspace comments "Spring sale" --open',
    '<%= config.bin %> workspace comments "Spring sale" --profile riverside --env production -o json',
  ]
  static override args = {
    workspace: Args.string({ required: true, description: 'the workspace, by its name or key' }),
  }
  static override flags = {
    ...profileFlags,
    open: Flags.boolean({ summary: 'only threads not resolved', default: false }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      {
        name: 'workspace',
        type: 'object',
        fields: [
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string' },
        ],
      },
      {
        name: 'mayReply',
        type: 'boolean',
        description: 'whether you may write in it: it is open, and you are in it or approve it',
      },
      { name: 'open', type: 'integer', description: 'how many threads are open' },
      { name: 'threads', type: 'array', items: { type: 'object', fields: threadFields } },
      {
        name: 'rejected',
        type: 'array',
        description: 'the items rejected that nobody has commented on',
        items: { type: 'object', fields: itemFields },
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceComments)
    return onComments(
      this,
      flags,
      async (ask) => {
        const found = await ask<{
          workspace: { key: string; name: string }
          mayReply: boolean
          open: number
          threads: Thread[]
          rejected: Item[]
        }>('GET', `comments/workspace?workspace=${encodeURIComponent(args.workspace)}`)
        const threads = found.threads.filter((t) => !flags.open || !t.resolved)
        for (const thread of threads)
          for (const line of threadLines(thread, { named: true })) this.say(line)
        for (const item of found.rejected) this.say(`  ${item.name}  Rejected, no comments`)
        if (threads.length + found.rejected.length === 0) this.say('  No comments.')
        return { ...found, threads }
      },
      'workspace-comments',
    )
  }
}
