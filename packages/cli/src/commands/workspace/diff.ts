import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { problemOf } from '../../remote/client.ts'
import { sendPublicFiles } from '../../support/change-public-files.ts'
import { workSite } from '../../support/work-site.ts'
import {
  type ChangedActions,
  type ChangedMiddleware,
  type ChangedRoutes,
  onSite,
  sayActions,
  sayMiddleware,
  sayRoutes,
  siteFlags,
  whereField,
  workspaceOrEnvironmentArg,
} from '../../support/workspace-commands.ts'

export default class WorkspaceDiff extends BaseCommand {
  static override summary =
    'how a workspace differs: from Main (what publishing it changes), from where it began, or from another environment'
  static override examples = [
    '<%= config.bin %> workspace diff "Spring sale"',
    '<%= config.bin %> workspace diff "Spring sale" --against base',
    '<%= config.bin %> workspace diff "Spring sale" --against production --to riverside',
  ]
  static override args = { workspace: workspaceOrEnvironmentArg }
  static override flags = {
    ...siteFlags,
    against: Flags.string({
      summary: 'main, base, or an environment of the site --to names',
      default: 'main',
      helpValue: 'main|base|<env>',
    }),
    to: Flags.string({
      summary: 'the profile of the site --against <env> is on',
      helpValue: '<name>',
    }),
  }
  static override otherSite = 'to'
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'against', type: 'string' },
      { name: 'pages', type: 'array', items: { type: 'object' } },
      { name: 'files', type: 'array', items: { type: 'object' } },
      // Story 769: the addresses a merge adds, takes away or changes.
      { name: 'routes', type: 'array', items: { type: 'object' } },
      // Story 771: the middleware a merge adds, takes away or changes, and the order they run in.
      { name: 'middleware', type: 'array', items: { type: 'object' } },
      // Story 645: the action modules among the files, with their actions' ids.
      { name: 'actions', type: 'array', items: { type: 'object' } },
      { name: 'conflicts', type: 'array', items: { type: 'object' } },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceDiff)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      if (flags.against === 'main' || flags.against === 'base') {
        const diff = await site.json<{
          pages: Array<{ name: string; fields: Array<{ field: string }> }>
          files: Array<{ path: string; says?: string }>
          routes?: ChangedRoutes
          middleware?: ChangedMiddleware
          actions?: ChangedActions
        }>('GET', `workspaces/${chosen?.key}/diff?against=${flags.against}`)
        sayRoutes(this, diff.routes)
        sayMiddleware(this, diff.middleware)
        for (const p of diff.pages)
          for (const f of p.fields) this.say(`  page  ${p.name}  ${f.field.split('|')[0]}`)
        sayActions(this, diff.actions)
        for (const f of diff.files) this.say(f.says ? `  lost  ${f.says}` : `  file  ${f.path}`)
        return {
          against: flags.against,
          pages: diff.pages,
          files: diff.files,
          routes: diff.routes ?? [],
          middleware: diff.middleware ?? [],
          actions: diff.actions ?? [],
          conflicts: [],
        }
      }
      // What applying it to another environment would do: checked there, changing nothing.
      const taken = await site.call('GET', `workspaces/${chosen?.key}/change`)
      if (!taken.ok)
        this.fail(
          'refused',
          `The workspace could not be taken: ${(await problemOf(taken)).message}`,
        )
      const bytes = new Uint8Array(await taken.arrayBuffer())
      const there = await workSite({ profile: flags.to, env: flags.against })
      try {
        await sendPublicFiles(this, { site, workspace: chosen?.key as string }, there, bytes, {
          check: true,
        })
        const checked = await there.call('PUT', 'changes?check=true', bytes, {
          'content-type': 'application/gzip',
          'crombolo-sha256': taken.headers.get('crombolo-sha256') ?? '',
        })
        const body = (await checked.json()) as {
          pages: Array<{ name: string; action: string }>
          files: Array<{ path: string }>
          actions?: ChangedActions
          conflicts: Array<{ says: string }>
        }
        for (const p of body.pages ?? []) this.say(`  page  ${p.action.padEnd(7)} ${p.name}`)
        sayActions(this, body.actions)
        for (const f of body.files ?? []) this.say(`  file  ${f.path}`)
        for (const c of body.conflicts ?? []) this.say(`  conflict  ${c.says}`)
        if ((body.conflicts ?? []).length > 0) this.outcome = 'conflicts_found'
        return {
          against: there.where(),
          pages: body.pages ?? [],
          files: body.files ?? [],
          routes: [],
          middleware: [],
          actions: body.actions ?? [],
          conflicts: body.conflicts ?? [],
        }
      } finally {
        await there.close()
      }
    })
  }
}
