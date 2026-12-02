import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import * as ops from '../../operations/commands.ts'
import { dryRun, many, parseResolutions } from '../../support/flags.ts'
import { membersFileRemote } from '../../support/members-file.ts'
import { passphraseForPeople } from '../../support/prompt.ts'
import { profileFlags } from '../../support/remote.ts'
import { siteConfig } from '../../support/site.ts'

/** Story 477: a members file applied, creating members unless told to update them too. */
export default class MembersImport extends BaseCommand {
  static override summary = 'apply a members file: add its members, and update them with --update'
  static override description = [
    'Only a members file, written by `crombolo members export`, is read. Its member groups and members are checked against this site first, and nothing is written while anything is blocking: a member type this site lacks, or a member whose e-mail or username another member here has.',
    'By default it only adds: a member already here is left as it is. --update lets them take the file’s details. A clash is answered with --resolve <key>=skip, or with take-bundle under --update.',
    '--dry-run says what it would do and changes nothing. --send-reset e-mails each new member who arrived without a password a link to set one. `crombolo members revert <run>` undoes an import.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> members import members.tgz --dry-run',
    '<%= config.bin %> members import members.tgz --update --send-reset',
  ]
  static override args = {
    file: Args.string({ description: 'the members file', required: true }),
  }
  static override flags = {
    update: Flags.boolean({ summary: 'members already here take the file’s details' }),
    'dry-run': dryRun,
    'send-reset': Flags.boolean({
      summary: 'e-mail new members without a password a link to set one',
    }),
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
  static override audit = {
    category: 'member',
    action: 'Import',
    entityType: 'Members file',
  } as const
  static override access = 'site' as const
  static override section = 'members' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'runId', type: 'string', nullable: true },
      { name: 'dryRun', type: 'boolean' },
      { name: 'counts', type: 'object' },
      { name: 'withoutPassword', type: 'integer' },
      { name: 'resets', type: 'object', nullable: true },
      { name: 'outstanding', type: 'array', items: { type: 'object' } },
    ],
    errors: ['usage', 'refused', 'conflict', 'io'],
  } as const

  async run() {
    const { args, flags } = await this.parse(MembersImport)
    const passphrase = await passphraseForPeople()
    if (!passphrase)
      this.fail(
        'usage',
        'A members file is encrypted: give its passphrase (CROMBOLO_BUNDLE_PASSPHRASE).',
      )
    const resolutions = parseResolutions(flags.resolve)
    const resolveAll = flags['resolve-all'] as 'skip' | 'take-bundle' | undefined
    const chosen = {
      update: flags.update,
      dryRun: flags['dry-run'],
      sendReset: flags['send-reset'],
      resolutions,
      ...(resolveAll ? { resolveAll } : {}),
    }
    const remote = await membersFileRemote(flags)
    const result: ops.MembersImportResult = remote
      ? await remote.client.json(`${remote.base}/import`, {
          method: 'POST',
          headers: {
            'content-type': 'application/gzip',
            'crombolo-passphrase': passphrase as string,
            'crombolo-options': JSON.stringify(chosen),
          },
          body: Bun.file(args.file),
        })
      : await ops.membersImport(await siteConfig(), {
          file: args.file,
          passphrase: passphrase as string,
          ...chosen,
        })
    const m = result.counts.members
    const g = result.counts.memberGroups
    this.say(
      `  members  ${m.create} new, ${m.update} updated, ${m.left} already here and left${m.skip > 0 ? `, ${m.skip} left out` : ''}`,
    )
    if (g.create + g.update > 0) this.say(`  groups   ${g.create} new, ${g.update} renamed`)
    if (result.withoutPassword > 0)
      this.say(
        `  ${result.withoutPassword} new member(s) have no password: they sign in through a provider or set one${result.resets ? '' : ' (--send-reset e-mails them a link)'}`,
      )
    if (result.resets)
      this.say(
        `  resets   ${result.resets.sent} sent${result.resets.provider > 0 ? `, ${result.resets.provider} sign in through a provider` : ''}${result.resets.failed > 0 ? `, ${result.resets.failed} not sent` : ''}`,
      )
    for (const finding of result.outstanding) this.warning(`  ${finding.code}  ${finding.message}`)
    const output = {
      runId: result.runId ?? null,
      dryRun: result.dryRun,
      counts: result.counts,
      withoutPassword: result.withoutPassword,
      resets: result.resets ?? null,
      outstanding: result.outstanding,
    }
    if (result.outstanding.length > 0)
      this.fail(
        'conflict',
        'Nothing was written: answer what is outstanding first.',
        'Add the member type here, or answer each clash with --resolve <key>=skip.',
        output,
      )
    if (result.dryRun) this.say('\n  Nothing was changed: that is what importing it would do.')
    else if (result.runId)
      this.say(`  run      ${result.runId} (undo with \`crombolo members revert ${result.runId}\`)`)
    return output
  }
}
