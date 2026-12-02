import { resolve } from 'node:path'
import { packageNameFor } from '@crombolo/transfer'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import * as ops from '../../operations/commands.ts'
import { problemOf } from '../../remote/client.ts'
import { here } from '../../support/describe.ts'
import { many } from '../../support/flags.ts'
import { membersFileRemote } from '../../support/members-file.ts'
import { passphraseToSeal } from '../../support/prompt.ts'
import { profileFlags } from '../../support/remote.ts'
import { siteConfig } from '../../support/site.ts'

/** Story 477: the site's member groups and members in a sealed file of their own. */
export default class MembersExport extends BaseCommand {
  static override summary = "write the site's member groups and members to an encrypted file"
  static override description = [
    'A members file holds member groups and members alone, always encrypted under a passphrase (asked for, or CROMBOLO_BUNDLE_PASSPHRASE). It is applied with `crombolo members import`, and nothing else reads it.',
    'Passwords stay behind unless --with-passwords: without them a member signs in through a provider or sets a new password. --group carries those groups and their members, with their memberships of those groups only. --anonymise replaces e-mail, username and name, leaves out sign-in links, and clears the values of properties the member type marks sensitive.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> members export --out members.tgz',
    '<%= config.bin %> members export --group Subscribers --anonymise --out test-members.tgz',
  ]
  static override flags = {
    out: Flags.string({ summary: 'the file to write', helpValue: '<file.tgz>' }),
    group: many('only this member group and its members; repeatable', '<name>'),
    'with-passwords': Flags.boolean({
      summary: "members' password hashes, encrypted with the rest",
    }),
    anonymise: Flags.boolean({
      summary: 'replace e-mail, username and name, and clear sensitive values',
    }),
    ...profileFlags,
  }
  static override audit = {
    category: 'member',
    action: 'Export',
    entityType: 'Members file',
  } as const
  static override access = 'site' as const
  static override section = 'members' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'out', type: 'string' },
      { name: 'memberGroups', type: 'integer', nullable: true },
      { name: 'members', type: 'integer', nullable: true },
      { name: 'passwords', type: 'boolean' },
      { name: 'anonymised', type: 'boolean' },
    ],
    errors: ['usage', 'refused', 'io'],
  } as const

  async run() {
    const { flags } = await this.parse(MembersExport)
    if (flags.anonymise && flags['with-passwords'])
      this.fail('usage', 'An anonymised file carries no passwords: leave out --with-passwords.')
    const remote = await membersFileRemote(flags)
    if (remote) {
      const out = resolve(flags.out ?? `members-${new Date().toISOString().slice(0, 10)}.tgz`)
      const response = await remote.client.api(`${remote.base}/export`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          passphrase: await passphraseToSeal(),
          groups: flags.group,
          withPasswords: flags['with-passwords'],
          anonymise: flags.anonymise,
        }),
      })
      if (!response.ok) throw await problemOf(response)
      await Bun.write(out, await response.arrayBuffer())
      this.say(`  wrote    ${here(out)}, from the hosted site`)
      return { out: here(out), passwords: flags['with-passwords'], anonymised: flags.anonymise }
    }
    const config = await siteConfig()
    const out = resolve(
      flags.out ??
        `${packageNameFor(`${config.siteName}-members`)}-${new Date().toISOString().slice(0, 10)}.tgz`,
    )
    const result = await ops.membersExport(config, {
      out,
      passphrase: await passphraseToSeal(),
      groups: flags.group,
      withPasswords: flags['with-passwords'],
      anonymise: flags.anonymise,
    })
    this.say(`  wrote    ${here(result.out)}`)
    this.say(
      `  members  ${result.members} member(s) in ${result.memberGroups} group(s), encrypted${result.passwords ? ', with passwords' : ', without passwords'}${result.anonymised ? ', anonymised' : ''}`,
    )
    return { ...result, out: here(result.out) }
  }
}
