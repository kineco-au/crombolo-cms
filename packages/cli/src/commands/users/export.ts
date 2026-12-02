import { resolve } from 'node:path'
import { packageNameFor } from '@crombolo/transfer'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import * as ops from '../../operations/commands.ts'
import { problemOf } from '../../remote/client.ts'
import { here } from '../../support/describe.ts'
import { many } from '../../support/flags.ts'
import { peopleFileRemote } from '../../support/people-file.ts'
import { passphraseToSeal } from '../../support/prompt.ts'
import { profileFlags } from '../../support/remote.ts'
import { siteConfig } from '../../support/site.ts'

/** Story 479: the site's user groups and users in a sealed file of their own. */
export default class UsersExport extends BaseCommand {
  static override summary =
    "write the site's back-office users and user groups to an encrypted file"
  static override description = [
    'A users file holds back-office users and user groups alone, always encrypted under a passphrase (asked for, or CROMBOLO_BUNDLE_PASSPHRASE). It is applied with `crombolo users import`, and nothing else reads it.',
    'Passwords stay behind unless --with-passwords: without them a user sets one from a link `crombolo users reset-password` sends. --group carries those user groups, by alias, and their users, with their memberships of those groups only. --anonymise replaces e-mail, login and name, and carries no passwords.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> users export --out users.tgz',
    '<%= config.bin %> users export --group editor --anonymise --out test-users.tgz',
  ]
  static override flags = {
    out: Flags.string({ summary: 'the file to write', helpValue: '<file.tgz>' }),
    group: many('only this user group, by alias, and its users; repeatable', '<alias>'),
    'with-passwords': Flags.boolean({
      summary: "users' password hashes, encrypted with the rest",
    }),
    anonymise: Flags.boolean({
      summary: 'replace e-mail, login and name',
    }),
    ...profileFlags,
  }
  static override audit = {
    category: 'user',
    action: 'Export',
    entityType: 'Users file',
  } as const
  static override access = 'site' as const
  static override section = 'users' as const
  static override adminOnly = true
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'out', type: 'string' },
      { name: 'userGroups', type: 'integer', nullable: true },
      { name: 'users', type: 'integer', nullable: true },
      { name: 'passwords', type: 'boolean' },
      { name: 'anonymised', type: 'boolean' },
    ],
    errors: ['usage', 'refused', 'io'],
  } as const

  async run() {
    const { flags } = await this.parse(UsersExport)
    if (flags.anonymise && flags['with-passwords'])
      this.fail('usage', 'An anonymised file carries no passwords: leave out --with-passwords.')
    const remote = await peopleFileRemote('users', flags)
    if (remote) {
      const out = resolve(flags.out ?? `users-${new Date().toISOString().slice(0, 10)}.tgz`)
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
        `${packageNameFor(`${config.siteName}-users`)}-${new Date().toISOString().slice(0, 10)}.tgz`,
    )
    const result = await ops.usersExport(config, {
      out,
      passphrase: await passphraseToSeal(),
      groups: flags.group,
      withPasswords: flags['with-passwords'],
      anonymise: flags.anonymise,
    })
    this.say(`  wrote    ${here(result.out)}`)
    this.say(
      `  users    ${result.users} user(s) in ${result.userGroups} group(s), encrypted${result.passwords ? ', with passwords' : ', without passwords'}${result.anonymised ? ', anonymised' : ''}`,
    )
    return { ...result, out: here(result.out) }
  }
}
