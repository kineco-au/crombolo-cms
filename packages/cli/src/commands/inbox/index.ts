import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { withRefusals } from '../../support/approvals.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** Story 788: a workspace they scheduled that can't be, or was not, published. */
interface ToldGoLive<Kind extends string> {
  kind: Kind
  key: string
  workspace?: { key: string; name: string }
  release?: { key: string; name: string }
  page?: { key: string; name: string }
  goLiveAt: string
  reason: string
  state: string
  at: string
}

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
      kind: 'workspace'
      key: string
      workspace: { key: string; name: string }
      workflows: Array<{ alias: string; name: string; state: string; stages: string[] }>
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
  | {
      kind: 'not-approved'
      key: string
      subject: { kind: 'workspace' | 'page'; key: string; name: string }
      workflows: string[]
      reason: string
      by: { key: string; name: string }
      state: string
      at: string
    }
  | {
      kind: 'ready'
      key: string
      workspace: { key: string; name: string }
      state: string
      at: string
    }
  | {
      kind: 'request'
      key: string
      workspace: { key: string; name: string }
      by: { key: string; name: string }
      state: string
      does?: string
      outcome?: 'published' | 'scheduled' | 'sent-back'
      note: string | null
      goLiveAt?: string
      at: string
    }
  | ToldGoLive<'cannot-publish'>
  | ToldGoLive<'not-published'>
  | ToldGoLive<'time-removed'>
  | {
      kind: 'handover'
      key: string
      workspace: { key: string; name: string }
      from: { key: string; name: string }
      by: { key: string; name: string } | null
      state: string
      at: string
    }
  | {
      kind: 'translation'
      key: string
      name: string
      service: string | null
      state: string
      sentBy: { key: string; name: string }
      pages: number
      dictionary: number
      problems: number
      at: string
    }

const STATES: Record<string, string> = {
  'sent-back': 'sent back',
  scheduled: 'approved, waiting for its time',
  superseded: 'replaced by a direct publish',
  published: 'approved and published',
  approved: 'approved, not published yet',
}

const when = (at: string) => at.slice(0, 16).replace('T', ' ')

const counted = (n: number, one: string, many: string) =>
  n === 0 ? [] : [`${n} ${n === 1 ? one : many}`]

/** A translation back for review, in the Inbox's words (story 600). */
const translationBack = (item: Extract<Item, { kind: 'translation' }>): string =>
  `${item.service ? `Back from ${item.service} to review` : 'Back to review'}: ${[
    ...counted(item.pages, 'page', 'pages'),
    ...counted(item.dictionary, 'dictionary item', 'dictionary items'),
    ...counted(item.problems, 'text that did not fit', 'texts that did not fit'),
  ].join(', ')}`

