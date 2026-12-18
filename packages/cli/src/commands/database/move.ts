import { basename } from 'node:path'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { moveTarget, moveToPostgres } from '../../support/database-move.ts'
import { dryRun } from '../../support/flags.ts'
import { confirm } from '../../support/prompt.ts'
import { siteConfig } from '../../support/site.ts'

/** Story 638: a SQLite site moved onto Postgres in its own folder, people and history with it. */
export default class DatabaseMove extends BaseCommand {
  static override summary = 'move the site from SQLite onto an empty Postgres database'
  static override description =
    "Copies every table, the site's own too, onto the Postgres database at --url, or CROMBOLO_POSTGRES_URL, and checks each table's rows match. Then it sets CROMBOLO_DB and CROMBOLO_POSTGRES_URL in .env, keeping every other line, and renames the SQLite files *.moved: rename them back and reset .env to move back. Refused while the site runs, or when the database isn't empty; a copy that doesn't match is dropped again, leaving the site on SQLite. Asks first, unless --yes."
  static override examples = [
    '<%= config.bin %> database move --to postgres --url postgres://crombolo:crombolo@localhost:5432/riverside-bakery',
    '<%= config.bin %> database move --to postgres --dry-run',
  ]
  static override flags = {
    to: Flags.string({ required: true, options: ['postgres'], summary: 'the database to move to' }),
    url: Flags.string({
      summary: "the Postgres database's address; CROMBOLO_POSTGRES_URL when not given",
      helpValue: '<postgres url>',
    }),
    'dry-run': dryRun,
    yes: Flags.boolean({ summary: "don't ask: move it" }),
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override adminOnly = true
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      { name: 'to', type: 'string', description: 'the database, without its password' },
      {
        name: 'tables',
        type: 'array',
        description:
          'each table copied, or to copy: its owner (crombolo, site or a bundle), name and rows',
        items: {
          type: 'object',
          fields: [
            { name: 'owner', type: 'string' },
            { name: 'table', type: 'string' },
            { name: 'rows', type: 'integer' },
          ],
        },
      },
      { name: 'rows', type: 'integer', description: 'every row, in every table' },
      { name: 'moved', type: 'array', items: { type: 'string' }, description: 'the files renamed' },
      { name: 'changed', type: 'boolean' },
    ],
    errors: ['usage', 'refused', 'confirmation_required', 'unavailable', 'internal'],
  } as const

  async run() {
    const { flags } = await this.parse(DatabaseMove)
    const url = moveTarget(flags.url)
    const config = await siteConfig()
    const tablesOf = (plan: {
      places: { owner: string; tables: { table: string; rows: number }[] }[]
    }) => plan.places.flatMap((place) => place.tables.map((t) => ({ owner: place.owner, ...t })))
    const count = (tables: { rows: number }[]) => tables.reduce((sum, t) => sum + t.rows, 0)
    const result = await moveToPostgres(config, url, {
      dryRun: flags['dry-run'],
      beforeCopy: async (plan) => {
        if (!flags.yes)
          await confirm(`Move this site to ${plan.to}? [y/N]`, {
            bypass: '--yes',
            declined: 'Nothing was moved.',
          })
      },
    })
    const tables = tablesOf(result)
    const rows = count(tables)
    const named = (t: { owner: string; table: string }) =>
      t.owner === 'crombolo' ? t.table : `${t.owner}.${t.table}`
    if (flags['dry-run']) {
      this.changedNothing = true
      const filled = tables.filter((t) => t.rows > 0)
      this.say(`Would copy ${rows} rows in ${tables.length} tables to ${result.to}:`)
      for (const t of filled) this.say(`  ${named(t).padEnd(32)} ${t.rows}`)
      if (filled.length < tables.length)
        this.say(`  and ${tables.length - filled.length} empty tables`)
      return { to: result.to, tables, rows, moved: [], changed: false }
    }
    this.say(`Copied ${rows} rows in ${tables.length} tables to ${result.to}; every count matches.`)
    this.say('Set CROMBOLO_DB and CROMBOLO_POSTGRES_URL in .env.')
    const main = result.moved.find((file) => file === `${config.sqliteFile}.moved`)
    if (main)
      this.say(
        `Renamed ${basename(config.sqliteFile)} to ${basename(main)}${result.moved.length > 1 ? ', with the files beside it' : ''}.`,
      )
    return { to: result.to, tables, rows, moved: result.moved, changed: true }
  }
}
