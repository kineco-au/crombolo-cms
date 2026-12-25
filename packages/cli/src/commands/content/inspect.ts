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
    'It needs Code, and a site with the developer tools on: in development they are, and elsewhere CROMBOLO_DEVELOPER_TOOLS=true turns them on.',
    '--problems is a check for CI: it exits 20 where the page’s code has any. It waits for the type check, which runs in development, and says when types were not checked, as on any other site and in a workspace that changed the code.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content inspect /Home',
    '<%= config.bin %> content inspect /Home --workspace "Spring sale"',
    '<%= config.bin %> content inspect /Home --profile production -o json',
    '<%= config.bin %> content inspect /Home --problems',
    '<%= config.bin %> content inspect /Home --head',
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
    problems: Flags.boolean({
      summary:
        'type errors, missing components and dictionary items with no words; exits 20 for any',
    }),
    head: Flags.boolean({ summary: 'what its head says, and what is missing from it' }),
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
        name: 'problems',
        type: 'object',
        optional: true,
        description: 'what is wrong with the page’s code',
        fields: [
          {
            name: 'types',
            type: 'object',
            fields: [
              {
                name: 'state',
                type: 'string',
                description:
                  'checked, checking, unchecked, or off where the site is not in development',
              },
              { name: 'note', type: 'string', optional: true },
            ],
          },
          {
            name: 'list',
            type: 'array',
            description:
              'each a type, missing, gap or dictionary problem, with the number of the drawing it is about, under by',
            items: {
              type: 'object',
              fields: [
                { name: 'kind', type: 'string' },
                { name: 'file', type: 'string', optional: true },
                { name: 'line', type: 'integer', optional: true },
                { name: 'message', type: 'string', optional: true },
                { name: 'of', type: 'string', optional: true },
                { name: 'type', type: 'string', optional: true, nullable: true },
                { name: 'typeName', type: 'string', optional: true },
                { name: 'reason', type: 'string', optional: true },
                { name: 'was', type: 'string', optional: true },
                { name: 'key', type: 'string', optional: true },
                { name: 'culture', type: 'string', optional: true, nullable: true },
                { name: 'name', type: 'string', optional: true },
                { name: 'by', type: 'integer', nullable: true },
              ],
            },
          },
        ],
      },
      {
        name: 'head',
        type: 'object',
        optional: true,
        description: 'what the page’s head says; absent where no page was drawn',
        fields: [
          {
            name: 'missing',
            type: 'array',
            description:
              'title, description, canonical, a language with no link, or structured data that does not parse',
            items: {
              type: 'object',
              fields: [
                { name: 'kind', type: 'string' },
                { name: 'culture', type: 'string', optional: true },
                { name: 'name', type: 'string', optional: true },
                { name: 'line', type: 'integer', optional: true },
                { name: 'column', type: 'integer', optional: true },
                { name: 'by', type: 'integer', optional: true, nullable: true },
              ],
            },
          },
          {
            name: 'entries',
            type: 'array',
            description: 'each with the number of the drawing that wrote it, under by',
            items: {
              type: 'object',
              fields: [
                { name: 'kind', type: 'string' },
                { name: 'name', type: 'string', optional: true },
                { name: 'value', type: 'string' },
                { name: 'by', type: 'integer', nullable: true },
              ],
            },
          },
        ],
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
    outcomes: ['problems_found'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentInspect)
    const [{ jsonOf, workSite, workspaceNamed }, { hasProblems, PARTS, pageLine, partsAsked }] =
      await Promise.all([import('../../support/work-site.ts'), import('../../support/inspect.ts')])
    const site = await workSite(flags)
    try {
      if (!site.offers('content-inspect'))
        throw new CliError('refused', 'This site needs a newer crombolo to say what drew a page.', {
          hint: `${site.site} has to be upgraded first.`,
        })
      const chosen = flags.workspace ? await workspaceNamed(site, flags.workspace) : undefined
      const inOne = chosen && chosen.key !== 'main' ? chosen : undefined
      const asked = new URLSearchParams({
        ...(flags.culture ? { culture: flags.culture } : {}),
        ...(flags.problems ? { types: 'settled' } : {}),
      }).toString()
      const response = await site.call(
        'POST',
        `inspect/${encodeURIComponent(args.page)}${asked && `?${asked}`}`,
        undefined,
        inOne ? { 'crombolo-workspace': inOne.key } : {},
      )
      if (response.status === 403) {
        const said = (await response.clone().json()) as { code?: string; title?: string }
        if (said.code === 'turned-off') throw new CliError('refused', said.title as string)
      }
      const report = await jsonOf<DeveloperReport>(response)
      if (flags.problems && !report.problems)
        throw new CliError(
          'refused',
          'This site needs a newer crombolo to list a page’s problems.',
          {
            hint: `${site.site} has to be upgraded first.`,
          },
        )
      if (flags.problems && hasProblems(report)) this.outcome = 'problems_found'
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
