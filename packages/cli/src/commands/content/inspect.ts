import type { DeveloperReport } from '@crombolo/core'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** What drew a page (story 799). */
export default class ContentInspect extends BaseCommand {
  static override summary = 'what drew a page: its components, their files, props and times'
  static override description = [
    'Draws the page’s draft as preview does, for a visitor who is not signed in, and lists the components that drew it, nested as they sit on the page. One drawn many times in a list is one line with its count, and the first’s props. A prop whose name reads as a password, token, secret or credential is withheld.',
    '--activity lists what you posted from your newest preview of it with the developer tools on, newest first: what each form or action was sent, what it answered, what was not performed, and the temporary records and jobs it made. A sensitive answer is withheld from someone who may not see one.',
    'It needs Code, and a site with the developer tools on: in development they are, and elsewhere CROMBOLO_DEVELOPER_TOOLS=true turns them on.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content inspect /Home',
    '<%= config.bin %> content inspect /Home --workspace "Spring sale"',
    '<%= config.bin %> content inspect /Home --activity',
    '<%= config.bin %> content inspect /Home --profile production -o json',
  ]
  static override args = {
    page: Args.string({ required: true, description: 'the page: a path or a uuid' }),
  }
  static override flags = {
    ...profileFlags,
    workspace: Flags.string({
      summary: 'as this workspace has it, by its name or key',
      helpValue: '<name>',
    }),
    culture: Flags.string({ summary: 'in this language', helpValue: '<code>' }),
    components: Flags.boolean({ summary: 'the components that drew it, which is the default' }),
    activity: Flags.boolean({ summary: 'what the posts of your newest preview of it did' }),
  }
  static override access = 'site' as const
  static override section = 'code' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'version', type: 'integer', description: 'raised when a part changes its meaning' },
      { name: 'id', type: 'string' },
      { name: 'made', type: 'string' },
      {
        name: 'page',
        type: 'object',
        fields: [
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string' },
          { name: 'type', type: 'string' },
          { name: 'culture', type: 'string', nullable: true },
          { name: 'url', type: 'string', nullable: true },
        ],
      },
      {
        name: 'workspace',
        type: 'object',
        nullable: true,
        description: 'null in Main',
        fields: [
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string' },
        ],
      },
      { name: 'status', type: 'string', description: 'drawn, outcome, failed or noTemplate' },
      {
        name: 'outcome',
        type: 'object',
        optional: true,
        description: 'the redirect or refusal its code answered with',
        fields: [
          { name: 'status', type: 'integer' },
          { name: 'location', type: 'string', optional: true },
        ],
      },
      {
        name: 'error',
        type: 'object',
        optional: true,
        description: 'what a component threw',
        fields: [
          { name: 'message', type: 'string' },
          { name: 'location', type: 'string', optional: true },
        ],
      },
      { name: 'ms', type: 'number' },
      {
        name: 'components',
        type: 'array',
        description: 'each with its drawings, and the components in it under children',
        items: {
          type: 'object',
          fields: [
            { name: 'name', type: 'string' },
            { name: 'kind', type: 'string' },
            { name: 'file', type: 'string', nullable: true },
            { name: 'extension', type: 'string', optional: true },
            { name: 'missing', type: 'boolean', optional: true },
            { name: 'changed', type: 'boolean', optional: true },
            { name: 'drawings', type: 'array' },
            { name: 'children', type: 'array' },
          ],
        },
      },
      {
        name: 'activity',
        type: 'array',
        optional: true,
        description: 'what the posts of your newest preview of it did, newest first',
        items: {
          type: 'object',
          fields: [
            { name: 'id', type: 'string' },
            { name: 'at', type: 'string' },
            { name: 'name', type: 'string', description: 'the form, or the action' },
            { name: 'action', type: 'string' },
            { name: 'page', type: 'string', nullable: true },
            { name: 'answer', type: 'string', description: 'accepted, refused or threw' },
            { name: 'status', type: 'integer' },
            {
              name: 'location',
              type: 'string',
              optional: true,
              description: 'an object where withheld or cut',
            },
            {
              name: 'message',
              type: 'string',
              optional: true,
              description: 'an object where withheld or cut',
            },
            { name: 'errors', type: 'array' },
            { name: 'sent', type: 'array' },
            { name: 'intercepted', type: 'array', description: 'what was not performed' },
            { name: 'made', type: 'array', description: 'its temporary records' },
            { name: 'queued', type: 'array', description: 'its jobs, by name' },
          ],
        },
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentInspect)
    const [{ jsonOf, workSite, workspaceNamed }, { PARTS, pageLine, partsAsked }] =
      await Promise.all([import('../../support/work-site.ts'), import('../../support/inspect.ts')])
    const site = await workSite(flags)
    try {
      if (!site.offers('content-inspect'))
        throw new CliError('refused', 'This site needs a newer crombolo to say what drew a page.', {
          hint: `${site.site} has to be upgraded first.`,
        })
      const chosen = flags.workspace ? await workspaceNamed(site, flags.workspace) : undefined
      const inOne = chosen && chosen.key !== 'main' ? chosen : undefined
      const culture = flags.culture ? `?culture=${encodeURIComponent(flags.culture)}` : ''
      const response = await site.call(
        'POST',
        `inspect/${encodeURIComponent(args.page)}${culture}`,
        undefined,
        inOne ? { 'crombolo-workspace': inOne.key } : {},
      )
      if (response.status === 403) {
        const said = (await response.clone().json()) as { code?: string; title?: string }
        if (said.code === 'turned-off') throw new CliError('refused', said.title as string)
      }
      const report = await jsonOf<DeveloperReport>(response)
      const where = site.where(inOne?.name)
      this.say(`  ${where}`)
      this.say(`  ${pageLine(report)}`)
      const width = process.stdout.columns ?? 120
      for (const part of partsAsked(flags)) {
        this.say('')
        for (const line of PARTS[part](report, width)) this.say(line)
      }
      return { where, ...report }
    } finally {
      await site.close()
    }
  }
}
