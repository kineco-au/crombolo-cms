import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { turnMiddleware } from '../../../support/component-middleware.ts'
import { profileFlags } from '../../../support/remote.ts'
import { whereField } from '../../../support/site-flags.ts'

/** Story 770. */
export default class ComponentsMiddlewareEnable extends BaseCommand {
  static override summary = 'turn on a middleware that was turned off'
  static override description =
    'It runs again on every server within seconds. It changes no file. With --workspace, one that is off on the live site runs on that workspace’s site and preview only, and publishing it does not turn it on.'
  static override examples = [
    '<%= config.bin %> components middleware enable "Old shop"',
    '<%= config.bin %> components middleware enable "Old shop" --profile production --env production',
    '<%= config.bin %> components middleware enable "Old shop" --workspace "Spring sale"',
  ]
  static override args = {
    name: Args.string({ required: true, description: "the middleware's name" }),
  }
  static override flags = {
    ...profileFlags,
    workspace: Flags.string({
      summary: 'on in this workspace alone, by its name or key',
      helpValue: '<name>',
    }),
  }
  static override workspaceUse = 'flag' as const
  static override access = 'site' as const
  static override section = 'code' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      whereField,
      {
        name: 'workspace',
        type: 'string',
        nullable: true,
        description: 'the workspace it is for; null for the live site',
      },
      { name: 'name', type: 'string' },
      { name: 'on', type: 'boolean' },
      { name: 'changed', type: 'boolean', description: 'false where it already was' },
      {
        name: 'notRun',
        type: 'string',
        nullable: true,
        enum: ['stage', 'off', 'all-off', null],
        description: 'why it is not run; null where it is',
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ComponentsMiddlewareEnable)
    const { where, workspace, changed, middleware } = await turnMiddleware(flags, args.name, true)
    const name = middleware?.name ?? args.name
    const notRun = middleware?.notRun ?? null
    this.say(`  ${where}${workspace ? `, in ${workspace}` : ''}`)
    this.say(`  ${changed ? 'on      ' : 'nothing  '}${name}${changed ? '' : ' is already on'}`)
    if (notRun === 'stage')
      this.say(
        `  note     it is not run: crombolo.config.ts does not list componentMiddleware() in middleware.${middleware?.stage}`,
      )
    if (notRun === 'all-off')
      this.say('  note     it is not run: CROMBOLO_COMPONENT_MIDDLEWARE is off')
    return { where, workspace, name, on: true, changed, notRun }
  }
}
