import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { onComments, type Thread, threadFields, threadLines } from '../../support/comments.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** A page's comments (story 583). */
export default class ContentComments extends BaseCommand {
  static override summary = 'the comments on a page, by thread'
  static override description =
    'The threads on a page and its properties, oldest first, each with its id, which `content comment` answers, resolves and deletes by. Each workspace has its own; without --workspace, those in Shared.'
  static override examples = [
    '<%= config.bin %> content comments /Home --open',
    '<%= config.bin %> content comments /Home --workspace "Spring sale" -o json',
  ]
  static override args = {
    page: Args.string({ required: true, description: 'the page: a path or a uuid' }),
  }
  static override flags = {
    ...profileFlags,
    workspace: Flags.string({ summary: 'the workspace they were written in, by name or key' }),
    open: Flags.boolean({ summary: 'only threads not resolved', default: false }),
    property: Flags.string({ summary: 'only threads on this property, by its alias' }),
  }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      {
        name: 'page',
        type: 'object',
        fields: [
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string' },
        ],
      },
      { name: 'open', type: 'integer', description: 'how many threads on the page are open' },
      { name: 'threads', type: 'array', items: { type: 'object', fields: threadFields } },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentComments)
    return onComments(this, flags, async (ask) => {
      const found = await ask<{
        page: { key: string; name: string }
        open: number
        threads: Thread[]
      }>('GET', `comments?page=${encodeURIComponent(args.page)}`)
      const threads = found.threads.filter(
        (t) =>
          (!flags.open || !t.resolved) &&
          (flags.property === undefined || t.property?.alias === flags.property),
      )
      for (const thread of threads) for (const line of threadLines(thread)) this.say(line)
      if (threads.length === 0) this.say('  No comments.')
      return { page: found.page, open: found.open, threads }
    })
  }
}
