import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import {
  choiceFlag,
  choicesOf,
  type RecordedChoice,
  sayChoices,
} from '../../support/merge-choices.ts'
import { onSite, siteFlags, whereField, workspaceArg } from '../../support/workspace-commands.ts'
import {
  requestCall,
  type ShownWorkspaceRequest,
  workspaceRequestFields,
  workspaceRequestLines,
} from '../../support/workspace-requests.ts'

/** Sends a workspace for approval as one request (story 664). */
export default class WorkspaceSend extends BaseCommand {
  static override summary = 'send a workspace for approval: the last approval merges it'
  static override description =
    'Every workflow covering anything in it approves it, side by side. It is checked as a merge would be first, and refused naming what to settle. Once sent it is read only until it is decided, sent back or withdrawn. --at publishes what it publishes at that time instead of at the merge. A workspace no workflow covers is merged instead. --without-approval skips a workflow that lets you, which is recorded; with every one skipped it is merged at once. --dry-run makes the same checks and sends nothing.'
  static override examples = [
    '<%= config.bin %> workspace send "Spring sale" --note "Ready for launch"',
    '<%= config.bin %> workspace send "Spring sale" --at 2027-03-01T09:00:00Z',
    '<%= config.bin %> workspace send "Spring sale" --dry-run',
    '<%= config.bin %> workspace send "Spring sale" --without-approval "Editorial review"',
    '<%= config.bin %> workspace send "Spring sale" --choice releases.release=wait',
  ]
  static override args = { workspace: workspaceArg }
  static override flags = {
    ...siteFlags,
    note: Flags.string({ summary: 'what you say to the approvers', helpValue: '<text>' }),
    at: Flags.string({
      summary: 'when what it publishes goes live, as an ISO date and time',
      helpValue: '<time>',
    }),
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
    choice: choiceFlag,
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
      ...(flags['without-approval'] ? { skip: flags['without-approval'] } : {}),
      ...(choicesOf(flags.choice) ? { choices: choicesOf(flags.choice) } : {}),
    }
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      if (flags['dry-run']) {
        const checked = await requestCall<{
          workflows: Array<{ alias: string; name: string; maySkip: boolean }>
          choices?: Array<{
            key: string
            label: string
            options: Array<{ key: string; label: string }>
            default: string
          }>
        }>(site, 'POST', `workspaces/${chosen?.key}/send`, { ...asked, check: true })
        this.changedNothing = true
        const skipped = new Set(flags['without-approval']?.map((w) => w.toLowerCase()) ?? [])
        const isSkipped = (w: { alias: string; name: string }) =>
          skipped.has(w.alias.toLowerCase()) || skipped.has(w.name.toLowerCase())
        const names = checked.workflows.filter((w) => !isSkipped(w)).map((w) => w.name)
        this.say(
          names.length > 0
            ? `  ${chosen?.name}  would be sent to ${names.join(', ')}`
            : `  ${chosen?.name}  would be merged`,
        )
        for (const w of checked.workflows.filter(isSkipped)) this.say(`    ${w.name}  skipped`)
        // Story 696: each choice as its merge would take it.
        const given = asked.choices ?? {}
        const choices: RecordedChoice[] = (checked.choices ?? []).map((c) => {
          const option = given[c.key] ?? c.default
          return {
            key: c.key,
            label: c.label,
            option,
            optionLabel: c.options.find((o) => o.key === option)?.label ?? option,
            default: given[c.key] === undefined,
          }
        })
        sayChoices(this, choices)
        return {
          workspace: { key: chosen?.key, name: chosen?.name },
          workflows: checked.workflows.map((workflow) => ({ workflow })),
          ...(choices.length > 0 ? { choices } : {}),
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
