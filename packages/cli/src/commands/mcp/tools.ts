import { DEFAULT_TOOL_SET, TOOL_SETS, type ToolSet, toolsFor } from '@crombolo/mcp'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { commandInfos } from '../../support/mcp-tools.ts'

/** The tools a set offers, as data: what a site's MCP endpoint lists (story 643). */
export default class McpTools extends BaseCommand {
  static override summary = 'the tools `crombolo mcp` offers, by set'
  static override hidden = true
  static override flags = {
    tools: Flags.option({ options: TOOL_SETS, default: DEFAULT_TOOL_SET, summary: 'the set' })(),
    remote: Flags.boolean({ summary: "for the site's own endpoint: none that names a file" }),
  }
  static override access = 'none' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [{ name: 'tools', type: 'array', items: { type: 'object' } }],
  } as const

  async run() {
    const { flags } = await this.parse(McpTools)
    const tools = toolsFor(commandInfos(this.config.commands), flags.tools as ToolSet, {
      remote: flags.remote,
    })
    this.say(tools.map((tool) => tool.name).join('\n'))
    return { tools }
  }
}
