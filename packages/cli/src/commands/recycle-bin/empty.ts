import type { BinEmptied, BinPlan } from '@crombolo/server/content-commands'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { contentSite } from '../../support/content-site.ts'
import { dryRun } from '../../support/flags.ts'
import { confirm } from '../../support/prompt.ts'
import { saying } from '../../support/refusals.ts'
import { profileFlags } from '../../support/remote.ts'

/** Deletes for good what is in the recycle bin: pages, media and their files. */
export default class RecycleBinEmpty extends BaseCommand {
  static override summary = 'delete what is in the recycle bin, for good'
  static override description = [
    'Pages and media both, unless --content or --media names one. --older-than keeps what was trashed recently; an item trashed before crombolo recorded when is kept by it too, and counted.',
    'Asks first, unless --yes; --dry-run lists what would go.',
  ].join('\n\n')
  static override flags = {
    accept: acceptFlag,
    content: Flags.boolean({ summary: 'only pages', exclusive: ['media'] }),
    media: Flags.boolean({ summary: 'only media, with their files', exclusive: ['content'] }),
    'older-than': Flags.integer({
      summary: 'only what was trashed more than this many days ago',
      min: 0,
    }),
    yes: Flags.boolean({ summary: "don't ask" }),
    'dry-run': dryRun,
    ...profileFlags,
  }
  static override audit = {
    category: 'content',
    action: 'EmptyRecycleBin',
    entityType: 'Document',
  } as const
  static override access = 'site' as const
  static override section = ['site', 'media'] as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'bounded',
    confirmationBypassArg: '--yes',
    outputFields: [
      {
        name: 'items',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'key', type: 'string' },
            { name: 'name', type: 'string' },
            { name: 'kind', type: 'string', enum: ['content', 'media'] },
            { name: 'trashedAt', type: 'string', nullable: true },
          ],
        },
      },
      { name: 'kept', type: 'integer', description: 'trashed too recently, or at an unknown time' },
      { name: 'hidden', type: 'integer', description: 'ones you may not open, which stay' },
      { name: 'changed', type: 'boolean' },
    ],
    errors: ['confirmation_required', 'refused'],
  } as const

  async run() {
    const { flags } = await this.parse(RecycleBinEmpty)
    const kinds = (['content', 'media'] as const).filter(
      (kind) => (!flags.content && !flags.media) || flags[kind],
    )
    const site = await contentSite(this, flags)
    this.auditedElsewhere = site.hosted !== undefined
    const list = ({ items, kept, hidden }: BinPlan) => {
      for (const item of items)
        this.say(
          `  ${flags['dry-run'] ? 'would delete' : 'deletes'}  ${item.kind.padEnd(7)} ${item.name}`,
        )
      if (kept > 0)
        this.say(`  keeps    ${kept} item(s) trashed too recently, or before the date was recorded`)
      if (hidden > 0) this.say(`  keeps    ${hidden} item(s) you may not open`)
    }
    const deleted = (gone: BinEmptied) => this.say(`  deleted  ${gone.deleted.length} item(s)`)
    const {
      items,
      kept,
      hidden = 0,
    } = await saying(site.planEmptyBin({ kinds, olderThan: flags['older-than'] }), list, list)
    if (items.length === 0) this.say('  The recycle bin has nothing to delete.')
    if (items.length === 0 || flags['dry-run']) {
      this.changedNothing = true
      return { items, kept, hidden, changed: false }
    }
    if (!flags.yes)
      await confirm(`  Delete ${items.length} item(s) and everything below them, for good? [y/N]`, {
        bypass: '--yes',
      })
    await saying(
      site.emptyBin({ items: items.map(({ key, kind }) => ({ key, kind })) }),
      deleted,
      deleted,
    )
    return { items, kept, hidden, changed: true }
  }
}
