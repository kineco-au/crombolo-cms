import { DAMAGED_WORDS, REPAIRS, type Repair } from '@crombolo/data'
import type { ContentChecked, ContentFinding } from '@crombolo/server/content-commands'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { type ContentSite, contentSite } from '../../support/content-site.ts'
import { backupTaken, dryRun } from '../../support/flags.ts'
import { confirm } from '../../support/prompt.ts'
import { profileFlags } from '../../support/remote.ts'

const ITEM = {
  type: 'object',
  fields: [
    {
      name: 'type',
      type: 'string',
      enum: ['page', 'media', 'library-item', 'library-folder', 'type', 'workspace'],
    },
    { name: 'key', type: 'string' },
    { name: 'name', type: 'string' },
  ],
} as const

/** Stories 456 and 940: what is stored that is damaged, or whose next save would be refused. */
export default class ContentCheck extends BaseCommand {
  static override summary =
    'look for damage in what the site stores, and repair what has one answer'
  static override description = [
    'Reads the pages, media, Library and types, and lists what doesn’t agree with itself, each with what is wrong and what to do: something whose parent is gone, whose place in the tree is wrong or that no list shows; two items at one place in the order; something marked as published with nothing to show; text kept under a key its field no longer has; a deleted type still in use; a field or a sign-in page naming what is gone; a media item whose file isn’t in the store; and a workspace holding a change to something that is nowhere.',
    'It also lists each page and Library item whose blocks its next save would refuse, with every problem’s path into its value: too few or too many, a type not offered there, a field left empty or not matching its pattern. Those keep showing until they are saved.',
    'Exits 20 (problems_found) when there is anything. It changes nothing without --repair, and people can go on working while it reads.',
    '--repair shows what it would change, asks, takes a backup and changes that. `place` puts an item and what is below it where its parent is; `recycle-bin` marks what is in the recycle bin as deleted, and what isn’t as not; `order` gives each item its own place where two share one, in the order they are shown now. Then it checks again. Only an administrator may.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content check',
    '<%= config.bin %> content check -o json',
    '<%= config.bin %> content check --repair place --dry-run',
    '<%= config.bin %> content check --repair recycle-bin',
    '<%= config.bin %> content check --repair order',
  ]
  static override flags = {
    repair: Flags.string({ summary: 'put this kind of damage right', options: [...REPAIRS] }),
    yes: Flags.boolean({ summary: "don't ask", dependsOn: ['repair'] }),
    'dry-run': { ...dryRun, dependsOn: ['repair'] },
    'backup-taken': { ...backupTaken, dependsOn: ['repair'] },
    ...profileFlags,
  }
  static override audit = {
    category: 'content',
    action: 'RepairContent',
    entityType: 'Document',
  } as const
  static override access = 'site' as const
  static override section = ['site', 'library'] as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'bounded',
    confirmationBypassArg: '--yes',
    outputFields: [
      {
        name: 'findings',
        type: 'array',
        description: 'everything found, blocks a save would refuse among it',
        items: {
          type: 'object',
          fields: [
            { name: 'kind', type: 'string' },
            { name: 'item', ...ITEM },
            { name: 'culture', type: 'string', nullable: true },
            {
              name: 'workspace',
              type: 'object',
              nullable: true,
              fields: [
                { name: 'key', type: 'string' },
                { name: 'name', type: 'string' },
              ],
            },
            { name: 'problem', type: 'string' },
            { name: 'todo', type: 'string' },
            {
              name: 'repair',
              type: 'string',
              nullable: true,
              description: 'the --repair that puts it right',
            },
            {
              name: 'sharing',
              type: 'array',
              description: 'only with the kind same-place: the items at one place',
              items: ITEM,
            },
          ],
        },
      },
      {
        name: 'items',
        type: 'array',
        description: 'what has blocks its next save would refuse',
        items: {
          type: 'object',
          fields: [
            { name: 'kind', type: 'string' },
            { name: 'key', type: 'string' },
            { name: 'name', type: 'string' },
            {
              name: 'problems',
              type: 'array',
              items: {
                type: 'object',
                fields: [
                  { name: 'property', type: 'string' },
                  { name: 'culture', type: 'string' },
                  { name: 'path', type: 'string' },
                  { name: 'messages', type: 'array', items: { type: 'string' } },
                ],
              },
            },
          ],
        },
      },
      {
        name: 'repaired',
        type: 'object',
        nullable: true,
        description: 'with --repair: what it changed, or would',
        fields: [
          { name: 'repair', type: 'string' },
          {
            name: 'changes',
            type: 'array',
            items: {
              type: 'object',
              fields: [
                { name: 'item', ...ITEM },
                { name: 'from', type: 'string' },
                { name: 'to', type: 'string' },
              ],
            },
          },
          { name: 'backup', type: 'string', nullable: true },
          { name: 'changed', type: 'boolean' },
        ],
      },
    ],
    errors: ['confirmation_required', 'refused'],
    outcomes: ['problems_found'],
  } as const

  async run() {
    const { flags } = await this.parse(ContentCheck)
    const site = await contentSite(this, flags)
    this.auditedElsewhere = site.hosted !== undefined
    if (site.hosted && flags['backup-taken'])
      this.fail(
        'usage',
        '--backup-taken is for a site’s own folder.',
        'A hosted site takes its own backup first.',
      )
    const repaired = flags.repair ? await this.#repair(site, flags.repair as Repair, flags) : null
    this.changedNothing = !repaired?.changed
    const { items, findings } = this.#all(await site.checkContent({}))
    this.#list(findings, items)
    if (findings.length > 0) this.outcome = 'problems_found'
    return { findings, items, repaired }
  }

  async #repair(
    site: ContentSite,
    repair: Repair,
    flags: { yes: boolean; 'dry-run': boolean; 'backup-taken': boolean },
  ) {
    const planned = await site.repairContent({ repair, dryRun: true })
    for (const { item, from, to } of planned.changes)
      this.say(`  ${DAMAGED_WORDS[item.type]} "${item.name}" (${item.key}): ${from} → ${to}`)
    if (planned.changes.length === 0) this.say('There is nothing there to repair.')
    if (planned.changes.length === 0 || flags['dry-run']) return planned
    if (!flags.yes)
      await confirm(`Change ${planned.changes.length} item(s), with a backup first? [y/N]`, {
        bypass: '--yes',
      })
    const done = await site.repairContent({
      repair,
      shown: planned.changes.map(({ item }) => item.key),
      ...(flags['backup-taken'] ? { backupTaken: true } : {}),
    })
    if (done.backup) this.progress(`  backup   ${done.backup}`)
    this.say(`Repaired ${done.changes.length} item(s).`)
    return done
  }

  /** A site of before 0.117 answers the blocks alone. */
  #all(checked: ContentChecked): ContentChecked {
    if (checked.findings) return checked
    this.warning('This site’s Crombolo is older: it looks at blocks alone.')
    return {
      items: checked.items,
      findings: checked.items.map((each) => ({
        kind: 'blocks',
        item: {
          type: each.kind === 'element' ? 'library-item' : 'page',
          key: each.key,
          name: each.name,
        },
        culture: null,
        workspace: null,
        problem: 'Its next save would be refused.',
        todo: 'Put its blocks right and save it.',
        repair: null,
      })),
    }
  }

  #list(findings: readonly ContentFinding[], items: ContentChecked['items']): void {
    if (findings.length === 0) this.say('Nothing stored is damaged.')
    const blocks = new Map(items.map((item) => [item.key, item.problems]))
    const said = new Map<string, string[]>()
    for (const { kind, item, culture, workspace, problem, todo } of findings) {
      const at =
        workspace && item.type !== 'workspace' ? ` in the workspace "${workspace.name}"` : ''
      const heading = `${DAMAGED_WORDS[item.type]} "${item.name}" (${item.key})${at}`
      const lines =
        kind === 'blocks'
          ? (blocks.get(item.key) ?? []).map((p) => `${p.path}: ${p.messages.join(' ')}`)
          : [`${culture ? `${culture}: ` : ''}${problem} ${todo}`]
      said.set(heading, [...(said.get(heading) ?? []), ...lines])
    }
    for (const [heading, lines] of said) {
      this.say(heading)
      for (const line of lines) this.say(`  ${line}`)
    }
  }
}
