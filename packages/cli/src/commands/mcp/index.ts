import {
  DEFAULT_TOOL_SET,
  runCommand,
  serveStdio,
  TOOL_SETS,
  type ToolSet,
  toolsFor,
} from '@crombolo/mcp'
import { VERSION } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { hostedOrHere } from '../../profiles/choose.ts'
import { commandInfos } from '../../support/mcp-tools.ts'

export default class Mcp extends BaseCommand {
  static override summary = "serve this site's commands to your own agent over MCP, on stdio"
  static override description =
    'Each command the set covers is a tool, run as you with -o json. Commands for the machine itself, such as backup and restore, are never offered. With --profile, a hosted site: only the commands that reach one.'
  static override examples = [
    '<%= config.bin %> mcp',
    '<%= config.bin %> mcp --tools read',
    '<%= config.bin %> mcp --profile live',
  ]
  static override flags = {
    tools: Flags.option({
      options: TOOL_SETS,
      default: DEFAULT_TOOL_SET,
      summary: 'what it offers: read, content (pages, media, translation and the like) or all',
    })(),
    profile: Flags.string({
      summary: 'act on the site this profile names, rather than this one',
      helpValue: '<name>',
    }),
    env: Flags.string({ summary: "a hosted site's environment", helpValue: '<id>' }),
  }
  static override access = 'none' as const
  static override spec = {
    effects: 'non_idempotent',
    outputKind: 'stream',
    errors: ['usage', 'not_found'],
  } as const

  async run() {
    const { flags } = await this.parse(Mcp)
    const hosted = hostedOrHere(flags)
    const tools = toolsFor(commandInfos(this.config.commands), flags.tools as ToolSet, {
      hosted: hosted !== undefined,
    })
    // A profile named by CROMBOLO_PROFILE or its address reaches the commands as it reaches this one.
    const reach = hosted
      ? [
          ...(flags.profile ? ['--profile', flags.profile] : []),
          ...(flags.env ? ['--env', flags.env] : []),
        ]
      : []
    const cwd = process.cwd()
    const bin = [process.execPath, process.argv[1] ?? 'crombolo']
    await serveStdio({
      name: 'crombolo',
      version: VERSION,
      tools,
      call: (_tool, argv, client) => {
        const at = argv.indexOf('--')
        const withReach =
          at < 0 ? [...argv, ...reach] : [...argv.slice(0, at), ...reach, ...argv.slice(at)]
        // The audit log says the change came through the agent, by the name it gave.
        const env = { ...process.env, CROMBOLO_MCP_AGENT: client.name || 'an agent' }
        return runCommand({ command: bin, argv: withReach, cwd, env })
      },
    })
  }
}
