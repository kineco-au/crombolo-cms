import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { problemOf } from '../../remote/client.ts'
import { workSite } from '../../support/work-site.ts'
import {
  type ChangedActions,
  onSite,
  sayActions,
  siteFlags,
  whereField,
  workspaceArg,
} from '../../support/workspace-commands.ts'

export default class WorkspacePush extends BaseCommand {
  static override summary =
    'send a workspace from here to a workspace on another site, where it is looked at and merged; it never merges'
  static override examples = [
    '<%= config.bin %> workspace push "Spring sale" --to riverside --to-env production --yes',
    '<%= config.bin %> workspace push "Spring sale" --to riverside --editable --yes',
  ]
  static override args = { workspace: workspaceArg }
  static override flags = {
    ...siteFlags,
    to: Flags.string({
      summary: 'the site it goes to, by its profile',
      required: true,
      helpValue: '<name>',
    }),
    'to-env': Flags.string({ summary: 'its environment', helpValue: '<id>' }),
    editable: Flags.boolean({
      summary: 'land it open to work in there, rather than locked until someone opens it',
    }),
    yes: Flags.boolean({ summary: 'send it, rather than only saying what it holds' }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      whereField,
      { name: 'to', type: 'string' },
      { name: 'workspace', type: 'string', nullable: true },
      // Story 729: the name it has there, and whether it landed open to work in.
      { name: 'name', type: 'string', nullable: true },
      { name: 'editable', type: 'boolean' },
      // Story 723: the action modules it carries, with their actions' ids.
      { name: 'actions', type: 'array', items: { type: 'object' } },
      { name: 'conflicts', type: 'array', items: { type: 'object' } },
    ],
    outcomes: ['conflicts_found'],
    errors: ['usage', 'auth', 'not_found', 'refused', 'confirmation_required'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspacePush)
    const editable = flags.editable === true
    const landing = editable ? 'open to work in' : 'locked until opened to work in'
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const there = await workSite({ profile: flags.to, env: flags['to-env'] })
      try {
        this.say(`  → ${there.where()}`)
        // Story 729: a site that would rename it, or take a name already open there, says so first.
        if (!there.offers('changes-named'))
          this.fail(
            'refused',
            `${there.where()} needs a newer crombolo to take a workspace under its own name.`,
            `${there.site} has to be upgraded first.`,
          )
        const taken = await site.call('GET', `workspaces/${chosen?.key}/change`)
        if (!taken.ok)
          this.fail('refused', `The workspace could not be taken: it answered ${taken.status}.`)
        const bytes = new Uint8Array(await taken.arrayBuffer())
        const headers = {
          'content-type': 'application/gzip',
          'crombolo-sha256': taken.headers.get('crombolo-sha256') ?? '',
        }
        const rename = (name: string) =>
          this.fail(
            'refused',
            `A workspace called "${name}" is open there already, so nothing was sent.`,
            `Rename yours and push again: crombolo workspace rename "${chosen?.name}" <new-name>${sourceFlags(flags)}`,
          )
        if (!flags.yes) {
          const answered = await there.call('PUT', 'changes?check=true', bytes, headers)
          const checked = (await refusedOrBody(answered)) as {
            name?: string
            nameTaken?: string
            pages?: Array<{ name: string; action: string }>
            files?: Array<{ path: string; class: string }>
            actions?: ChangedActions
            conflicts?: Array<{ says: string }>
            notes?: Array<{ says: string }>
          }
          if (checked.nameTaken) rename(checked.nameTaken)
          for (const p of checked.pages ?? []) this.say(`  page  ${p.action.padEnd(7)} ${p.name}`)
          sayActions(this, checked.actions)
          for (const f of checked.files ?? []) this.say(`  file  ${f.path} (${f.class})`)
          for (const c of answered.status === 409 ? (checked.conflicts ?? []) : [])
            this.say(`  refused  ${c.says}`)
          for (const n of checked.notes ?? []) this.say(`  note  ${n.says}`)
          const name = checked.name ?? chosen?.name ?? null
          if (name) this.say(`  would open "${name}" there, ${landing}`)
          this.say('  Nothing was sent: --yes sends it.')
          this.changedNothing = true
          return {
            to: there.where(),
            workspace: null,
            name,
            editable,
            actions: checked.actions ?? [],
            conflicts: [],
          }
        }
        const staged = await there.call(
          'PUT',
          `changes?stage=true${editable ? '&editable=true' : ''}`,
          bytes,
          headers,
        )
        const body = (await refusedOrBody(staged)) as {
          workspace: string | null
          name?: string
          nameTaken?: string
          actions?: ChangedActions
          conflicts: Array<{ says: string }>
          waiting?: Array<{ says: string }>
          notes?: Array<{ says: string }>
        }
        if (body.nameTaken) rename(body.nameTaken)
        sayActions(this, body.actions)
        for (const c of body.conflicts ?? []) this.say(`  conflict  ${c.says}`)
        for (const w of body.waiting ?? []) this.say(`  waiting  ${w.says}`)
        for (const n of body.notes ?? []) this.say(`  note  ${n.says}`)
        if ((body.conflicts ?? []).length > 0) this.outcome = 'conflicts_found'
        const name = body.name ?? null
        if (body.workspace)
          this.say(`  sent: "${name ?? chosen?.name}" there, ${landing} (${body.workspace})`)
        else this.say('  nothing was staged there')
        return {
          to: there.where(),
          workspace: body.workspace,
          name,
          editable: editable && body.workspace !== null,
          actions: body.actions ?? [],
          conflicts: body.conflicts ?? [],
        }
      } finally {
        await there.close()
      }
    })
  }
}

/** The flags naming the site pushed from, for a command suggested. */
const sourceFlags = (flags: { profile?: string; env?: string }) =>
  (flags.profile ? ` --profile ${flags.profile}` : '') + (flags.env ? ` --env ${flags.env}` : '')

/** The answer's body, or the site's refusal, naming the right it needs, as an error. */
async function refusedOrBody(answered: Response): Promise<unknown> {
  if (answered.ok || answered.status === 409) return answered.json()
  const problem = await problemOf(answered)
  throw new CliError(answered.status === 403 ? 'auth' : 'refused', problem.message)
}
