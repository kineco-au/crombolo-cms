import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { turnMiddleware } from '../../../support/component-middleware.ts'
import { profileFlags } from '../../../support/remote.ts'
import { whereField } from '../../../support/site-flags.ts'

/** Story 770. */
export default class ComponentsMiddlewareDisable extends BaseCommand {
  static override summary = 'turn off a middleware kept in components/middleware/'
  static override description =
    'It stops running on every server within seconds, for every page, and stays off until `components middleware enable` turns it on, whatever it is renamed to. It changes no file. With --workspace, one turned on for that workspace alone is off there again, as on the live site.'
  static override examples = [
    '<%= config.bin %> components middleware disable "Old shop"',
    '<%= config.bin %> components middleware disable "Old shop" --profile production --env production',
    '<%= config.bin %> components middleware disable "Old shop" --workspace "Spring sale"',
  ]
  static override args = {
    name: Args.string({ required: true, description: "the middleware's name" }),
  }
  static override flags = {
    ...profileFlags,
    workspace: Flags.string({
      summary: 'in this workspace, by its name or key: as it is on the live site again',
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
    const { args, flags } = await this.parse(ComponentsMiddlewareDisable)
    const { where, workspace, changed, middleware } = await turnMiddleware(flags, args.name, false)
    const name = middleware?.name ?? args.name
    const notRun = middleware?.notRun ?? null
    this.say(`  ${where}${workspace ? `, in ${workspace}` : ''}`)
    this.say(`  ${changed ? 'off     ' : 'nothing  '}${name}${changed ? '' : ' is already off'}`)
    return { where, workspace, name, on: false, changed, notRun }
  }
}
