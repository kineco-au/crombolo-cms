/**
 * Story 643: the site's commands as MCP tools — one for every command a set
 * covers, schemas a client can read, hints that follow the effects, and none
 * for the machine's own commands or, over HTTP, for one that names a file.
 */
import { describe, expect, test } from 'bun:test'
import {
  argvFor,
  CONTENT_COMMANDS,
  type CommandInfo,
  DESTRUCTIVE_COMMANDS,
  DESTRUCTIVE_VERBS,
  FILE_COMMANDS,
  inSet,
  REMOTE_DROPPED_FLAGS,
  setsAllowed,
  TOOL_SETS,
  type Tool,
  ToolInputError,
  toolsFor,
  touchesFiles,
  UNDOABLE_VERBS,
  verbOf,
} from '@crombolo/mcp'
import { loadCli } from '../packages/cli/src/load.ts'
import { commandInfos } from '../packages/cli/src/support/mcp-tools.ts'

const { config } = await loadCli()
const commands = commandInfos(config.commands)
const byName = new Map(commands.map((command) => [command.name, command]))
const all = toolsFor(commands, 'all')
const tool = (name: string, set = all) => {
  const found = set.find((t) => t.name === name)
  if (!found) throw new Error(`no tool ${name}`)
  return found
}

const SCHEMA_TYPES = new Set(['string', 'integer', 'number', 'boolean', 'object', 'array', 'null'])

/** A JSON schema as a client reads one: a known type everywhere, an object's properties schemas. */
function schemaProblems(schema: Record<string, unknown>, at: string): string[] {
  const types = [schema.type].flat().filter((type) => type !== undefined)
  const problems = types
    .filter((type) => !SCHEMA_TYPES.has(String(type)))
    .map((type) => `${at}: type ${String(type)}`)
  if (schema.properties)
    for (const [name, property] of Object.entries(schema.properties as Record<string, unknown>))
      problems.push(...schemaProblems(property as Record<string, unknown>, `${at}.${name}`))
  if (schema.items && typeof schema.items === 'object')
    problems.push(...schemaProblems(schema.items as Record<string, unknown>, `${at}[]`))
  return problems
}

describe('the tools', () => {
  test('every command a set covers is a tool, named for it, with schemas a client reads', () => {
    const offered = commands.filter((command) => inSet(command, 'all'))
    expect(all.map((t) => t.command).sort()).toEqual(offered.map((c) => c.name).sort())
    expect(new Set(all.map((t) => t.name)).size).toBe(all.length)
    expect(tool('content_publish').command).toBe('content publish')
    expect(tool('recycle_bin_empty').command).toBe('recycle-bin empty')
    for (const t of all) {
      expect(t.name).toMatch(/^[a-z0-9_]{1,64}$/)
      expect(t.description.length).toBeGreaterThan(0)
      expect(t.inputSchema.type).toBe('object')
      expect(schemaProblems(t.inputSchema, t.name)).toEqual([])
      if (t.outputSchema) {
        expect(t.outputSchema.type).toBe('object')
        expect(schemaProblems(t.outputSchema, `${t.name} output`)).toEqual([])
      }
    }
    const publish = tool('content_publish')
    expect(publish.inputSchema.required).toEqual(['page'])
    expect(Object.keys(publish.inputSchema.properties as object)).toEqual(
      expect.arrayContaining(['workspace', 'new']),
    )
    expect(Object.keys(publish.inputSchema.properties as object)).not.toContain('profile')
    expect(Object.keys(publish.outputSchema?.properties as object)).toContain('pages')
  })

  test('hints follow each command’s effects; deleting, reverting and restoring are destructive', () => {
    for (const t of all) {
      const command = byName.get(t.command) as CommandInfo
      expect(t.annotations.readOnlyHint).toBe(command.effects === 'read_only')
      expect(t.annotations.idempotentHint).toBe(command.effects !== 'non_idempotent')
      expect(t.annotations.destructiveHint).toBe(
        command.effects !== 'read_only' &&
          (DESTRUCTIVE_VERBS.has(verbOf(command.name)) || DESTRUCTIVE_COMMANDS.has(command.name)),
      )
    }
    // Story 678: an undo or copy between workspaces can delete or replace work; a domain's undo can't.
    // Story 679: updating an item from Main replaces the workspace's copy; a content update doesn't.
    // Story 734: a person's temporary records, cleared, are gone.
    for (const name of [
      'workspace_undo',
      'workspace_copy',
      'workspace_update',
      'workspace_records',
    ])
      expect(tool(name).annotations.destructiveHint).toBe(true)
    expect(tool('domains_undo').annotations.destructiveHint).toBe(false)
    expect(tool('content_update').annotations.destructiveHint).toBe(false)
    for (const name of DESTRUCTIVE_COMMANDS) expect(byName.has(name)).toBe(true)
    for (const name of ['content_delete', 'media_delete', 'recycle_bin_empty', 'content_rollback'])
      expect(tool(name).annotations.destructiveHint).toBe(true)
    for (const name of ['content_publish', 'content_new', 'content_show'])
      expect(tool(name).annotations.destructiveHint).toBe(false)
  })

  test('every command that changes something has a verb decided on: destructive or not', () => {
    const undecided = commands
      .filter((command) => command.effects !== 'read_only' && command.access !== 'none')
      .map((command) => verbOf(command.name))
      .filter((verb) => !DESTRUCTIVE_VERBS.has(verb) && !UNDOABLE_VERBS.has(verb))
    expect([...new Set(undecided)]).toEqual([])
    expect([...DESTRUCTIVE_VERBS].filter((verb) => UNDOABLE_VERBS.has(verb))).toEqual([])
  })
})

