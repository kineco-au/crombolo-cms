import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { problemOf } from '../../remote/client.ts'
import { onSite, siteFlags, whereField, workspaceArg } from '../../support/workspace-commands.ts'

export default class ChangesSendBack extends BaseCommand {
  static override summary =
    "reject a staged workspace and write this site's changes behind its conflicts, as one change to send back to where it was made"
  static override description = [
    'The change holds every item of the changes made here behind the conflicts, and names them as what it includes. Staged where the staged changes were made, it opens a workspace of its own to settle them in; what that workspace sends back once published includes them, so it applies here.',
    'A change this site took from there, or sent back before, is not sent again. With nothing left to send it is refused, and the workspace is kept: it can still be opened to work in.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> changes send-back "Change: Spring sale" --out sent-back.tgz --profile riverside --env production',
  ]
  static override args = { workspace: workspaceArg }
  static override flags = {
    ...siteFlags,
    out: Flags.string({
      summary: 'the file to write the change to',
      helpValue: '<file.tgz>',
      required: true,
    }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'out', type: 'string' }, { name: 'sha256', type: 'string' }],
    errors: ['usage', 'auth', 'not_found', 'refused', 'conflict'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ChangesSendBack)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const answered = await site.call('POST', `workspaces/${chosen?.key}/send-back`)
      if (!answered.ok) {
        const problem = await problemOf(answered)
        this.fail(
          answered.status === 409
            ? 'conflict'
            : answered.status === 403
              ? 'auth'
              : answered.status === 404
                ? 'not_found'
                : 'refused',
          problem.message,
        )
      }
      const bytes = new Uint8Array(await answered.arrayBuffer())
      const out = resolve(flags.out)
      writeFileSync(out, bytes)
      const sha256 = answered.headers.get('crombolo-sha256') ?? ''
      this.say(`  rejected "${chosen?.name}" and wrote what goes back to ${flags.out}`)
      return { out, sha256 }
    })
  }
}
