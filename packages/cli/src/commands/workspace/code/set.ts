import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { problemOf } from '../../../remote/client.ts'
import { codePathOf } from '../../../support/public-file-path.ts'
import { onSite, siteFlags, whereField, workspaceArg } from '../../../support/workspace-commands.ts'

export default class WorkspaceCodeSet extends BaseCommand {
  static override summary = 'add a file of the site’s own code to a workspace, or replace one'
  static override description =
    'Its package.json and lockfile, a package in bundles/, its config, routes and jobs, and what its package.json names as its code, text or not. It is put in place when the workspace is published, packages are installed then, and it takes effect once the site restarts. Reverting it puts back what was there. Without --as, it keeps its path from this folder.'
  static override examples = [
    '<%= config.bin %> workspace public set "Spring sale" ../crm-1.2.0.tgz --as bundles/crm-1.2.0.tgz',
    '<%= config.bin %> workspace public set "Spring sale" package.json --profile riverside --env production',
  ]
  static override args = {
    workspace: workspaceArg,
    file: Args.string({ required: true, description: 'the file on this machine' }),
  }
  static override flags = {
    ...siteFlags,
    as: Flags.string({
      summary: 'its path in the site’s folder',
      helpValue: 'bundles/crm-1.2.0.tgz',
    }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'path', type: 'string' },
      { name: 'size', type: 'integer' },
      { name: 'replaced', type: 'boolean', description: 'whether there was a file at that path' },
    ],
    errors: ['usage', 'auth', 'refused', 'conflict', 'not_found'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceCodeSet)
    const file = resolve(args.file)
    if (!existsSync(file) || !statSync(file).isFile())
      this.fail('not_found', `There is no file ${args.file}.`)
    const path = codePathOf(args.file, flags.as, process.cwd())
    const { hashFile } = await import('@crombolo/transfer')
    const sha256 = hashFile(file)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const answered = await site.call(
        'PUT',
        `workspaces/${chosen?.key}/site-files?path=${encodeURIComponent(path)}`,
        Bun.file(file),
        { 'content-type': 'application/octet-stream', 'crombolo-sha256': sha256 },
      )
      if (!answered.ok)
        this.fail(
          answered.status === 409 ? 'conflict' : answered.status === 403 ? 'auth' : 'refused',
          (await problemOf(answered)).message,
        )
      const done = (await answered.json()) as {
        path: string
        size: number
        replaced: boolean
        unchanged?: boolean
      }
      if (done.unchanged) {
        this.say(`  ${done.path} is that file already`)
        this.changedNothing = true
      } else this.say(`  ${done.replaced ? 'replaced' : 'added'} ${done.path}`)
      return { path: done.path, size: done.size, replaced: done.replaced }
    })
  }
}
