import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { onSite, siteFlags, whereField, workspaceArg } from '../../support/workspace-commands.ts'

const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface Said {
  item: { page?: string; path?: string; name: string }
  to: { key: string; name: string }
  comes: string[]
  /** How many more come that you may not open; absent from a site before 0.117.0. */
  comesUnnamed?: number
  replaces: boolean
}

/** What comes along that the person may not open, in words; nothing for none. */
const unnamedSaid = (count: number) =>
  count === 0
    ? []
    : [
        count === 1
          ? '1 item you may not open comes too.'
          : `${count} items you may not open come too.`,
      ]

export default class WorkspaceCopy extends BaseCommand {
  static override summary =
    'copy one page or file a workspace changed into another workspace, or move it with --move'
  static override examples = [
    '<%= config.bin %> workspace copy "Spring sale" "Summer events" /Home/Visit',
    '<%= config.bin %> workspace copy "Spring sale" "Summer events" stylesheets/site.css --move --yes',
  ]
  static override args = {
    from: workspaceArg,
    to: Args.string({
      required: true,
      description: 'the workspace to copy it to, by its name or key',
    }),
    item: Args.string({
      required: true,
      description:
        'a page by its key or its path (/Home/Visit), or a file by its path as `diff` shows it',
    }),
  }
  static override flags = {
    ...siteFlags,
    move: Flags.boolean({ summary: 'undo it in the first workspace once it is in the second' }),
    yes: Flags.boolean({
      summary: 'go ahead when something comes along, or a change there is replaced',
    }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      whereField,
      { name: 'kind', type: 'string', description: 'page or file' },
      { name: 'item', type: 'string', description: 'the page’s key, or the file’s path' },
      { name: 'name', type: 'string' },
      { name: 'to', type: 'string', description: 'the workspace it is in now' },
      { name: 'moved', type: 'boolean' },
      { name: 'comes', type: 'array', items: { type: 'string' }, description: 'what came along' },
      {
        name: 'comesUnnamed',
        type: 'integer',
        description: 'how many more came along that you may not open',
      },
      { name: 'replaced', type: 'boolean', description: 'whether a change there was replaced' },
      {
        name: 'kept',
        type: 'array',
        items: { type: 'string' },
        description: 'with --move, what stays in the first workspace, still used or changed there',
      },
      {
        name: 'changedSince',
        type: 'array',
        items: { type: 'string' },
        description: 'of what stays, what was saved in the first workspace as it was moved',
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'conflict', 'confirmation_required'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceCopy)
    return onSite(this, flags, args.from, async (site, chosen) => {
      const { workspaceNamed } = await import('../../support/work-site.ts')
      const to = await workspaceNamed(site, args.to)
      const page = args.item.startsWith('/') || KEY.test(args.item)
      const body = {
        to: to.key,
        ...(page ? { page: args.item } : { path: args.item }),
        move: flags.move,
      }
      const route = `workspaces/${chosen?.key}/changes/copy`
      const said = await site.json<Said>('POST', route, { ...body, check: true })
      const verb = flags.move ? 'Move' : 'Copy'
      const asks = [
        ...said.comes.map((name) => `${name} comes too.`),
        ...unnamedSaid(said.comesUnnamed ?? 0),
        ...(said.replaces
          ? [`${said.to.name} already changed ${said.item.name}. Its change will be replaced.`]
          : []),
      ]
      if (asks.length > 0 && !flags.yes) {
        for (const line of asks) this.say(`  ${line}`)
        throw new CliError(
          'confirmation_required',
          `${verb} ${said.item.name} to ${said.to.name}? ${asks.join(' ')}`,
          {
            hint: `--yes ${verb.toLowerCase()}s it`,
            details: {
              comes: said.comes,
              comesUnnamed: said.comesUnnamed ?? 0,
              replaces: said.replaces,
            },
          },
        )
      }
      const done = await site.json<{
        copied: { page?: string; path?: string; name: string }
        to: { key: string; name: string }
        move: boolean
        comes: string[]
        comesUnnamed?: number
        replaced: boolean
        kept: string[]
        /** Absent on a site from before 0.117.0. */
        changedSince?: string[]
      }>('POST', route, { ...body, confirm: true })
      this.say(`  ${done.copied.name} is in ${done.to.name}.`)
      const changedSince = done.changedSince ?? []
      for (const name of done.kept)
        this.say(
          changedSince.includes(name)
            ? `  ${name} stays here too: it was changed here as it was moved`
            : `  ${name} stays here too: it is still used here`,
        )
      return {
        kind: done.copied.page ? 'page' : 'file',
        item: done.copied.page ?? done.copied.path ?? args.item,
        name: done.copied.name,
        to: done.to.name,
        moved: done.move,
        comes: done.comes,
        comesUnnamed: done.comesUnnamed ?? 0,
        replaced: done.replaced,
        kept: done.kept,
        changedSince,
      }
    })
  }
}
