import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { onSite, siteFlags, whereField, workspaceArg } from '../../support/workspace-commands.ts'
import {
  needsHolds,
  requestCall,
  type ShownWorkspaceRequest,
  workspaceRequestFields,
  workspaceRequestLines,
} from '../../support/workspace-requests.ts'

/** Sends a workspace for approval as one request (story 664). */
export default class WorkspaceSend extends BaseCommand {
  static override summary =
    'send a workspace for approval: the last approval publishes it, unless it is held'
  static override description =
    'Every workflow covering anything in it approves it, side by side. It is checked first as one being published is, and refused naming what to settle. Once sent it is read only until it is decided, sent back or withdrawn. --at publishes what it publishes at that time instead of when it is published. --hold leaves it approved at its last approval, to be published with `workspace publish`. A workspace no workflow covers is published instead. --without-approval skips a workflow that lets you, which is recorded; with every one skipped it is published at once. --dry-run makes the same checks and sends nothing.'
  static override examples = [
    '<%= config.bin %> workspace send "Spring sale" --note "Ready for launch"',
    '<%= config.bin %> workspace send "Spring sale" --at 2027-03-01T09:00:00Z',
    '<%= config.bin %> workspace send "Spring sale" --hold',
    '<%= config.bin %> workspace send "Spring sale" --dry-run',
    '<%= config.bin %> workspace send "Spring sale" --without-approval "Editorial review"',
  ]
  static override args = { workspace: workspaceArg }
  static override flags = {
    ...siteFlags,
    note: Flags.string({ summary: 'what you say to the approvers', helpValue: '<text>' }),
    at: Flags.string({
      summary: 'when what it publishes goes live, as an ISO date and time',
      helpValue: '<time>',
    }),
    hold: Flags.boolean({ summary: 'hold it once approved, rather than publish it' }),
    'dry-run': Flags.boolean({ summary: 'make the checks sending makes, sending nothing' }),
    'without-approval': Flags.string({
      summary: 'a workflow to skip, by its name or alias, where it lets you; repeatable',
      multiple: true,
      helpValue: '<workflow>',
    }),
    'accept-lossy': Flags.string({
      summary: 'a change that loses data, removes or renames, by its id or kind; repeatable',
      multiple: true,
      helpValue: '<item>',
    }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [whereField, ...workspaceRequestFields],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceSend)
    const at = flags.at ? new Date(flags.at) : undefined
    if (at && Number.isNaN(at.getTime()))
      throw new CliError(
        'usage',
        'Give --at as an ISO date and time, such as 2027-03-01T09:00:00Z.',
      )
    const asked = {
      ...(flags.note ? { note: flags.note } : {}),
      ...(at ? { at: at.toISOString() } : {}),
      accept: flags['accept-lossy'] ?? [],
      ...(flags.hold ? { hold: true } : {}),
      ...(flags['without-approval'] ? { skip: flags['without-approval'] } : {}),
    }
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      if (flags.hold) needsHolds(site)
      if (flags['dry-run']) {
        const checked = await requestCall<{
          workflows: Array<{ alias: string; name: string; maySkip: boolean }>
        }>(site, 'POST', `workspaces/${chosen?.key}/send`, { ...asked, check: true })
        this.changedNothing = true
        const skipped = new Set(flags['without-approval']?.map((w) => w.toLowerCase()) ?? [])
        const isSkipped = (w: { alias: string; name: string }) =>
          skipped.has(w.alias.toLowerCase()) || skipped.has(w.name.toLowerCase())
        const names = checked.workflows.filter((w) => !isSkipped(w)).map((w) => w.name)
        this.say(
          names.length > 0
            ? `  ${chosen?.name}  would be sent to ${names.join(', ')}`
            : `  ${chosen?.name}  would be published`,
        )
        for (const w of checked.workflows.filter(isSkipped)) this.say(`    ${w.name}  skipped`)
        return {
          workspace: { key: chosen?.key, name: chosen?.name },
          workflows: checked.workflows.map((workflow) => ({ workflow })),
        }
      }
      const sent = await requestCall<ShownWorkspaceRequest>(
        site,
        'POST',
        `workspaces/${chosen?.key}/send`,
        asked,
      )
      for (const line of workspaceRequestLines(sent)) this.say(line)
      return sent
    })
  }
}
