import { bootstrapDatabase, schemaRefusal, syncSchemaDirectory } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { needsType } from '../../support/acting.ts'
import { describeSync, printProblems, problemsOf } from '../../support/describe.ts'
import { siteConfig } from '../../support/site.ts'
import { needSchemaDir, recordFiles, sayToRestart, serversField } from '../../support/types.ts'

export default class TypesSync extends BaseCommand {
  static override summary = "apply the site's definitions to its database"
  static override aliases = ['schema:sync']
  static override deprecateAliases = true
  static override flags = {
    'force-retire-types': Flags.boolean({
      summary: 'retire a type the files no longer have even though content uses it',
    }),
  }
  static override audit = { category: 'schema', action: 'Sync', entityType: 'Schema' } as const
  static override access = 'site' as const
  static override section = ['code', 'members'] as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      {
        name: 'action',
        type: 'string',
        enum: ['applied', 'would-apply', 'skipped-same', 'skipped-older', 'refused'],
      },
      { name: 'changed', type: 'boolean' },
      { name: 'summary', type: 'string' },
      { name: 'problems', type: 'array', items: { type: 'object' } },
      serversField,
    ],
    errors: ['not_found', 'refused'],
  } as const

  async run() {
    const { flags } = await this.parse(TypesSync)
    for (const member of [false, true]) needsType(member)
    const config = await siteConfig()
    needSchemaDir(config)
    const { db } = await bootstrapDatabase(config)
    try {
      const report = await syncSchemaDirectory(
        db,
        config,
        { nodeId: config.nodeId, revision: config.schemaRevision },
        { forceRetireTypes: flags['force-retire-types'] },
      )
      const problems = problemsOf(report.problems, config.schemaDir)
      if (problems.length > 0) printProblems(this, problems)
      const summary = describeSync(report)
      if (report.action === 'refused')
        this.fail(
          'refused',
          report.lost
            ? `The schema was not applied: ${schemaRefusal(report)}`
            : `The schema was not applied: ${summary}.`,
          undefined,
          problems,
        )
      this.say(summary)
      if (report.action !== 'skipped-older') await recordFiles(this, db, config)
      return {
        action: report.action,
        changed: report.action === 'applied',
        summary,
        problems,
        servers: report.action === 'applied' ? await sayToRestart(this, db) : [],
      }
    } finally {
      await db.close()
    }
  }
}