/** One thing waiting, as a line. */
function itemLine(item: Item, states = false): string {
  const state = states && item.state ? `  (${STATES[item.state] ?? item.state})` : ''
  if (item.kind === 'entry') {
    const review = !item.state || (item.state === 'submitted' && item.reviewed)
    const says = item.says ? `  ${item.says}` : ''
    return `  ${item.form.name}  a form entry${review ? ' to review' : ''}, ${when(item.at)}${says}${review ? '' : item.state === 'submitted' ? '' : states ? `  (${item.state})` : ''}`
  }
  if (item.kind === 'translation') {
    const closed =
      states && item.state !== 'review'
        ? `  (${item.state === 'sent' ? 'discarded' : item.state})`
        : ''
    return `  ${item.name}  ${translationBack(item)}  sent by ${item.sentBy.name}, ${when(item.at)}  [${item.key}]${closed}`
  }
  if (item.kind === 'workspace') {
    // Story 666: one workspace sent for approval, however many of its workflows wait.
    const waiting = item.workflows
      .filter((w) => w.state === 'waiting')
      .map((w) => [w.name, ...(w.stages.length > 0 ? [w.stages.join(', ')] : [])].join(' › '))
    return `  ${item.workspace.name}  Workspace for approval  ${waiting.join('; ')}  sent by ${item.sentBy.name}, ${when(item.at)}${state}`
  }
  if (item.kind === 'not-approved') {
    // Story 672: published without the approval of a workflow they approve.
    const read = states && item.state === 'read' ? '  (read)' : ''
    return `  ${item.subject.name}  Not approved: published by ${item.by.name} without ${item.workflows.map((w) => `"${w}"`).join(', ')}: ${item.reason}, ${when(item.at)}${read}`
  }
  if (item.kind === 'request') {
    // Story 1138: asked of them, or how theirs was answered.
    const note = item.note ? `: ${item.note}` : ''
    if (item.state === 'waiting')
      return `  ${item.workspace.name}  Request to publish${item.does ? `: ${item.does}` : ''}  requested by ${item.by.name}, ${when(item.at)}${note}`
    const read = states && item.state === 'read' ? '  (read)' : ''
    const what =
      item.outcome === 'scheduled'
        ? `scheduled for ${when(item.goLiveAt ?? '')} UTC`
        : item.outcome === 'sent-back'
          ? 'sent back'
          : 'published'
    return `  ${item.workspace.name}  ${what} by ${item.by.name}${note}, ${when(item.at)}${read}`
  }
  if (item.kind === 'ready') {
    const read = states && item.state === 'read' ? '  (read)' : ''
    return `  ${item.workspace.name} is approved and ready to publish, ${when(item.at)}${read}`
  }
  if (item.kind === 'cannot-publish' || item.kind === 'not-published') {
    // Story 788: scheduled by them.
    const read = states && item.state === 'read' ? '  (read)' : ''
    const what = item.kind === 'cannot-publish' ? 'can’t be published' : 'was not published at'
    return `  ${(item.release ?? item.workspace)?.name} ${what} ${when(item.goLiveAt)} UTC: ${item.reason}${read}`
  }
  if (item.kind === 'time-removed') {
    // Story 1122: the time a page had, taken off at the upgrade.
    const read = states && item.state === 'read' ? '  (read)' : ''
    const keep = item.workspace ? '. Schedule the workspace to keep that time' : ''
    return `  ${(item.workspace ?? item.page)?.name}  ${item.reason} ${when(item.goLiveAt)} UTC${keep}${read}`
  }
  if (item.kind === 'handover') {
    // Story 682: a workspace handed to them when its owner's rights were taken away.
    const read = states && item.state === 'read' ? '  (read)' : ''
    return `  ${item.workspace.name}  yours now, from ${item.from.name}, ${when(item.at)}${read}`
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
  static override summary =
    'what is waiting for you: approvals, requests to publish, form entries, comments and translations to review'
  static override description =
    'The page approvals and the workspaces sent for approval at a stage you can decide, the requests to publish made to your groups, the form entries you can review, the mentions and replies you have not read, and the translations back for you to review, newest first, as the Inbox lists them under For you. `inbox read` marks comments read. --show lists everything you may read, or what is done, instead; --kind and --form narrow it.'
  static override examples = [
    '<%= config.bin %> inbox',
    '<%= config.bin %> inbox --kind entry --form contact --show everything',
    '<%= config.bin %> inbox --profile riverside --env production',
  ]
  static override flags = {
    ...profileFlags,
    kind: Flags.string({
      summary:
        'only approvals, form entries, comments, translations, workspaces handed to you, requests to publish, what was published without approval, your workspaces approved and ready, those you scheduled that can’t be, or were not, published, or the times taken off pages',
      options: [
        'approval',
        'entry',
        'comment',
        'translation',
        'handover',
        'request',
        'not-approved',
        'ready',
        'cannot-publish',
        'not-published',
        'time-removed',
      ],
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
            {
              name: 'kind',
              type: 'string',
              enum: [
                'approval',
                'workspace',
                'entry',
                'comment',
                'translation',
                'handover',
                'request',
                'not-approved',
                'ready',
                'cannot-publish',
                'not-published',
                'time-removed',
              ],
            },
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
      if (flags.kind === 'translation' && !site.offers('inbox-translations'))
        throw new CliError(
          'refused',
          'This site needs a newer crombolo to list translations in its inbox.',
          { hint: `${site.site} has to be upgraded first.` },
        )
      if (flags.kind === 'request' && !site.offers('publish-requests'))
        throw new CliError(
          'refused',
          'This site needs a newer crombolo to list requests to publish in its inbox.',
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
        this.say(flags.show === 'you' ? '  No items to review' : '  Nothing to show.')
      return { where, total: found.total, items: found.items }
    } finally {
      await site.close()
    }
  }
}
