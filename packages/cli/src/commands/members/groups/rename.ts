import { Args, Flags } from '@oclif/core'
import { MemberCommand, withMembers } from '../../../support/members.ts'
import { confirm } from '../../../support/prompt.ts'
import { profileFlags } from '../../../support/remote.ts'

/** A member group renamed, with what names it (story 166). */
export default class MembersGroupsRename extends MemberCommand {
  static override summary = 'rename a member group; its members and the pages for it stay with it'
  static override description =
    'Code and settings that name the group are not changed. Where another site holds the members and would leave its own pages naming the old name, that asks first, unless --yes.'
  static override examples = ['<%= config.bin %> members groups rename Subscribers Readers']
  static override args = {
    name: Args.string({ required: true, description: 'its name' }),
    'new-name': Args.string({ required: true, description: 'its new name' }),
  }
  static override flags = {
    yes: Flags.boolean({ summary: 'rename it even where another site keeps the old name' }),
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
    ...profileFlags,
  }
  static override audit = {
    category: 'member',
    action: 'Save',
    entityType: 'MemberGroup',
  } as const
  static override access = 'site' as const
  static override section = 'members' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      { name: 'key', type: 'string' },
      { name: 'name', type: 'string' },
      { name: 'was', type: 'string', description: 'what it was called' },
      { name: 'members', type: 'integer', description: 'how many are in it' },
      {
        name: 'pages',
        type: 'array',
        description: 'the pages whose access names it',
        items: {
          type: 'object',
          fields: [
            { name: 'key', type: 'string' },
            { name: 'path', type: 'string' },
          ],
        },
      },
      {
        name: 'leftAt',
        type: 'string',
        nullable: true,
        description: 'the site whose own pages go on naming the old name, if one does',
      },
      { name: 'changed', type: 'boolean' },
      { name: 'dryRun', type: 'boolean' },
    ],
    errors: ['not_found', 'conflict', 'confirmation_required', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(MembersGroupsRename)
    const dryRun = flags['dry-run']
    return withMembers(flags, 'members', async (site) => {
      const to = args['new-name']
      const plan = await site.renameGroup(args.name, to, { dryRun: true })
      const left = plan.leftAt
        ? `The pages for ${plan.was} at ${plan.leftAt} go on naming it, and its members can't open them until that is changed there.`
        : undefined
      if (left) this.warning(`  ${left}`)
      if (left && !flags.yes && !dryRun)
        await confirm(`Rename ${plan.was} to ${plan.name}? [y/N]`, { bypass: '--yes' })
      const done = dryRun
        ? plan
        : await site.renameGroup(args.name, to, { confirmed: left !== undefined })
      this.noted(site, done.key, done.changed && !dryRun)
      if (!done.changed) this.say(`  the member group is already called ${done.name}`)
      else {
        this.say(
          `  ${dryRun ? 'would rename' : 'renamed'} the member group ${done.was} to ${done.name}; ${done.members} member${done.members === 1 ? '' : 's'} in it`,
        )
        for (const page of done.pages) this.say(`  ${page.path} is for ${done.name}`)
      }
      if (dryRun) this.say('\nNothing was changed (--dry-run).')
      return { ...done, dryRun }
    })
  }
}
