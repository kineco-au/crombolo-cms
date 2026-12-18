/**
 * The CLI's commands described for `@crombolo/mcp` (story 643): each as
 * `crombolo schema` publishes it, with who may run it.
 */
import type { CommandInfo } from '@crombolo/mcp'
import type { Command } from '@oclif/core'
import { describeCommand } from '../clispec.ts'

export function commandInfos(commands: readonly Command.Cached[]): CommandInfo[] {
  return commands
    .filter((command) => !command.hidden && command.spec)
    .map((command) => ({
      ...(describeCommand(command) as unknown as CommandInfo),
      access: ((command as { access?: CommandInfo['access'] }).access ??
        'site') as CommandInfo['access'],
    }))
}
