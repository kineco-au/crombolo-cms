import { basename, resolve } from 'node:path'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { problemOf } from '../../remote/client.ts'
import { jobTimeoutFlag } from '../../support/change-jobs.ts'
import { notStagedNow } from '../../support/not-staged-now.ts'
import { onSite, siteFlags, whereField } from '../../support/workspace-commands.ts'

export default class ChangesStage extends BaseCommand {
  static override summary =
    "stage a site bundle, or a site's checkout, into a workspace there as a change, measured from what was last published from its source"
  static override description = [
    "The site works out what changed since the source's base, what was published from it last, and stages that into the workspace, three ways against Main, to be looked at and published there. It never publishes.",
    'The first staging from a source names its base: --base now for the site as it is, or --base <change key> for the site as that change left it. Nothing is deleted unless --prune.',
    'Staged again from the same source, it replaces the workspace it was staged into before. With --keep-edits that workspace is updated instead, and what was edited there is kept; one nobody has opened to work in has nothing to keep and is replaced. Where both changed the same thing, or the workspace is waiting for approval, approved or scheduled, or is locked and holds anything else, nothing is staged and each conflict is listed.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> changes stage ./site --into "CI" --source ci/main --base now --profile riverside --env staging',
    '<%= config.bin %> changes stage site.tgz --into "CI" --source ci/main --dry-run',
    '<%= config.bin %> changes stage site.tgz --into "CI" --source ci/main --keep-edits',
  ]
  static override args = {
    path: Args.string({
      description: "a site bundle (.tgz or its folder), or a site's checkout",
      required: true,
    }),
  }
  static override flags = {
    ...siteFlags,
    ...jobTimeoutFlag,
    into: Flags.string({
      summary: 'the workspace it goes into, by name or key; one by that name is opened if none is',
      required: true,
      helpValue: '<workspace>',
    }),
    source: Flags.string({
      summary:
        'where it comes from, as the site remembers it: its base is what was last published from here',
      required: true,
      helpValue: '<name>',
    }),
    base: Flags.string({
      summary: "what it is measured from the first time: now, or a change's key",
      helpValue: 'now|<change>',
    }),
    prune: Flags.boolean({
      summary: 'delete what the base had and it lacks, each accepted by name as it is published',
    }),
    'keep-edits': Flags.boolean({
      summary: 'keep what was edited in the workspace since, or stage nothing where they conflict',
    }),
    'dry-run': Flags.boolean({ summary: 'say what staging it would do, and stage nothing' }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'workspace', type: 'string', nullable: true },
      // Story 834: with --keep-edits, whether it opened a workspace, and what kept its edits.
      { name: 'opened', type: 'boolean', nullable: true },
      // Story 843: whether it replaced one nobody had opened; null from a site before 0.114.0.
      { name: 'replaced', type: 'boolean', nullable: true },
      { name: 'kept', type: 'array', items: { type: 'object' } },
      { name: 'pages', type: 'array', items: { type: 'object' } },
      { name: 'files', type: 'array', items: { type: 'object' } },
      // Story 645: the action modules among the files, with their actions' ids.
      { name: 'actions', type: 'array', items: { type: 'object' } },
      { name: 'conflicts', type: 'array', items: { type: 'object' } },
      { name: 'leftOut', type: 'array', items: { type: 'string' } },
      // Story 680: the member types the site carries, by name, which are never staged.
      { name: 'memberTypes', type: 'array', items: { type: 'string' } },
      // Story 674: the workflows the site carries, by name, which are set in Main.
      { name: 'workflows', type: 'array', items: { type: 'string' } },
      { name: 'notes', type: 'array', items: { type: 'object' } },
    ],
    outcomes: ['conflicts_found'],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable', 'timeout'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ChangesStage)
    const { siteBundleBytes } = await import('../../support/site-bundle.ts')
    const path = resolve(args.path)
    let bytes: Uint8Array
    try {
      bytes = siteBundleBytes(path, basename(path))
    } catch (error) {
      this.fail('usage', error instanceof Error ? error.message : String(error))
    }
    if (flags['dry-run']) this.changedNothing = true
    return onSite(this, flags, undefined, async (site) => {
      if (flags['keep-edits'] && !site.offers('staging-keeps-edits'))
        throw new CliError(
          'refused',
          'This site needs a newer crombolo for --keep-edits, so nothing was sent.',
          { hint: 'Without it, staging again replaces the workspace and the edits made there.' },
        )
      const query = new URLSearchParams({
        source: flags.source,
        into: flags.into,
        ...(flags.base ? { base: flags.base } : {}),
        ...(flags.prune ? { prune: 'true' } : {}),
        ...(flags['keep-edits'] ? { 'keep-edits': 'true' } : {}),
        ...(flags['dry-run'] ? { check: 'true' } : {}),
      })
      const answered = await site.call('PUT', `changes/from-site?${query}`, bytes, {
        'content-type': 'application/gzip',
        'crombolo-sha256': new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
      })
      if (answered.status === 503) throw notStagedNow(await problemOf(answered))
      const body = (await answered.json().catch(() => ({}))) as {
        workspace?: string | null
        opened?: boolean
        replaced?: boolean
        kept?: Array<{ kind: string; key: string; name: string }>
        pages?: Array<{ name: string; action: string }>
        files?: Array<{ path: string; class: string }>
        actions?: Array<{ path: string; change: string; actions: string[] }>
        conflicts?: Array<{ says: string; file?: string }>
        refused?: boolean
        leftOut?: string[]
        memberTypes?: string[]
        workflows?: string[]
        notes?: Array<{ says: string }>
        title?: string
        message?: string
        detail?: string
      }
      if (!answered.ok && (answered.status !== 409 || !body.conflicts))
        this.fail(
          answered.status === 404 ? 'not_found' : 'refused',
          [body.title ?? body.message ?? `It answered ${answered.status}.`, body.detail]
            .filter(Boolean)
            .join(' '),
        )
      const nothing = body.refused === true
      if (nothing && !flags['keep-edits'])
        this.fail(
          'refused',
          [
            'It was refused, and nothing was staged:',
            ...(body.conflicts ?? []).map((c) => `  ${c.file ? `${c.file}: ` : ''}${c.says}`),
          ].join('\n'),
        )
      if (!nothing) {
        for (const p of body.pages ?? []) this.say(`  page  ${p.action.padEnd(7)} ${p.name}`)
        for (const a of body.actions ?? [])
          this.say(`  action  ${a.change.padEnd(7)} ${a.path}  ${a.actions.join(', ')}`)
        for (const f of body.files ?? []) this.say(`  file  ${f.path} (${f.class})`)
      }
      for (const c of body.conflicts ?? []) this.say(`  conflict  ${c.says}`)
      for (const k of body.kept ?? []) this.say(`  kept  ${k.name}, as edited in the workspace`)
      for (const n of body.notes ?? []) this.say(`  note  ${n.says}`)
      if ((body.leftOut ?? []).length > 0)
        this.say(`  left out: ${(body.leftOut ?? []).join(', ')}`)
      if ((body.conflicts ?? []).length > 0) this.outcome = 'conflicts_found'
      const at = `${flags.into}${body.workspace ? ` (${body.workspace})` : ''}`
      const would = body.replaced
        ? `it replaces ${flags.into}, which nobody has opened`
        : body.opened
          ? `it opens ${flags.into}`
          : `it updates ${flags.into}`
      this.say(
        nothing
          ? '  Nothing was staged.'
          : flags['dry-run']
            ? `  Nothing was staged: without --dry-run ${flags['keep-edits'] ? would : 'it is'}.`
            : body.replaced
              ? `  replaced ${at}, which nobody had opened`
              : flags['keep-edits'] && !body.opened
                ? `  updated ${at}`
                : `  staged into ${at}`,
      )
      return {
        workspace: body.workspace ?? null,
        opened: body.opened ?? null,
        replaced: body.replaced ?? null,
        kept: body.kept ?? [],
        pages: body.pages ?? [],
        files: body.files ?? [],
        actions: body.actions ?? [],
        conflicts: body.conflicts ?? [],
        leftOut: body.leftOut ?? [],
        memberTypes: body.memberTypes ?? [],
        workflows: body.workflows ?? [],
        notes: body.notes ?? [],
      }
    })
  }
}
