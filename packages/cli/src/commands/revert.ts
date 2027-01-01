import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../base.ts'
import { acceptItemsFlag, itemsAccepted } from '../support/accept.ts'
import { jobTimeoutFlag } from '../support/change-jobs.ts'
import { jsonOf } from '../support/work-site.ts'
import { onSite, siteFlags, whereField } from '../support/workspace-commands.ts'

interface NotBack {
  name: string
  what: 'draft' | 'schedule' | 'language'
}
interface Preview {
  items: Array<{
    kind: string
    key: string
    name: string
    becomes: keyof typeof BECOMES | 'empty'
    below?: number
    /** The languages it is live in again; none named for one with no languages. */
    live?: string[]
  }>
  covered: Array<{ workflow: string; items: string[] }>
  inWorkspace: boolean
  mayChoose: boolean
  inTheWay: Array<{ name: string; by: string | null }>
  says: string[]
  notBack?: NotBack[]
  /** The languages that come back empty. */
  emptied?: Array<{ name: string }>
  /** What goes with it that has to be accepted. */
  goes?: Array<{ id: string; says: string }>
  /** What it deleted that does not come back, and why. A site of 0.115.0 does not say. */
  left?: string[]
}

/** What is not put back, with what was in each language that comes back empty. */
const lost = ({ notBack = [], emptied = [] }: Pick<Preview, 'notBack' | 'emptied'>): NotBack[] => [
  ...notBack,
  ...emptied.map(({ name }) => ({ name, what: 'language' as const })),
]

const BECOMES = {
  back: 'goes back',
  bin: 'to the recycle bin',
  removed: 'removed',
  unpublished: 'unpublished, and stays as a draft',
}

const liveAgain = ({ live }: Pick<Preview['items'][number], 'live'>): string =>
  live ? `, live again${live.length > 0 ? ` in ${live.join(' and ')}` : ''}` : ''

const LEFT = {
  draft: 'the draft it had is in its history, not in the workspace',
  schedule: 'its schedule stays as it is',
  language: 'what was in it stays deleted',
}

export default class Revert extends BaseCommand {
  static override summary =
    'undo a change as a change of its own, in Main or in a workspace, or reopen its work to carry on with'
  static override description = [
    'Whoever may publish everything in the change may undo it. A page it made goes to the recycle bin, or is unpublished and stays as a draft for someone who may not delete it.',
    'What is not put back is named: a schedule the change replaced and, where the undo is put in a workspace, a draft a page had on top of its live version.',
    'What was deleted for good comes back with all that was below it. What is left, and why, is said.',
    'A language the change added is deleted again. Where something is in it, what goes is named, and --accept <item> goes ahead.',
    'Where a workflow covers something in it, or Main takes changes only from a workspace, the undo is put in a workspace, ready to send or publish. An administrator undoes it at once, or chooses the workspace with --in-workspace.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> revert 6f1c… --yes',
    '<%= config.bin %> revert 6f1c… --in-workspace --yes',
    '<%= config.bin %> revert 6f1c… --to-workspace "Spring sale, again" --yes',
  ]
  static override args = {
    change: Args.string({ required: true, description: 'the change, by its id' }),
  }
  static override flags = {
    accept: acceptItemsFlag,
    ...siteFlags,
    ...jobTimeoutFlag,
    'in-workspace': Flags.boolean({
      summary: 'put the undo in a workspace, leaving Main as it is until that is published',
      exclusive: ['to-workspace'],
    }),
    'to-workspace': Flags.string({
      summary: 'undo it, and reopen its work in a workspace of this name',
      helpValue: '<name>',
    }),
    yes: Flags.boolean({ summary: 'revert it, rather than only saying what would change' }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      whereField,
      { name: 'reverted', type: 'boolean', description: 'whether Main was changed back' },
      {
        name: 'workspace',
        type: 'string',
        nullable: true,
        description: 'the workspace its work was reopened in',
      },
      {
        name: 'shared',
        type: 'array',
        items: { type: 'string' },
        description: 'whom that workspace belongs to and is shared with',
      },
      {
        name: 'undoWorkspace',
        type: 'string',
        nullable: true,
        description: 'the workspace the undo was put in',
      },
      { name: 'items', type: 'array', items: { type: 'object' } },
      {
        name: 'notBack',
        type: 'array',
        items: { type: 'object' },
        description:
          'what is not put back: each name, and whether its schedule, its draft or what was in a language',
      },
      {
        name: 'left',
        type: 'array',
        items: { type: 'string' },
        description: 'what the change deleted that does not come back, and why',
      },
      {
        name: 'drafts',
        type: 'array',
        items: { type: 'object' },
        description: 'the pages the change made that were unpublished and stay as drafts',
      },
    ],
    errors: [
      'usage',
      'auth',
      'not_found',
      'conflict',
      'confirmation_required',
      'timeout',
      'unavailable',
    ],
  } as const

