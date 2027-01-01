import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { problemOf } from '../../../remote/client.ts'
import { publicPathOf } from '../../../support/public-file-path.ts'
import { onSite, siteFlags, whereField, workspaceArg } from '../../../support/workspace-commands.ts'

export default class WorkspacePublicSet extends BaseCommand {
  static override summary = 'add a public file to a workspace, or replace one'
  static override description =
    'The file goes live when the workspace is published, at its path at the root of the site, and reverting that puts back what was there. Without --as, a file in the site’s public folder keeps its path in it, and any other its own name.'
  static override examples = [
    '<%= config.bin %> workspace public set "Spring sale" logo.png --as images/logo.png',
    '<%= config.bin %> workspace public set "Spring sale" public/fonts/body.woff2 --profile riverside --env production',
  ]
  static override args = {
    workspace: workspaceArg,
    file: Args.string({ required: true, description: 'the file on this machine' }),
  }
  static override flags = {
    ...siteFlags,
    as: Flags.string({
      summary: 'its path in the site’s public folder',
      helpValue: 'images/logo.png',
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
    const { args, flags } = await this.parse(WorkspacePublicSet)
    const file = resolve(args.file)
    if (!existsSync(file) || !statSync(file).isFile())
      this.fail('not_found', `There is no file ${args.file}.`)
    const path = publicPathOf(args.file, flags.as, process.cwd())
    const { hashFile } = await import('@crombolo/transfer')
    const sha256 = hashFile(file)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const answered = await site.call(
        'PUT',
        `workspaces/${chosen?.key}/public-files?path=${encodeURIComponent(path)}`,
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
