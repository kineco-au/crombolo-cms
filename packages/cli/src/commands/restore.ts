import {
  type BackupEntry,
  BackupRefusedError,
  findBackup,
  listBackups,
  type RunningServer,
  readBackupManifest,
  restoreBackup,
  restoreProblem,
  serversRunning,
} from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../base.ts'
import { here } from '../support/describe.ts'
import { confirm } from '../support/prompt.ts'
import { siteConfig } from '../support/site.ts'
import { readSupervisor } from '../support/supervise.ts'

export default class Restore extends BaseCommand {
  static override summary = 'put a backup back: the database, users and settings, files and media'
  static override description = [
    'Takes a backup of the site as it is first, so `crombolo restore --last` undoes a restore.',
    'Refused while `crombolo start` serves the site: stop it first. Names any other server still running. Asks first, unless --yes.',
  ].join('\n\n')
  static override examples = ['<%= config.bin %> restore --last', '<%= config.bin %> backup list']
  static override args = {
    backup: Args.string({ description: 'the backup: `crombolo backup list` lists them' }),
  }
  static override flags = {
    last: Flags.boolean({ summary: 'the newest backup' }),
    yes: Flags.boolean({ summary: "don't ask: replace the site" }),
    keep: Flags.integer({
      summary: 'how many backups to keep, the one taken first included',
      min: 1,
      helpValue: '<n>',
    }),
  }
  static override audit = { category: 'system', action: 'Restore' } as const
  static override access = 'none' as const
  static override partlyRestored = true
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      { name: 'restored', type: 'string' },
      {
        name: 'servers',
        type: 'array',
        items: { type: 'string' },
        description: 'the servers still running as it was put back',
      },
      { name: 'before', type: 'string', description: 'the backup of the site as it was' },
      {
        name: 'partly',
        type: 'string',
        nullable: true,
        description: 'where an earlier restore was stopped, the backup of what it left',
      },
      { name: 'files', type: 'integer' },
      { name: 'media', type: 'string', enum: ['copied', 'elsewhere'] },
      { name: 'mediaFiles', type: 'integer' },
      { name: 'secretKeyChanged', type: 'boolean' },
    ],
    errors: ['usage', 'refused', 'not_found', 'confirmation_required'],
  } as const

  async run() {
    const { args, flags } = await this.parse(Restore)
    if (args.backup && flags.last) this.fail('usage', 'Name a backup or pass --last, not both.')
    if (!args.backup && !flags.last)
      this.fail(
        'usage',
        'Which backup? Name one, or pass --last for the newest.',
        '`crombolo backup list` lists them.',
      )
    const config = await siteConfig({ partlyRestored: true })
    let backup: BackupEntry
    if (flags.last) {
      const [newest] = await listBackups(config.backupsDir)
      if (!newest) this.fail('not_found', `There are no backups in ${here(config.backupsDir)}.`)
      backup = newest
    } else {
      try {
        backup = await findBackup(config, args.backup as string)
      } catch (error) {
        if (error instanceof BackupRefusedError)
          this.fail('not_found', error.message, '`crombolo backup list` lists them.')
        throw error
      }
    }
    this.auditKey = backup.name
    const problem = restoreProblem(config, await readBackupManifest(backup.path))
    if (problem) this.fail('refused', problem)
    const serving = readSupervisor(config.siteDir)
    if (serving)
      this.fail(
        'refused',
        `The site is running on port ${serving.port}: stop it first, then restore.`,
        'Press Ctrl+C where `crombolo start` runs.',
      )
    this.say(`Restoring ${backup.name}: ${backup.note}, taken ${backup.createdAt}.`)
    const asked = await serversRunning(config)
    this.#running(asked)
    if (!flags.yes)
      await confirm(`  Replace this site's database, files and media with it? [y/N]`, {
        bypass: '--yes',
      })
    const result = await restoreBackup(config, backup, {
      keep: flags.keep,
    })
    this.#running(
      result.servers.filter(({ nodeId }) => !asked.some((other) => other.nodeId === nodeId)),
    )
    this.say(`  backup   ${here(result.before.path)}  (the site as it was)`)
    const partly = result.partly === 'damaged' ? undefined : result.partly
    if (partly) this.say(`  backup   ${here(partly.path)}  (as the stopped restore left it)`)
    if (result.partly === 'damaged')
      this.warning('  The stopped restore left the database damaged: no backup was taken of that.')
    for (const name of (partly ?? result.before).pruned) this.say(`  removed  ${name}`)
    this.say(
      `  database ${config.dialect === 'sqlite' ? 'SQLite' : 'Postgres'}, users and settings`,
    )
    this.say(`  files    ${result.files} file(s)`)
    this.say(
      `  media    ${result.media === 'copied' ? `${result.mediaFiles} file(s)` : 'kept in its own storage, left as it is'}`,
    )
    if (result.secretKeyChanged)
      this.warning(
        '  The secret key in .env is not the one this backup was taken with: put that one back, or sealed settings will not read.',
      )
    this.say(
      result.partly
        ? `Restored ${backup.name}.${
            result.before.name === backup.name
              ? ''
              : ` \`crombolo restore ${result.before.name}\` has the site as it was.`
          }`
        : `Restored ${backup.name}. \`crombolo restore --last\` undoes it.`,
    )
    return {
      restored: result.restored,
      servers: result.servers.map(({ nodeId }) => nodeId),
      before: result.before.name,
      partly: partly?.name ?? null,
      files: result.files,
      media: result.media,
      mediaFiles: result.mediaFiles,
      secretKeyChanged: result.secretKeyChanged,
    }
  }

  #running(servers: readonly RunningServer[]): void {
    if (servers.length === 0) return
    const named = servers.map(({ nodeId, role }) => (role ? `${nodeId} (${role})` : nodeId))
    this.warning(
      `  Still running: ${named.join(', ')}. Each shows the restored site within a minute; what is saved as it is restored may be lost.`,
    )
  }
}
