import { BaseCommand } from '../../base.ts'
import * as ops from '../../operations/commands.ts'
import { page, pageFlags, pagination } from '../../support/flags.ts'
import { membersFileRemote } from '../../support/members-file.ts'
import { profileFlags } from '../../support/remote.ts'
import { siteConfig } from '../../support/site.ts'

/** Story 477: the members files imported here and their reverts, newest first. */
export default class MembersRuns extends BaseCommand {
  static override summary = 'the members files imported here and their reverts, newest first'
  static override flags = { ...pageFlags(20), ...profileFlags }
  static override access = 'site' as const
  static override section = 'members' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'unbounded',
    pagination,
    fieldsArg: '--fields',
    outputFields: [
      { name: 'id', type: 'string' },
      { name: 'startedAt', type: 'string' },
      { name: 'direction', type: 'string' },
      { name: 'status', type: 'string' },
      { name: 'people', type: 'integer' },
      { name: 'file', type: 'string', nullable: true },
      { name: 'appliedBy', type: 'string', nullable: true },
    ],
  } as const

  async run() {
    const { flags } = await this.parse(MembersRuns)
    const remote = await membersFileRemote(flags)
    const { items: runs, total } = remote
      ? await remote.client.json<{
          items: Array<Omit<ops.MembersRunRow, 'startedAt'> & { startedAt: string }>
          total: number
        }>(`${remote.base}/runs?limit=${flags.limit}&offset=${flags.offset}`)
      : await ops.membersRuns(await siteConfig(), flags.offset, flags.limit)
    if (runs.length === 0) this.say('No members file has been imported there.')
    const items = runs.map((run) => ({
      id: run.id,
      startedAt: new Date(run.startedAt).toISOString(),
      direction: run.direction,
      status: run.status,
      people: run.nodeCount,
      file: run.bundleLabel ?? null,
      appliedBy: run.appliedBy ?? null,
    }))
    for (const run of items)
      this.say(
        `  ${run.startedAt}  ${run.direction.padEnd(6)} ${run.status.padEnd(8)} ${run.id}  ${run.people} people${run.file ? `  (${run.file})` : ''}${run.appliedBy ? `  by ${run.appliedBy}` : ''}`,
      )
    return page(items, total, flags)
  }
}
