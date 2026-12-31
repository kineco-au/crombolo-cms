import type { BinEmptied, BinPlan } from '@crombolo/server/content-commands'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { contentSite } from '../../support/content-site.ts'
import { dryRun } from '../../support/flags.ts'
import { confirm } from '../../support/prompt.ts'
import { saying } from '../../support/refusals.ts'
import { profileFlags } from '../../support/remote.ts'

/** Deletes for good what is in the recycle bin: pages, media and their files, and the Library. */
export default class RecycleBinEmpty extends BaseCommand {
  static override summary = 'delete what is in the recycle bin, for good'
  static override description = [
    'Pages, media and the Library, unless --content, --media or --library names one. --older-than keeps what was trashed recently; an item trashed before crombolo recorded when is kept by it too, and counted.',
    'What it deletes is in `crombolo changes`, and `crombolo revert` brings it back: media with its files, for as long as CROMBOLO_DELETED_MEDIA_DAYS says. With --media --permanently its files go at once and nothing brings it back; without --older-than, so do the files still kept of media deleted before.',
    'Asks first, unless --yes; --dry-run lists what would go.',
  ].join('\n\n')
  static override flags = {
    accept: acceptFlag,
    content: Flags.boolean({ summary: 'only pages', exclusive: ['media', 'library'] }),
    media: Flags.boolean({
      summary: 'only media, with their files',
      exclusive: ['content', 'library'],
    }),
    library: Flags.boolean({
      summary: 'only Library items and folders',
      exclusive: ['content', 'media'],
    }),
    'older-than': Flags.integer({
      summary: 'only what was trashed more than this many days ago',
      min: 0,
    }),
    permanently: Flags.boolean({
      summary: 'delete the files of media at once, so that nothing brings it back',
      dependsOn: ['media'],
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
  static override section = ['site', 'media', 'library'] as const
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
            { name: 'kind', type: 'string', enum: ['content', 'media', 'library'] },
            { name: 'trashedAt', type: 'string', nullable: true },
          ],
        },
      },
      { name: 'kept', type: 'integer', description: 'trashed too recently, or at an unknown time' },
      {
        name: 'hidden',
        type: 'integer',
        description: 'ones you may not open, or not delete with all below them, which stay',
      },
      {
        name: 'files',
        type: 'integer',
        nullable: true,
        description: 'with --permanently: files kept of media deleted before, which go too',
      },
      {
        name: 'left',
        type: 'array',
        items: { type: 'string' },
        description: 'the kinds whose recycle bin you may not empty, which stay',
      },
      { name: 'changed', type: 'boolean' },
    ],
    errors: ['confirmation_required', 'refused'],
  } as const

  async run() {
    const { flags } = await this.parse(RecycleBinEmpty)
    const kinds = (['content', 'media', 'library'] as const).filter(
      (kind) => (!flags.content && !flags.media && !flags.library) || flags[kind],
    )
    const asked = {
      olderThan: flags['older-than'],
      ...(flags.permanently ? { permanently: true } : {}),
    }
    const site = await contentSite(this, flags)
    this.auditedElsewhere = site.hosted !== undefined
    const list = ({ items, kept, hidden, files, left }: BinPlan) => {
      for (const item of items)
        this.say(
          `  ${flags['dry-run'] ? 'would delete' : 'deletes'}  ${item.kind.padEnd(7)} ${item.name}`,
        )
      if (kept > 0)
        this.say(`  keeps    ${kept} item(s) trashed too recently, or before the date was recorded`)
      if (hidden > 0) this.say(`  keeps    ${hidden} item(s) you may not open or delete`)
      if (left) this.say('  keeps    the Library’s recycle bin, which you may not empty')
      if (files)
        this.say(
          `  ${flags['dry-run'] ? 'would delete' : 'deletes'}  ${files} file(s) of media deleted before`,
        )
    }
    const deleted = (gone: BinEmptied) => this.say(`  deleted  ${gone.deleted.length} item(s)`)
    const {
      items,
      kept,
      hidden = 0,
      files = null,
      left = [],
    } = await saying(site.planEmptyBin({ kinds, ...asked }), list, list)
    const nothing = items.length === 0 && !files
    if (nothing)
      this.say(
        left.length > 0
          ? '  The recycle bin has nothing else to delete.'
          : '  The recycle bin has nothing to delete.',
      )
    if (nothing || flags['dry-run']) {
      this.changedNothing = true
      return { items, kept, hidden, files, left, changed: false }
    }
    if (!flags.yes)
      await confirm(
        flags.permanently
          ? `  Delete ${items.length} item(s), everything below them and their files permanently? Nothing brings them back. [y/N]`
          : `  Delete ${items.length} item(s) and everything below them, for good? [y/N]`,
        {
          bypass: '--yes',
        },
      )
    await saying(
      site.emptyBin({ items: items.map(({ key, kind }) => ({ key, kind })), ...asked }),
      deleted,
      deleted,
    )
    return { items, kept, hidden, files, left, changed: true }
  }
}
