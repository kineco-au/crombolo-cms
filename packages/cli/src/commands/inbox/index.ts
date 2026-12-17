import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { withRefusals } from '../../support/approvals.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

type Item =
  | {
      kind: 'approval'
      key: string
      page: { key: string; name: string }
      action: 'publish' | 'unpublish'
      workflow: { alias: string; name: string }
      stages: string[]
      sentBy: { key: string; name: string }
      at: string
      state?: string
    }
  | {
      kind: 'entry'
      key: string
      form: { key: string; name: string }
      at: string
      state?: string
      reviewed?: boolean
      says?: string
    }
  | {
      kind: 'comment'
      key: string
      thread: string
      reason: 'mention' | 'reply'
      page: { key: string; name: string }
      workspace: { key: string; name: string } | null
      by: { key: string; name: string }
      text: string
      at: string
      state?: string
    }

const STATES: Record<string, string> = {
  'sent-back': 'sent back',
  scheduled: 'approved, waiting for its time',
  superseded: 'replaced by a direct publish',
}

const when = (at: string) => at.slice(0, 16).replace('T', ' ')

/** One thing waiting, as a line. */
function itemLine(item: Item, states = false): string {
  const state = states && item.state ? `  (${STATES[item.state] ?? item.state})` : ''
  if (item.kind === 'entry') {
    const review = !item.state || (item.state === 'submitted' && item.reviewed)
    const says = item.says ? `  ${item.says}` : ''
    return `  ${item.form.name}  a form entry${review ? ' to review' : ''}, ${when(item.at)}${says}${review ? '' : item.state === 'submitted' ? '' : state}`
  }
  if (item.kind === 'comment') {
    const did = item.reason === 'mention' ? 'mentioned you' : 'replied'
    const inside = item.workspace ? ` in ${item.workspace.name}` : ''
    return `  ${item.page.name}${inside}  ${item.by.name} ${did}: ${item.text}  [${item.thread}], ${when(item.at)}${state}`
  }
  const asks = item.action === 'publish' ? 'to publish' : 'to take down'
  return `  ${item.page.name}  ${asks}  ${[item.workflow.name, ...(item.stages.length > 0 ? [item.stages.join(', ')] : [])].join(' › ')}  sent by ${item.sentBy.name}, ${when(item.at)}${state}`
}

/** What waits on the person signed in (story 595). */
export default class Inbox extends BaseCommand {
  static override summary = 'what is waiting for you: approvals, form entries and comments'
  static override description =
    'The page approvals at a stage you can decide, the form entries you can review, and the mentions and replies you have not read, newest first, as the Inbox lists them under For you. `inbox read` marks comments read. --show lists everything you may read, or what is done, instead; --kind and --form narrow it.'
  static override examples = [
    '<%= config.bin %> inbox',
    '<%= config.bin %> inbox --kind entry --form contact --show everything',
    '<%= config.bin %> inbox --profile riverside --env production',
  ]
  static override flags = {
    ...profileFlags,
    kind: Flags.string({
      summary: 'only approvals, form entries or comments',
      options: ['approval', 'entry', 'comment'],
    }),
    show: Flags.string({
      summary: 'what waits for you, everything you may read, or what is done',
      options: ['you', 'everything', 'done'],
      default: 'you',
    }),
    form: Flags.string({
      summary: 'only the entries of this form, by its alias or key',
      helpValue: '<form>',
    }),
    skip: Flags.integer({ summary: 'items to pass over', default: 0, min: 0 }),
    take: Flags.integer({ summary: 'items to list', default: 100, min: 1, max: 100 }),
  }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      { name: 'total', type: 'integer' },
      {
        name: 'items',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'kind', type: 'string', enum: ['approval', 'entry', 'comment'] },
            { name: 'key', type: 'string' },
            { name: 'at', type: 'string' },
            { name: 'state', type: 'string', optional: true },
          ],
        },
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(Inbox)
    // Loaded as the command runs, so declaring it loads no site package.
    const { workSite } = await import('../../support/work-site.ts')
    const site = withRefusals(await workSite(flags, { needsPerson: 'The inbox is yours.' }))
    try {
      if (!site.offers('inbox'))
        throw new CliError(
          'refused',
          'This site needs a newer crombolo to list an inbox from the command line.',
          { hint: `${site.site} has to be upgraded first.` },
        )
      const narrowed = flags.kind !== undefined || flags.form !== undefined || flags.show !== 'you'
      if (narrowed && !site.offers('inbox-filters'))
        throw new CliError(
          'refused',
          'This site needs a newer crombolo to narrow its inbox from the command line.',
          { hint: `${site.site} has to be upgraded first.` },
        )
      if (flags.form !== undefined && flags.kind !== undefined && flags.kind !== 'entry')
        throw new CliError(
          'usage',
          '--form is of form entries alone: leave --kind out, or say entry.',
        )
      const where = site.where()
      this.say(`  ${where}`)
      const query = new URLSearchParams({ skip: String(flags.skip), take: String(flags.take) })
      if (narrowed) query.set('show', flags.show)
      if (flags.kind) query.set('kind', flags.kind)
      if (flags.form !== undefined) {
        const { form } = await site.json<{ form: { key: string } }>(
          'GET',
          `form-entries/${encodeURIComponent(flags.form)}?take=1`,
        )
        query.set('form', form.key)
      }
      const found = await site.json<{ total: number; items: Item[] }>('GET', `inbox?${query}`)
      for (const item of found.items) this.say(itemLine(item, flags.show !== 'you'))
      if (found.items.length === 0)
        this.say(flags.show === 'you' ? '  Nothing is waiting for you.' : '  Nothing to show.')
      return { where, total: found.total, items: found.items }
    } finally {
      await site.close()
    }
  }
}
