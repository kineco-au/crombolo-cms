import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { changeArg, changeField, onChange } from '../../support/change-commands.ts'
import { siteFlags, whereField } from '../../support/workspace-commands.ts'

/** Discards a change that has no workspace (story 1148). */
export default class ChangesDiscard extends BaseCommand {
  static override summary = 'discard a change with no workspace, or reject one from another site'
  static override description =
    '`changes send-back` rejects one from another site and sends this site’s side of its conflicts back.'
  static override examples = ['<%= config.bin %> changes discard "Spring offer" --yes']
  static override args = { change: changeArg }
  static override flags = {
    ...siteFlags,
    yes: Flags.boolean({ summary: 'discard it, rather than only saying what would go' }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [whereField, changeField, { name: 'discarded', type: 'boolean' }],
    errors: ['usage', 'auth', 'not_found', 'refused', 'conflict', 'confirmation_required'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ChangesDiscard)
    return onChange(this, flags, args.change, 'discard', async (site, { key, name }) => {
      if (!flags.yes) {
        this.say('  Nothing was discarded: --yes discards it.')
        this.changedNothing = true
        return { discarded: false }
      }
      await site.json('DELETE', `workspaces/${key}`)
      this.say(`  discarded "${name}"`)
      return { discarded: true }
    })
  }
}
