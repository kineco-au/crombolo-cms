import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import type { Brought, WaitingHere } from '../../support/bring-changes.ts'
import type { WorkSite } from '../../support/work-site.ts'
import { onSite, siteFlags, whereField } from '../../support/workspace-commands.ts'

export default class WorkspaceOpen extends BaseCommand {
  static override summary =
    'open a workspace, to change pages, types and files apart from Main; with --from, once level with another site’s Main'
  static override description =
    'With --from it first takes the changes published on that site that this one lacks, as `crombolo workspace pull --from` does. With --publish they are published here too; without it they wait, and nothing is opened until they are published. Then it opens the workspace here and an empty one of the same name there, and links the two: `crombolo workspace push` then needs no --to. A name taken at either site, or no right to stage changes there, refuses it before anything is brought. A change that meets a conflict here stops it, and nothing is opened.'
  static override examples = [
    '<%= config.bin %> workspace open "Spring sale"',
    '<%= config.bin %> workspace open "Spring sale" --profile riverside --env production',
    '<%= config.bin %> workspace open "Spring sale" --from riverside --from-env production --publish --yes',
  ]
  static override args = { name: Args.string({ required: true, description: 'what to call it' }) }
  static override flags = {
    ...siteFlags,
    from: Flags.string({
      summary:
        'the site to start from, by its profile: its published changes are brought first, and the two workspaces are linked',
      helpValue: '<name>',
    }),
    'from-env': Flags.string({
      summary: 'its environment',
      helpValue: '<id>',
      dependsOn: ['from'],
    }),
    publish: Flags.boolean({
      summary: 'with --from: publish the changes it takes here, rather than leaving them to wait',
      dependsOn: ['from'],
    }),
    yes: Flags.boolean({
      summary: 'with --from: bring them and open it, rather than only saying what would come',
      dependsOn: ['from'],
    }),
  }
  static override otherSite = 'from'
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'key', type: 'string', nullable: true },
      { name: 'name', type: 'string' },
      // Story 732, with --from: what that site merged that this one lacked, and what came of it.
      { name: 'from', type: 'string', description: 'with --from, as are those below' },
      { name: 'changes', type: 'array', items: { type: 'object' } },
      { name: 'applied', type: 'array', items: { type: 'string' } },
      {
        name: 'waiting',
        type: 'array',
        items: { type: 'object' },
        description: 'the changes taken that are not published here yet',
      },
      {
        name: 'behind',
        type: 'array',
        items: { type: 'object' },
        description: 'those not taken, as they follow what waits',
      },
      { name: 'workspace', type: 'string', nullable: true },
      { name: 'conflicts', type: 'array', items: { type: 'object' } },
      { name: 'linked', type: 'boolean' },
      { name: 'partner', type: 'string', nullable: true },
    ],
    outcomes: ['conflicts_found'],
    errors: ['usage', 'auth', 'refused', 'not_found', 'conflict', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceOpen)
    if (flags.from !== undefined) return this.#from(args.name, { ...flags, from: flags.from })
    return onSite(this, flags, undefined, async (site) => {
      const opened = await site.json<{ key: string; name: string }>('POST', 'workspaces', {
        name: args.name,
      })
      this.say(`  opened "${opened.name}" (${opened.key})`)
      return { key: opened.key, name: opened.name }
    })
  }

  /** Story 732: this site brought level with another's Main, then the two workspaces, linked. */
  async #from(
    given: string,
    flags: {
      profile?: string
      env?: string
      from: string
      'from-env'?: string
      yes: boolean
      publish: boolean
    },
  ) {
    const { mayOpenFrom, notOpened, openLinked, workspaceName } = await import(
      '../../support/open-from.ts'
    )
    const { bringChanges, changesLacked, sayBehind, sayLacked, sayWaiting } = await import(
      '../../support/bring-changes.ts'
    )
    const { refuseOneSite, workSite } = await import('../../support/work-site.ts')
    const name = workspaceName(given)
    const source = {
      profile: flags.from,
      ...(flags['from-env'] ? { env: flags['from-env'] } : {}),
    }
    return onSite(this, flags, undefined, async (here) => {
      const there = await workSite(source)
      try {
        refuseOneSite(here, there)
        this.say(`  ← ${there.where()}`)
        const lacked = await changesLacked(here, there)
        await mayOpenFrom(here, there, name, source)
        sayLacked(this, lacked, there.link.name, flags)
        const answer = {
          key: null as string | null,
          name,
          from: there.where(),
          changes: lacked.changes.map(({ key, kind, name: called }) => ({
            key,
            kind,
            name: called,
          })),
          applied: [] as string[],
          waiting: [] as WaitingHere[],
          behind: [] as Brought['behind'],
          workspace: null as string | null,
          conflicts: [] as Array<{ says: string }>,
          linked: false,
          partner: null as string | null,
        }
        if (!flags.yes) {
          this.say(`  would open "${name}" here, and an empty "${name}" there, linked to it`)
          this.say(
            `  Nothing was ${lacked.changes.length > 0 ? 'brought or ' : ''}opened: --yes ${lacked.changes.length > 0 ? 'brings them and ' : ''}opens it.`,
          )
          this.changedNothing = true
          return answer
        }
        const brought = await bringChanges(this, here, there, lacked, {
          publish: flags.publish,
        })
        const { applied, waiting, behind, workspace, conflicts } = brought
        if (brought.error) throw notOpened(brought.error, name, there, applied)
        if (applied.length > 0) this.say(`  brought ${applied.length} change(s)`)
        sayWaiting(this, waiting, flags)
        sayBehind(this, behind)
        if (waiting.length > 0)
          this.fail(
            'refused',
            `"${name}" was not opened: ${waiting.length + behind.length} change(s) from ${there.link.name} are not published here yet.`,
            'Publish them, then open it, or run this again with --publish.',
            { waiting, behind, applied },
          )
        if (brought.stopped) {
          if (workspace)
            this.say(`  left in "${await nameOf(here, workspace)}" here to settle (${workspace})`)
          this.say(`  "${name}" was not opened here or on ${there.link.name}`)
          this.outcome = 'conflicts_found'
          return { ...answer, applied, workspace, conflicts }
        }
        const opened = await openLinked(here, there, name, applied, { here: flags, there: source })
        this.say(`  opened "${opened.name}" (${opened.key})`)
        this.say(`  linked to an empty "${opened.name}" on ${there.link.name}`)
        return { ...answer, ...opened, applied, linked: true }
      } finally {
        await there.close()
      }
    })
  }
}

/** What a workspace here is called, by its key. */
async function nameOf(site: WorkSite, key: string): Promise<string> {
  const { items } = await site.json<{ items: Array<{ key: string; name: string }> }>(
    'GET',
    'workspaces',
  )
  return items.find((w) => w.key === key)?.name ?? key
}
