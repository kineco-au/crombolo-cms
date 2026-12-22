import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { CliError } from '../../../errors.ts'
import { many } from '../../../support/flags.ts'
import { onFormEntries } from '../../../support/form-entries.ts'
import { confirm } from '../../../support/prompt.ts'
import { profileFlags } from '../../../support/remote.ts'
import { whereField } from '../../../support/site-flags.ts'

interface Deleted {
  dryRun: boolean
  deleted: Array<{ id: string; form: string; at: string }>
}

/** Deletes form entries, on request (story 243). */
export default class FormsEntriesDelete extends BaseCommand {
  static override summary = 'delete form entries: by id, or by what a field holds'
  static override description =
    "--where field=value matches a field of that alias holding that value, case and spaces aside, every --where at once; --all-forms looks in every form with such a field, which a request to delete someone's data needs. A field whose answers you may not see is refused. --dry-run lists what would go. Every deletion is in the audit log."
  static override examples = [
    '<%= config.bin %> forms entries delete contact --id 2c9f…',
    '<%= config.bin %> forms entries delete --all-forms --where email=jo@example.com --dry-run',
  ]
  static override args = {
    form: Args.string({ description: 'the form, by its alias; or --all-forms' }),
  }
  static override flags = {
    ...profileFlags,
    id: many("an entry's id; repeatable", '<id>'),
    where: many('field=value an entry holds; repeatable, all must hold', '<field>=<value>'),
    'all-forms': Flags.boolean({ summary: 'every form with the fields --where names' }),
    'dry-run': Flags.boolean({ summary: 'list what would be deleted, and delete nothing' }),
    yes: Flags.boolean({ summary: "don't ask first" }),
  }
  static override access = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'bounded',
    confirmationBypassArg: '--yes',
    outputFields: [
      whereField,
      { name: 'dryRun', type: 'boolean' },
      { name: 'deleted', type: 'array', items: { type: 'object' } },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'confirmation_required', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(FormsEntriesDelete)
    if (flags.id.length > 0 === flags.where.length > 0)
      throw new CliError('usage', 'Name the entries with --id, or with --where: one of the two.')
    if (flags.where.length > 0 && Boolean(args.form) === flags['all-forms'])
      throw new CliError('usage', 'Name the form, or --all-forms: one of the two.')
    const where = flags.where.map((pair) => {
      const at = pair.indexOf('=')
      if (at < 1) throw new CliError('usage', `--where ${pair} is not field=value.`)
      return { field: pair.slice(0, at), value: pair.slice(at + 1) }
    })
    // The site's own routes audit the deletion.
    this.auditedElsewhere = true
    return onFormEntries(this, flags, async (site) => {
      const target = {
        ...(flags.id.length > 0 ? { ids: flags.id } : { where }),
        ...(flags['all-forms'] ? { allForms: true } : args.form ? { form: args.form } : {}),
      }
      const plan = await site.json<Deleted>('POST', 'form-entries/delete', {
        ...target,
        dryRun: true,
      })
      for (const entry of plan.deleted)
        this.say(`  ${entry.id}  ${entry.form}  ${entry.at.slice(0, 16).replace('T', ' ')}`)
      if (plan.deleted.length === 0) {
        this.say('  No entry matches.')
        this.changedNothing = true
        return { dryRun: flags['dry-run'], deleted: [] }
      }
      if (flags['dry-run']) {
        this.say(`  ${plan.deleted.length} entries would be deleted.`)
        return { dryRun: true, deleted: plan.deleted }
      }
      if (!flags.yes)
        await confirm(`  Delete these ${plan.deleted.length} entries? (y/N)`, {
          bypass: '--yes',
          declined: 'Nothing was deleted.',
        })
      const done = await site.json<Deleted>('POST', 'form-entries/delete', target)
      this.say(`  ${done.deleted.length} entries deleted.`)
      return { dryRun: false, deleted: done.deleted }
    })
  }
}
