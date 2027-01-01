import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../base.ts'
import { CliError } from '../errors.ts'
import {
  type ChangeSaid,
  needsChangeStates,
  stateWords,
  undoWords,
} from '../support/change-states.ts'
import { onSite, siteFlags, whereField } from '../support/workspace-commands.ts'

/** What a site says a change holds: how many, or each of them. */
type Held = number | unknown[] | undefined

const countOf = (held: Held): number => (Array.isArray(held) ? held.length : (held ?? 0))

export default class Changes extends BaseCommand {
  static override summary =
    'the changes made there, newest first, those not published yet, or one of them with what it holds'
  static override examples = [
    '<%= config.bin %> changes',
    '<%= config.bin %> changes --state scheduled',
    '<%= config.bin %> changes --skip 20',
    '<%= config.bin %> changes 6f1c… --profile riverside --env production',
  ]
  static override args = { change: Args.string({ description: 'one change, by its id' }) }
  static override flags = {
    ...siteFlags,
    take: Flags.integer({ summary: 'how many', default: 20 }),
    skip: Flags.integer({ summary: 'how many of the first to leave out', default: 0, min: 0 }),
    state: Flags.string({
      summary:
        'those not published yet that you may open: open, with a time, or not published at the time they had',
      options: ['open', 'scheduled', 'not-published'],
    }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      {
        name: 'items',
        type: 'array',
        items: { type: 'object' },
        description:
          'each change: `state` is open, scheduled, not-published, published, or undone for one that was reverted; `does`, what it does in a few words; `workspace`, its key and name, where it is one you may open; `goLive.at` when it has a time',
      },
      { name: 'change', type: 'object', nullable: true },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(Changes)
    if (args.change && flags.state)
      throw new CliError('usage', 'Name a change or give --state, not both.')
    return onSite(this, flags, undefined, async (site) => {
      if (args.change) {
        const change = await site.json<{
          id: string
          name: string | null
          kind: string
          files: Held
          pages: Held
          state?: ChangeSaid['state']
          goLive?: { at: string }
          until?: string
          passedOver?: string[]
          stayed?: string[]
          undoes?: { id: string; name: string | null }
          undoneBy?: { id: string; name: string | null }
        }>('GET', `changes/${args.change}`)
        this.say(
          `  ${change.kind}  ${change.name ?? change.id}: ${countOf(change.files)} file(s), ${countOf(change.pages)} page(s)`,
        )
        if (change.state) this.say(`  ${stateWords(change)}`)
        for (const says of undoWords(change)) this.say(`  ${says}`)
        if (change.until)
          this.say(`  unpublished again ${change.until.slice(0, 16).replace('T', ' ')}`)
        for (const name of change.passedOver ?? [])
          this.say(`  ${name}  passed over: deleted, or not live`)
        for (const path of change.stayed ?? [])
          this.say(`  left     ${path}, changed here while it was imported`)
        return { items: [], change }
      }
      if (flags.state) needsChangeStates(site)
      const { items } = await site.json<{
        items: Array<{
          id: string
          key: string
          kind: string
          name: string | null
          status: string
          startedAt: string
          does?: string
          goLive?: { at: string }
          undoes?: { id: string; name: string | null }
          undoneBy?: { id: string; name: string | null }
        }>
      }>(
        'GET',
        `changes?skip=${flags.skip}&take=${flags.take}${flags.state ? `&state=${flags.state}` : ''}`,
      )
      if (flags.state && items.length === 0) this.say('  No changes.')
      // Story 690: an import expected and not yet come, by its bundle's id.
      for (const c of items) {
        this.say(
          `  ${(c.goLive?.at ?? c.startedAt).slice(0, 16)}  ${c.kind.padEnd(19)} ${c.status === 'expected' ? `expected ${c.key}` : (c.name ?? '')}${c.does ? `  ${c.does}` : ''}  ${c.id}`,
        )
        for (const says of undoWords(c)) this.say(`    ${says}`)
      }
      return { items, change: null }
    })
  }
}
