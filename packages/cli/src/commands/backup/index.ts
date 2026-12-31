import { BACKUPS_KEPT, writeBackup } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { describeBytes, here } from '../../support/describe.ts'
import { restoreSays, siteConfig } from '../../support/site.ts'

export default class Backup extends BaseCommand {
  static override summary = 'back up this site: its database, users and settings, files and media'
  static override description = [
    `One file in backups/ (CROMBOLO_BACKUPS_DIR), the newest ${BACKUPS_KEPT} kept. \`crombolo restore\` puts one back.`,
    "Media kept in S3 or Azure is not copied. The secret key stays in .env, and isn't in the file.",
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> backup --note "before the redesign"',
    '<%= config.bin %> backup list',
  ]
  static override flags = {
    note: Flags.string({
      summary: 'what it is for, as `backup list` shows it',
      helpValue: '<text>',
    }),
    keep: Flags.integer({
      summary: `how many backups to keep, this one included (${BACKUPS_KEPT})`,
      min: 1,
      helpValue: '<n>',
    }),
  }
  static override access = 'none' as const
  static override partlyRestored = true
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'name', type: 'string' },
      { name: 'path', type: 'string' },
      { name: 'note', type: 'string' },
      { name: 'createdAt', type: 'string' },
      { name: 'bytes', type: 'integer' },
      { name: 'files', type: 'integer' },
      { name: 'media', type: 'string', enum: ['copied', 'elsewhere'] },
      { name: 'mediaFiles', type: 'integer' },
      { name: 'removed', type: 'array', items: { type: 'string' } },
    ],
    errors: ['refused'],
  } as const

  async run() {
    const { flags } = await this.parse(Backup)
    const config = await siteConfig({ partlyRestored: true })
    const restoring = await restoreSays(config)
    if (restoring) this.warning(`  ${restoring}`)
    const written = await writeBackup(config, {
      note: restoring ? `partly restored, ${flags.note?.trim() || 'backup'}` : flags.note,
      keep: flags.keep,
    })
    const bytes = Bun.file(written.path).size
    const { manifest } = written
    this.say(`  wrote    ${here(written.path)}  (${describeBytes(bytes)})`)
    this.say(
      `  database ${manifest.dialect === 'sqlite' ? 'SQLite' : `Postgres ${manifest.database.major}`}`,
    )
    this.say(`  files    ${written.files} file(s)`)
    this.say(
      `  media    ${manifest.media === 'copied' ? `${written.media} file(s)` : 'kept in its own storage, not copied'}`,
    )
    if (written.ignored) this.say('  ignored  backups/, added to .gitignore')
    for (const name of written.pruned)
      this.say(`  removed  ${name}  (keeping the newest ${flags.keep ?? BACKUPS_KEPT})`)
    return {
      name: written.name,
      path: written.path,
      note: manifest.note,
      createdAt: manifest.createdAt,
      bytes,
      files: written.files,
      media: manifest.media,
      mediaFiles: written.media,
      removed: written.pruned,
    }
  }
}