  async run() {
    const { args, flags } = await this.parse(Revert)
    const accept = itemsAccepted(flags.accept)
    return onSite(this, flags, undefined, async (site) => {
      const path = `changes/${args.change}/revert`
      if (!flags.yes) {
        const answered = await site.call(
          'GET',
          flags['in-workspace']
            ? `${path}?inWorkspace=true`
            : flags['to-workspace']
              ? `${path}?toWorkspace=true`
              : path,
        )
        // A site from before 0.113.0 has no such route.
        const preview = answered.status === 404 ? undefined : await jsonOf<Preview>(answered)
        if (preview) this.#would(preview, flags['in-workspace'])
        this.say('  Nothing was reverted: --yes reverts it.')
        this.changedNothing = true
        return {
          reverted: false,
          workspace: null,
          shared: [],
          undoWorkspace: null,
          items: preview?.items ?? [],
          notBack: preview ? lost(preview) : [],
          left: preview?.left ?? [],
          drafts: [],
        }
      }
      const done = await site.json<{
        workspace?: string
        shared?: string[]
        undoWorkspace?: { key: string; name: string }
        notBack?: NotBack[]
        emptied?: Array<{ name: string }>
        drafts?: Array<{ key: string; name: string }>
        left?: string[]
        warnings?: string[]
      }>('POST', path, {
        ...(flags['to-workspace'] ? { toWorkspace: true, name: flags['to-workspace'] } : {}),
        ...(flags['in-workspace'] ? { inWorkspace: true } : {}),
        ...(accept.length > 0 ? { accept } : {}),
      })
      if (done.undoWorkspace)
        this.say(`  put in the workspace "${done.undoWorkspace.name}": Main is as it was`)
      else this.say(done.workspace ? `  reopened as "${flags['to-workspace']}"` : '  reverted')
      for (const line of done.shared ?? []) this.say(`  ${line}`)
      for (const page of done.drafts ?? []) this.say(`  "${page.name}": ${BECOMES.unpublished}`)
      this.#left(lost(done), done.left)
      for (const warning of done.warnings ?? []) this.say(`  ${warning}`)
      return {
        reverted: !done.undoWorkspace,
        workspace: done.workspace ?? null,
        shared: done.shared ?? [],
        undoWorkspace: done.undoWorkspace?.key ?? null,
        items: [],
        notBack: lost(done),
        left: done.left ?? [],
        drafts: done.drafts ?? [],
      }
    })
  }

  #left(notBack: NotBack[], says: readonly string[] = []) {
    for (const left of notBack) this.say(`  "${left.name}": ${LEFT[left.what] ?? 'not put back'}`)
    for (const left of says) this.say(`  ${left}`)
  }

  #would(preview: Preview, inWorkspace: boolean) {
    for (const item of preview.items)
      if (item.becomes !== 'empty')
        this.say(
          `  ${item.name}  ${BECOMES[item.becomes] ?? item.becomes}${item.below ? `, with ${item.below} below it` : ''}${liveAgain(item)}`,
        )
    // One that can't be undone says so once.
    this.#left(
      lost(preview),
      preview.left?.filter((left) => !preview.says.includes(left)),
    )
    for (const { id, says } of preview.goes ?? [])
      this.say(`  ${says} Add --accept ${id} to go ahead.`)
    for (const by of preview.covered) this.say(`  ${by.workflow} covers ${by.items.join(', ')}.`)
    for (const row of preview.inTheWay)
      this.say(`  "${row.name}" was changed again since${row.by ? ` by "${row.by}"` : ''}.`)
    for (const says of preview.says) this.say(`  ${says}`)
    if (preview.inWorkspace || inWorkspace) this.say('  It would be undone in a workspace.')
  }
}
