import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../base.ts'
import { onSite, siteFlags, whereField } from '../support/workspace-commands.ts'

/** What a site says a change holds: how many, or each of them. */
type Held = number | unknown[] | undefined

const countOf = (held: Held): number => (Array.isArray(held) ? held.length : (held ?? 0))

export default class Changes extends BaseCommand {
  static override summary =
    'the changes made there, newest first, or one of them with what it holds'
  static override examples = [
    '<%= config.bin %> changes',
    '<%= config.bin %> changes 6f1c… --profile riverside --env production',
  ]
  static override args = { change: Args.string({ description: 'one change, by its id' }) }
  static override flags = {
    ...siteFlags,
    take: Flags.integer({ summary: 'how many', default: 20 }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      { name: 'items', type: 'array', items: { type: 'object' } },
      { name: 'change', type: 'object', nullable: true },
    ],
    errors: ['usage', 'auth', 'not_found'],
  } as const

  async run() {
    const { args, flags } = await this.parse(Changes)
    return onSite(this, flags, undefined, async (site) => {
      if (args.change) {
        const change = await site.json<{
          id: string
          name: string | null
          kind: string
          files: Held
          pages: Held
        }>('GET', `changes/${args.change}`)
        this.say(
          `  ${change.kind}  ${change.name ?? change.id}: ${countOf(change.files)} file(s), ${countOf(change.pages)} page(s)`,
        )
        return { items: [], change }
      }
      const { items } = await site.json<{
        items: Array<{
          id: string
          key: string
          kind: string
          name: string | null
          status: string
          startedAt: string
        }>
      }>('GET', `changes?skip=0&take=${flags.take}`)
      // Story 690: an import expected and not yet come, by its bundle's id.
      for (const c of items)
        this.say(
          `  ${c.startedAt.slice(0, 16)}  ${c.kind.padEnd(19)} ${c.status === 'expected' ? `expected ${c.key}` : (c.name ?? '')}  ${c.id}`,
        )
      return { items, change: null }
    })
  }
}
