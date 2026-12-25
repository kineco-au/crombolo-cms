import type { DeveloperReport } from '@crombolo/core'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { consoleAside } from '../../support/console-aside.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

const LOGS_FIELD = {
  name: 'logs',
  type: 'object',
  optional: true,
  description: 'what the page logged, newest first, and how many lines there were',
  fields: [
    {
      name: 'lines',
      type: 'array',
      items: {
        type: 'object',
        fields: [
          { name: 'n', type: 'integer' },
          { name: 'at', type: 'string' },
          { name: 'level', type: 'string', description: 'info, warning or error' },
          { name: 'text', type: 'string', description: 'an object where withheld or cut' },
          { name: 'from', type: 'string', description: 'site or crombolo' },
          {
            name: 'drawing',
            type: 'integer',
            optional: true,
            description: 'the id of the drawing whose code was running',
          },
          { name: 'middleware', type: 'string', optional: true },
        ],
      },
    },
    { name: 'site', type: 'integer', description: 'with Crombolo’s warnings and errors' },
    { name: 'information', type: 'integer', description: 'Crombolo’s information lines' },
    {
      name: 'waiting',
      type: 'boolean',
      optional: true,
      description: 'what after() was given has not all been run',
    },
  ],
} as const

/** What drew a page (story 799). */
export default class ContentInspect extends BaseCommand {
  static override summary =
    'what drew a page: its components, their files, props and times, and its data'
  static override description = [
    'Draws the page’s draft as preview does, for a visitor who is not signed in, and lists the components that drew it, nested as they sit on the page. One drawn many times in a list is one line with its count, and the first’s props. A prop or a property whose name reads as a password, token, secret or credential is withheld.',
    '--activity lists what you posted from your newest preview of it with the developer tools on, newest first: what each form or action was sent, what it answered, what was not performed, and the temporary records and jobs it made. A sensitive answer is withheld from someone who may not see one.',
    '--logs lists what the page’s code wrote with console as it was drawn, and what those posts wrote, newest first, with Crombolo’s warnings and errors of them, each with the component or the post that wrote it. --everything adds Crombolo’s information lines. The newest two hundred of each are kept.',
    'It needs Code, and a site with the developer tools on: in development they are, and elsewhere CROMBOLO_DEVELOPER_TOOLS=true turns them on.',
    '--problems is a check for CI: it exits 20 where the page’s code has any. It waits for the type check, which runs in development, and says when types were not checked, as on any other site and in a workspace that changed the code.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content inspect /Home',
    '<%= config.bin %> content inspect /Home --data',
    '<%= config.bin %> content inspect /Home --workspace "Spring sale"',
    '<%= config.bin %> content inspect /Home --activity',
    '<%= config.bin %> content inspect /Home --logs --everything',
    '<%= config.bin %> content inspect /Home --profile production -o json',
    '<%= config.bin %> content inspect /Home --timing',
    '<%= config.bin %> content inspect /Home --route',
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
    data: Flags.boolean({
      summary:
        'the values it and its blocks were given, where each came from, and what else it read',
    }),
    activity: Flags.boolean({ summary: 'what the posts of your newest preview of it did' }),
    logs: Flags.boolean({ summary: 'what it and those posts logged' }),
    everything: Flags.boolean({
      summary: 'with --logs or -o json, Crombolo’s information lines as well',
    }),
    timing: Flags.boolean({
      summary: 'what its time went on: each component, slowest first, and the lookups it made',
    }),
    route: Flags.boolean({
      summary: 'how its address was answered, and what a visitor there is sent',
    }),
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
          {
            name: 'by',
            type: 'integer',
            optional: true,
            description: 'the id of the drawing whose code answered',
          },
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
        name: 'data',
        type: 'object',
        optional: true,
        description: 'what the page was given, and what else its render read',
        fields: [
          {
            name: 'properties',
            type: 'array',
            description:
              'from says where a value came from: own, language, ancestor, default or nothing',
            items: {
              type: 'object',
              fields: [
                { name: 'alias', type: 'string' },
                { name: 'from', type: 'string' },
                { name: 'culture', type: 'string', nullable: true, optional: true },
                { name: 'page', type: 'string', optional: true },
              ],
            },
          },
          { name: 'blocks', type: 'object', description: 'each block drawn, by its key' },
          { name: 'language', type: 'string', nullable: true },
          { name: 'visitor', type: 'object', nullable: true, description: 'null signed out' },
          { name: 'settings', type: 'array', description: 'the aliases read' },
          {
            name: 'dictionary',
            type: 'array',
            description: 'culture is the language the words are in, null for none',
          },
        ],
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
            { ...LOGS_FIELD, description: 'what it logged, as the page’s logs' },
          ],
        },
      },
      LOGS_FIELD,
      {
        name: 'timing',
        type: 'object',
        optional: true,
        description: 'the lookups its time went on, beside each drawing’s own ms',
        fields: [
          {
            name: 'lookups',
            type: 'array',
            description:
              'by is the number of the drawing that made them, null for the page’s generateMetadata; ms how much of its time they took',
            items: {
              type: 'object',
              fields: [
                { name: 'by', type: 'integer', nullable: true },
                { name: 'count', type: 'integer' },
                { name: 'ms', type: 'number' },
                {
                  name: 'lookups',
                  type: 'array',
                  description: 'the slowest first',
                  items: {
                    type: 'object',
                    fields: [
                      { name: 'kind', type: 'string', description: 'site, query or search' },
                      { name: 'name', type: 'string' },
                      { name: 'args', type: 'array' },
                      { name: 'ms', type: 'number', nullable: true },
                    ],
                  },
                },
              ],
            },
          },
          {
            name: 'metadata',
            type: 'object',
            optional: true,
            description: 'the page’s generateMetadata, where it has one',
            fields: [{ name: 'ms', type: 'number', nullable: true }],
          },
        ],
      },
      {
        name: 'route',
        type: 'object',
        optional: true,
        description: 'how its address was matched, and what a visitor there is sent',
        fields: [
          { name: 'address', type: 'string', nullable: true },
          { name: 'domain', type: 'string', nullable: true },
          {
            name: 'language',
            type: 'object',
            nullable: true,
            fields: [
              { name: 'code', type: 'string' },
              { name: 'name', type: 'string' },
            ],
          },
          { name: 'typeName', type: 'string', nullable: true },
          {
            name: 'template',
            type: 'object',
            nullable: true,
            fields: [
              { name: 'file', type: 'string', nullable: true },
              { name: 'extension', type: 'string', optional: true },
            ],
          },
          {
            name: 'middleware',
            type: 'array',
            description: 'in order: those that take its address, none of which this command runs',
            items: {
              type: 'object',
              fields: [
                { name: 'name', type: 'string' },
                { name: 'stage', type: 'string', description: 'request, route or page' },
                { name: 'ran', type: 'boolean' },
              ],
            },
          },
          { name: 'middlewareError', type: 'string', optional: true },
          {
            name: 'visitor',
            type: 'object',
            description: 'as its published version is sent to someone signed out',
            fields: [
              {
                name: 'status',
                type: 'string',
                description:
                  'shared, notShared, membersOnly, unpublished, redirected or notRendered',
              },
              { name: 'cacheControl', type: 'string', optional: true },
              { name: 'keptFor', type: 'integer', nullable: true, description: 'in seconds' },
              { name: 'memberFiles', type: 'array', items: { type: 'string' } },
              { name: 'location', type: 'string', optional: true },
              { name: 'message', type: 'string', optional: true },
            ],
          },
        ],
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
    const [
      { jsonOf, workSite, workspaceNamed },
      { hasProblems, PARTS, pageLine, partsAsked, withoutInformation },
    ] = await Promise.all([
      import('../../support/work-site.ts'),
      import('../../support/inspect.ts'),
    ])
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
      const ask = () =>
        site.call(
          'POST',
          `inspect/${encodeURIComponent(args.page)}${asked && `?${asked}`}`,
          undefined,
          inOne ? { 'crombolo-workspace': inOne.key } : {},
        )
      const response = await (site.kind === 'local' ? consoleAside(ask) : ask())
      if (response.status === 403) {
        const said = (await response.clone().json()) as { code?: string; title?: string }
        if (said.code === 'turned-off') throw new CliError('refused', said.title as string)
      }
      const all = await jsonOf<DeveloperReport>(response)
      const report = flags.everything ? all : withoutInformation(all)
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
