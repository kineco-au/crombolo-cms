import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { onComments } from '../../support/comments.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** Whether comments for you are e-mailed too (story 583). */
export default class InboxEmail extends BaseCommand {
  static override summary =
    'whether mentions and replies are e-mailed to you, and turning it on or off'
  static override examples = ['<%= config.bin %> inbox email', '<%= config.bin %> inbox email on']
  static override args = {
    state: Args.string({ options: ['on', 'off'], description: 'left out, says which it is' }),
  }
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'on', type: 'boolean' }],
    errors: ['usage', 'auth', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(InboxEmail)
    return onComments(this, flags, async (ask) => {
      const { on } = args.state
        ? await ask<{ on: boolean }>('PUT', 'comments/email', { on: args.state === 'on' })
        : await ask<{ on: boolean }>('GET', 'comments/email')
      this.say(`  E-mails of mentions and replies are ${on ? 'on' : 'off'}.`)
      return { on }
    })
  }
}
