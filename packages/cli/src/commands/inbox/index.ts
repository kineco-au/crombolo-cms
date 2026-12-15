import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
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
    }
  | { kind: 'entry'; key: string; form: { key: string; name: string }; at: string }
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
    }

const when = (at: string) => at.slice(0, 16).replace('T', ' ')

/** One thing waiting, as a line. */
function itemLine(item: Item): string {
  if (item.kind === 'entry') return `  ${item.form.name}  a form entry to review, ${when(item.at)}`
  if (item.kind === 'comment') {
    const did = item.reason === 'mention' ? 'mentioned you' : 'replied'
    const inside = item.workspace ? ` in ${item.workspace.name}` : ''
    return `  ${item.page.name}${inside}  ${item.by.name} ${did}: ${item.text}  [${item.thread}], ${when(item.at)}`
  }
  const asks = item.action === 'publish' ? 'to publish' : 'to take down'
  return `  ${item.page.name}  ${asks}  ${item.workflow.name} › ${item.stages.join(', ')}  sent by ${item.sentBy.name}, ${when(item.at)}`
}

/** What waits on the person signed in (story 595). */
export default class Inbox extends BaseCommand {
  static override summary = 'what is waiting for you: approvals, form entries and comments'
  static override description =
    'The page approvals at a stage you can decide, the form entries you can review, and the mentions and replies you have not read, newest first, as the Inbox lists them under For you. `inbox read` marks comments read.'
  static override examples = [
    '<%= config.bin %> inbox',
    '<%= config.bin %> inbox --profile riverside --env production',
  ]
  static override flags = {
    ...profileFlags,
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
          ],
        },
      },
    ],
    errors: ['usage', 'auth', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(Inbox)
    // Loaded as the command runs, so declaring it loads no site package.
    const { workSite } = await import('../../support/work-site.ts')
    const site = await workSite(flags, { needsPerson: 'The inbox is yours.' })
    try {
      if (!site.offers('inbox'))
        throw new CliError(
          'refused',
          'This site needs a newer crombolo to list an inbox from the command line.',
          { hint: `${site.site} has to be upgraded first.` },
        )
      const where = site.where()
      this.say(`  ${where}`)
      const found = await site.json<{ total: number; items: Item[] }>(
        'GET',
        `inbox?skip=${flags.skip}&take=${flags.take}`,
      )
      for (const item of found.items) this.say(itemLine(item))
      if (found.items.length === 0) this.say('  Nothing is waiting for you.')
      return { where, total: found.total, items: found.items }
    } finally {
      await site.close()
    }
  }
}
