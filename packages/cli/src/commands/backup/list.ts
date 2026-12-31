import { listBackups } from '@crombolo/server'
import { BaseCommand } from '../../base.ts'
import { describeBytes, here } from '../../support/describe.ts'
import { restoreSays, siteConfig } from '../../support/site.ts'

export default class BackupList extends BaseCommand {
  static override summary = "this site's backups, newest first"
  static override description =
    'Those `crombolo backup` wrote, and those taken before an upgrade, an import, a purge or a restore.'
  static override access = 'none' as const
  static override partlyRestored = true
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      { name: 'name', type: 'string' },
      { name: 'path', type: 'string' },
      { name: 'createdAt', type: 'string' },
      { name: 'note', type: 'string' },
      { name: 'bytes', type: 'integer' },
      { name: 'dialect', type: 'string', enum: ['sqlite', 'postgres'] },
      { name: 'cromboloVersion', type: 'string' },
    ],
  } as const

  async run() {
    await this.parse(BackupList)
    const config = await siteConfig({ partlyRestored: true })
    const restoring = await restoreSays(config)
    if (restoring) this.warning(`  ${restoring}`)
    const backups = await listBackups(config.backupsDir)
    if (backups.length === 0) this.say(`No backups in ${here(config.backupsDir)} yet.`)
    for (const backup of backups)
      this.say(`  ${backup.name}  ${describeBytes(backup.bytes).padStart(7)}  ${backup.note}`)
    return backups
  }
}
