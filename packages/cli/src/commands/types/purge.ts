import { ContentTypeRepository, recordInLedger } from '@crombolo/data'
import { backupBefore, bootstrapDatabase } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { needsType } from '../../support/acting.ts'
import { backupTaken } from '../../support/flags.ts'
import { siteConfig } from '../../support/site.ts'
import { needSchemaDir } from '../../support/types.ts'

export default class TypesPurge extends BaseCommand {
  static override summary =
    'delete properties, types and data types retired more than N days ago, with their values'
  static override description =
    'A property an open workspace still has is kept, with its values, and named with the workspace: it goes at the next purge once that workspace is published or discarded.'
  static override aliases = ['schema:purge']
  static override deprecateAliases = true
  static override flags = {
    'older-than': Flags.integer({
      summary: 'how long, in days, a property, type or data type must have been retired',
      required: true,
      min: 0,
    }),
    'backup-taken': backupTaken,
  }
  static override audit = { category: 'schema', action: 'Purge', entityType: 'Schema' } as const
  static override access = 'site' as const
  static override section = ['code', 'members'] as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'bounded',
    outputFields: [
      { name: 'purged', type: 'array', items: { type: 'string' } },
      {
        name: 'kept',
        type: 'array',
        items: { type: 'object' },
        description: 'each property kept, and the open workspaces that still have it',
      },
      { name: 'backup', type: 'string', nullable: true },
      { name: 'changed', type: 'boolean' },
    ],
    errors: ['not_found', 'refused'],
  } as const

  async run() {
    const { flags } = await this.parse(TypesPurge)
    for (const member of [false, true]) needsType(member)
    const days = flags['older-than']
    const config = await siteConfig()
    needSchemaDir(config)
    // Story 382: a site may hold a purge back until its retirement is so many days old.
    if (days < config.purgeAfterDays)
      this.fail(
        'refused',
        `This site purges only what was retired at least ${config.purgeAfterDays} day(s) ago.`,
        `Run it with --older-than ${config.purgeAfterDays} or more.`,
      )
    const backup = await backupBefore(config, {
      reason: 'purge',
      backupTaken: flags['backup-taken'],
    })
    if (backup.path) this.progress(`  backup   ${backup.path}`)
    const { db } = await bootstrapDatabase(config)
    try {
      const before = new Date(Date.now() - days * 86_400_000)
      const started = performance.now()
      const types = new ContentTypeRepository(db)
      const purged = (await types.purgeRetired(before)).map((p) =>
        p.dataType ? `data type ${p.type}` : p.alias ? `${p.type}.${p.alias}` : p.type,
      )
      for (const name of purged) this.say(`  purged   ${name}`)
      const kept = (await types.retiredInWorkspaces(before)).map(({ type, alias, workspaces }) => ({
        field: `${type}.${alias}`,
        workspaces,
      }))
      for (const { field, workspaces } of kept) {
        const named = workspaces.map((name) => `"${name}"`).join(', ')
        this.say(
          `  kept     ${field}: ${workspaces.length === 1 ? `the workspace ${named} still has it` : `the workspaces ${named} still have it`}`,
        )
      }
      if (purged.length === 0 && kept.length === 0)
        this.say(`Nothing retired more than ${days} day(s) ago.`)
      if (purged.length > 0)
        await recordInLedger(db, {
          name: `purge ${purged.join(', ')}`,
          kind: 'contract',
          durationMs: Math.round(performance.now() - started),
          appliedBy: config.nodeId,
          note: `--older-than ${days}`,
        })
      return { purged, kept, backup: backup.path ?? null, changed: purged.length > 0 }
    } finally {
      await db.close()
    }
  }
}
