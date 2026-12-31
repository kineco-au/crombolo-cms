import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  onComments,
  type PublishedView,
  publishedLine,
  type Thread,
  threadFields,
  threadLines,
} from '../../support/comments.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** A page's comments (story 583). */
export default class ContentComments extends BaseCommand {
  static override summary = 'the comments on a page, by thread'
  static override description =
    'The threads on a page and its properties, oldest first, each with its id, which `content comment` answers, resolves and deletes by. One about a page rejected in an approval is resolved by accepting the page instead. Each workspace has its own; without --workspace, those in Main. With --published, those left there by the workspaces published to the page, read only, newest first.'
  static override examples = [
    '<%= config.bin %> content comments /Home --open',
    '<%= config.bin %> content comments /Home --workspace "Spring sale" -o json',
    '<%= config.bin %> content comments /Home --published --limit 20',
  ]
  static override args = {
    page: Args.string({ required: true, description: 'the page: a path or a uuid' }),
  }
  static override flags = {
    ...profileFlags,
    workspace: Flags.string({ summary: 'the workspace they were written in, by name or key' }),
    open: Flags.boolean({ summary: 'only threads not resolved', default: false }),
    property: Flags.string({ summary: 'only threads on this property, by its alias' }),
    published: Flags.boolean({
      summary: 'the threads of the workspaces published to the page, read only',
      default: false,
      exclusive: ['workspace'],
    }),
    limit: Flags.integer({ summary: 'with --published: how many to list', default: 50, min: 1 }),
    offset: Flags.integer({
      summary: 'with --published: how many to skip first',
      default: 0,
      min: 0,
    }),
  }
  static override workspaceUse = 'asks' as const
  static override access = 'site' as const
  static override section = 'site' as const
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
      {
        name: 'total',
        type: 'integer',
        optional: true,
        description: 'with --published: how many threads those workspaces left',
      },
      { name: 'offset', type: 'integer', optional: true },
      { name: 'truncated', type: 'boolean', optional: true },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentComments)
    if (flags.published) return this.published(args.page, flags)
    await this.readIn(flags)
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

  /** Story 675: what the published workspaces said of the page, under each. */
  published(
    pageRef: string,
    flags: {
      open: boolean
      property?: string
      limit: number
      offset: number
      profile?: string
      env?: string
    },
  ) {
    return onComments(this, flags, async (ask) => {
      const found = await ask<{
        page: { key: string; name: string }
        total: number
        threads: Array<Thread & { workspace: PublishedView }>
      }>(
        'GET',
        `comments/published?page=${encodeURIComponent(pageRef)}&skip=${flags.offset}&take=${flags.limit}`,
      )
      const threads = found.threads.filter(
        (t) =>
          (!flags.open || !t.resolved) &&
          (flags.property === undefined || t.property?.alias === flags.property),
      )
      let under: string | undefined
      for (const thread of threads) {
        if (thread.workspace.id !== under) this.say(publishedLine(thread.workspace))
        under = thread.workspace.id
        for (const line of threadLines(thread)) this.say(line)
      }
      if (threads.length === 0) this.say('  No comments.')
      return {
        page: found.page,
        open: 0,
        threads,
        total: found.total,
        offset: flags.offset,
        truncated: flags.offset + found.threads.length < found.total,
      }
    })
  }
}