describe('the sets', () => {
  const names = (set: readonly Tool[]) => new Set(set.map((t) => t.name))
  const read = toolsFor(commands, 'read')
  const content = toolsFor(commands, 'content')

  test('read changes nothing; content adds pages, media, translation and the inbox; all the rest', () => {
    expect(read.every((t) => t.annotations.readOnlyHint)).toBe(true)
    for (const t of read) expect(names(content).has(t.name)).toBe(true)
    for (const t of content) expect(names(all).has(t.name)).toBe(true)
    for (const name of ['content_new', 'content_publish', 'media_update', 'translation_send'])
      expect(names(content).has(name)).toBe(true)
    for (const name of ['types_new', 'users_invite', 'workspace_open'])
      expect([names(content).has(name), names(all).has(name)]).toEqual([false, true])
  })

  test('story 676: a workspace is sent and withdrawn with Pages and media; each new command has its verb', () => {
    for (const name of ['workspace_send', 'workspace_withdraw', 'approvals_withdraw'])
      expect(names(content).has(name)).toBe(true)
    for (const name of CONTENT_COMMANDS) expect(byName.has(name)).toBe(true)
    expect([
      names(read).has('workflows_check'),
      tool('workflows_check').annotations.readOnlyHint,
    ]).toEqual([true, true])
    expect(tool('workspace_send').annotations.destructiveHint).toBe(false)
    expect(tool('workspace_withdraw').annotations.destructiveHint).toBe(true)
    // Story 692: it takes a workspace, never a page.
    expect(Object.keys(tool('approvals_withdraw').inputSchema.properties as object)).toEqual(
      expect.arrayContaining(['workspace']),
    )
    expect(Object.keys(tool('approvals_withdraw').inputSchema.properties as object)).not.toContain(
      'page',
    )
  })

  test('commands for the machine itself are in no set', () => {
    const machine = commands.filter((command) => command.access === 'none')
    expect(machine.map((c) => c.name)).toEqual(
      expect.arrayContaining(['backup', 'restore', 'admin reset-password', 'start']),
    )
    for (const set of TOOL_SETS)
      for (const command of machine)
        expect(names(toolsFor(commands, set)).has(command.name.replace(/[\s-]+/g, '_'))).toBe(false)
    expect(names(all).has('database_move')).toBe(false)
  })

  test('undoing a change is for an agent given everything (story 833)', () => {
    const names = (set: 'read' | 'content' | 'all') => toolsFor(commands, set).map((t) => t.command)
    expect(names('all')).toContain('revert')
    expect(names('content')).not.toContain('revert')
    expect(names('read')).not.toContain('revert')
  })

  test('a hosted site is offered only the commands that reach one', () => {
    const hosted = toolsFor(commands, 'all', { hosted: true })
    expect(hosted.length).toBeLessThan(all.length)
    for (const t of hosted)
      expect((byName.get(t.command)?.args ?? []).some((a) => a.name === '--profile')).toBe(true)
  })

  test('over HTTP, nothing names a file on the site’s machine', () => {
    const remote = toolsFor(commands, 'all', { remote: true })
    for (const name of ['media_import', 'changes_stage', 'site_export', 'translation_import'])
      expect(names(remote).has(name)).toBe(false)
    for (const name of FILE_COMMANDS)
      expect(touchesFiles(byName.get(name) as CommandInfo)).toBe(true)
    const update = tool('content_update', remote)
    for (const flag of REMOTE_DROPPED_FLAGS)
      expect(Object.keys(update.inputSchema.properties as object)).not.toContain(
        flag.replace(/^--/, '').replace(/-/g, '_'),
      )
    expect(Object.keys(tool('content_update').inputSchema.properties as object)).toContain(
      'set_file',
    )
  })

  test('the remote’s access caps the sets an agent may be allowed', () => {
    expect(setsAllowed('off')).toEqual([])
    expect(setsAllowed('read')).toEqual(['read'])
    expect(setsAllowed('content')).toEqual(['read', 'content'])
    expect(setsAllowed('all')).toEqual(['read', 'content', 'all'])
  })
})

describe('a call’s command line', () => {
  test('flags, then -o json, then its positionals after --, so a value is never a flag', () => {
    expect(
      argvFor(tool('content_publish'), {
        page: '--profile=elsewhere',
        descendants: true,
        culture: ['en-US', 'da'],
        new: false,
      }),
    ).toEqual([
      'content',
      'publish',
      '--descendants',
      '--culture=en-US',
      '--culture=da',
      '-o',
      'json',
      '--',
      '--profile=elsewhere',
    ])
  })

  test('refuses what the tool does not take, and asks for what it needs', () => {
    expect(() => argvFor(tool('content_publish'), { page: '/', profile: 'live' })).toThrow(
      ToolInputError,
    )
    expect(() => argvFor(tool('content_publish'), {})).toThrow('content_publish needs page.')
    expect(() => argvFor(tool('content_publish'), { page: '/', descendants: 'yes' })).toThrow(
      ToolInputError,
    )
  })
})
