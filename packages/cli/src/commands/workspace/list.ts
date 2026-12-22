import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { type LinkedStanding, linkReader, standingWords } from '../../support/linked-workspaces.ts'
import { onSite, siteFlags, whereField } from '../../support/workspace-commands.ts'

export default class WorkspaceList extends BaseCommand {
  static override summary = 'the workspaces you may use there, newest first'
  static override examples = [
    '<%= config.bin %> workspace list',
    '<%= config.bin %> workspace list --all',
  ]
  static override flags = {
    ...siteFlags,
    all: Flags.boolean({ summary: 'every one, for an administrator' }),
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
          'each workspace; one linked to its copy on another site has `linked`, as `workspace status` says it',
      },
    ],
    errors: ['usage', 'auth', 'refused'],
  } as const

  async run() {
    const { flags } = await this.parse(WorkspaceList)
    return onSite(this, flags, undefined, async (site) => {
      const { items } = await site.json<{
        items: Array<{
          key: string
          name: string
          state: string
          updatedAt: string | null
          conflicts?: number
          linked?: unknown
        }>
      }>('GET', `workspaces${flags.all ? '?all=true' : ''}`)
      // Story 730: each linked one's copy on another site, asked there where a profile reaches it.
      const reader = linkReader(site)
      const links = new Map<string, LinkedStanding>()
      try {
        for (const w of items.filter((one) => one.linked)) {
          const standing = await reader.standing(w.key)
          if (standing) links.set(w.key, standing)
        }
      } finally {
        await reader.close()
      }
      if (items.length === 0) this.say('  No workspaces.')
      for (const w of items) {
        const link = links.get(w.key)
        this.say(
          `  ${w.name.padEnd(32)} ${w.state.padEnd(7)} ${(w.updatedAt ?? '').slice(0, 16)}${w.conflicts ? `  ${w.conflicts} in conflict` : ''}${link ? `  linked to ${standingWords(link)}` : ''}`,
        )
      }
      return {
        items: items.map(({ linked: _, ...w }) => {
          const link = links.get(w.key)
          return link ? { ...w, linked: link } : w
        }),
      }
    })
  }
}
