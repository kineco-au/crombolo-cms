import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import * as ops from '../../operations/commands.ts'
import { peopleFileRemote } from '../../support/people-file.ts'
import { profileFlags } from '../../support/remote.ts'
import { siteConfig } from '../../support/site.ts'

/** Story 479: a users file's import undone, as people always are. */
export default class UsersRevert extends BaseCommand {
  static override summary = 'undo a users file’s import: remove what it created'
  static override description =
    'The users and user groups the import created are removed, users first. Those it changed keep the file’s details, and are said: people have no history to go back to. `crombolo users runs` lists the runs.'
  static override args = {
    run: Args.string({ description: 'the run, from `crombolo users runs`', required: true }),
  }
  static override flags = { ...profileFlags }
  static override audit = {
    category: 'user',
    action: 'Revert',
    entityType: 'Users file',
  } as const
  static override access = 'site' as const
  static override section = 'users' as const
  static override adminOnly = true
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'runId', type: 'string', nullable: true },
      { name: 'removed', type: 'array', items: { type: 'string' } },
      { name: 'kept', type: 'array', items: { type: 'string' } },
    ],
    errors: ['not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(UsersRevert)
    const remote = await peopleFileRemote('users', flags)
    const result: Awaited<ReturnType<typeof ops.usersRevert>> = remote
      ? await remote.client.json(`${remote.base}/runs/${encodeURIComponent(args.run)}/revert`, {
          method: 'POST',
        })
      : await ops.usersRevert(await siteConfig(), args.run)
    const kept = result.check.findings
      .filter((finding) => finding.code === 'person-kept')
      .map((finding) => finding.subjectKey)
    if (!result.runId)
      this.fail(
        'refused',
        'Nothing was undone.',
        result.check.outstanding.map((f) => f.message).join('; '),
      )
    this.say(`  removed  ${result.removed.length} user(s) and group(s) the import created`)
    if (kept.length > 0)
      this.say(`  kept     ${kept.length} the import changed, with the file's details`)
    this.say(`  run      ${result.runId}`)
    return { runId: result.runId ?? null, removed: result.removed, kept }
  }
}
