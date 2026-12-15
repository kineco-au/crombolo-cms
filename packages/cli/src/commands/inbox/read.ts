import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { onComments } from '../../support/comments.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** Marks comments in the Inbox read (story 583). */
export default class InboxRead extends BaseCommand {
  static override summary = 'mark the comments in your Inbox as read, all or one thread’s'
  static override examples = ['<%= config.bin %> inbox read', '<%= config.bin %> inbox read 3f2a…']
  static override args = {
    thread: Args.string({ description: 'only this thread, by its id' }),
  }
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'read', type: 'integer' }],
    errors: ['usage', 'auth', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(InboxRead)
    return onComments(this, flags, async (ask) => {
      const { read } = await ask<{ read: number }>('POST', 'comments/read', {
        ...(args.thread ? { thread: args.thread } : {}),
      })
      this.say(`  ${read} marked as read`)
      return { read }
    })
  }
}
