import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import * as ops from '../../operations/commands.ts'
import { signedInPerson } from '../../support/acting.ts'
import { dryRun, many, parseResolutions } from '../../support/flags.ts'
import { peopleFileRemote } from '../../support/people-file.ts'
import { passphraseForPeople } from '../../support/prompt.ts'
import { profileFlags } from '../../support/remote.ts'
import { siteConfig } from '../../support/site.ts'

/** Story 479: a users file applied, creating users unless told to update them too. */
export default class UsersImport extends BaseCommand {
  static override summary = 'apply a users file: add its users, and update them with --update'
  static override description = [
    'Only a users file, written by `crombolo users export`, is read. Its user groups and users are checked against this site first, and nothing is written while anything is blocking: a user whose login or e-mail another user here has, or a result with no enabled administrator.',
    'By default it only adds: a user already here is left as they are. --update lets them take the file’s details; one whose password, e-mail or disabled flag changes is signed out. A user group here keeps its rights either way. A clash is answered with --resolve <key>=skip, or with take-bundle under --update. The administrator running it is never changed by it.',
    '--dry-run says what it would do and changes nothing. `crombolo users revert <run>` undoes an import.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> users import users.tgz --dry-run',
    '<%= config.bin %> users import users.tgz --update --profile production',
  ]
  static override args = {
    file: Args.string({ description: 'the users file', required: true }),
  }
  static override flags = {
    update: Flags.boolean({ summary: 'users already here take the file’s details' }),
    'dry-run': dryRun,
    resolve: many(
      'answer a clash: <key>=skip, or <key>=take-bundle with --update',
      '<key>=skip|take-bundle',
    ),
    'resolve-all': Flags.string({
      summary: 'answer every clash the same way',
      options: ['skip', 'take-bundle'],
    }),
    ...profileFlags,
  }
  static override audit = { category: 'user', action: 'Import', entityType: 'Users file' } as const
  static override access = 'site' as const
  static override section = 'users' as const
  static override adminOnly = true
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'runId', type: 'string', nullable: true },
      { name: 'dryRun', type: 'boolean' },
      { name: 'counts', type: 'object' },
      { name: 'withoutPassword', type: 'integer' },
      { name: 'signedOut', type: 'integer' },
      { name: 'outstanding', type: 'array', items: { type: 'object' } },
    ],
    errors: ['usage', 'refused', 'conflict', 'io'],
  } as const

  async run() {
    const { args, flags } = await this.parse(UsersImport)
    const passphrase = await passphraseForPeople()
    if (!passphrase)
      this.fail(
        'usage',
        'A users file is encrypted: give its passphrase (CROMBOLO_BUNDLE_PASSPHRASE).',
      )
    const resolveAll = flags['resolve-all'] as 'skip' | 'take-bundle' | undefined
    const chosen = {
      update: flags.update,
      dryRun: flags['dry-run'],
      resolutions: parseResolutions(flags.resolve),
      ...(resolveAll ? { resolveAll } : {}),
    }
    const remote = await peopleFileRemote('users', flags)
    const result: ops.UsersImportResult = remote
      ? await remote.client.json(`${remote.base}/import`, {
          method: 'POST',
          headers: {
            'content-type': 'application/gzip',
            'crombolo-passphrase': passphrase as string,
            'crombolo-options': JSON.stringify(chosen),
          },
          body: Bun.file(args.file),
        })
      : await ops.usersImport(await siteConfig(), {
          file: args.file,
          passphrase: passphrase as string,
          ...chosen,
          importer: signedInPerson()?.id,
        })
    const u = result.counts.users
    const g = result.counts.userGroups
    this.say(
      `  users    ${u.create} new, ${u.update} updated, ${u.left} already here and left${u.skip > 0 ? `, ${u.skip} left out` : ''}`,
    )
    if (g.create + g.kept > 0)
      this.say(`  groups   ${g.create} new, ${g.kept} already here, keeping their rights`)
    if (result.signedOut > 0) this.say(`  ${result.signedOut} user(s) changed and signed out`)
    if (result.withoutPassword > 0)
      this.say(
        `  ${result.withoutPassword} new user(s) have no password: send them a link with \`crombolo users reset-password\``,
      )
    for (const finding of result.findings)
      if (finding.code === 'importer-kept') this.say(`  you      ${finding.message}`)
    for (const finding of result.outstanding) this.warning(`  ${finding.code}  ${finding.message}`)
    const output = {
      runId: result.runId ?? null,
      dryRun: result.dryRun,
      counts: result.counts,
      withoutPassword: result.withoutPassword,
      signedOut: result.signedOut,
      outstanding: result.outstanding,
    }
    if (result.outstanding.length > 0)
      this.fail(
        'conflict',
        'Nothing was written: answer what is outstanding first.',
        'Answer each clash with --resolve <key>=skip, and keep an enabled administrator.',
        output,
      )
    if (result.dryRun) this.say('\n  Nothing was changed: that is what importing it would do.')
    else if (result.runId)
      this.say(`  run      ${result.runId} (undo with \`crombolo users revert ${result.runId}\`)`)
    return output
  }
}
