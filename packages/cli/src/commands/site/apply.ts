import { writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { describeProvenance, type FileToDelete } from '@crombolo/server'
import { RESOLUTIONS_FILE, writeResolutions } from '@crombolo/transfer'
import { Args, Flags } from '@oclif/core'
import { BaseCommand, type CommandAccess } from '../../base.ts'
import * as ops from '../../operations/commands.ts'
import { hostedOrHere } from '../../profiles/choose.ts'
import { acceptFlag } from '../../support/accept.ts'
import { mayOpenHere } from '../../support/acting.ts'
import {
  describeBundle,
  findingsOf,
  here,
  printMediaReplaced,
  printSections,
  printSitePackage,
  printTransferFindings,
} from '../../support/describe.ts'
import { backupTaken, dryRun, transferFlags, transferInput } from '../../support/flags.ts'
import { goneFlags } from '../../support/gone-flags.ts'
import {
  deleteFileFlag,
  deletesField,
  filesNamed,
  importInto,
  importWorkspaceFlags,
  keepEditsFlag,
  keepingFields,
  keepingResult,
  keepsEdits,
  localStager,
  orStagingRefused,
  sayCovered,
  sayDeletes,
  sayStaged,
  sayWouldKeep,
  stagedFields,
  stagedResult,
} from '../../support/import-staging.ts'
import { passphraseToOpen } from '../../support/prompt.ts'
import { profileFlags } from '../../support/remote.ts'
import { applyToRemote } from '../../support/remote-apply.ts'
import { buildSeed, refuseFindings, withSeedPackage } from '../../support/seed.ts'
import { siteConfig } from '../../support/site.ts'
import type { WorkspaceUse } from '../../support/workspace-name.ts'

export default class SiteApply extends BaseCommand {
  static override summary =
    'bring a site package into a workspace, here or on another site: checked, then published as any change is'
  static override description = [
    "The site package is a package directory or a .tgz. This site's own directory, the default, means its content files: content/pages, content/library and content/media, built first. An extension is installed with `crombolo extension install`, not applied.",
    'It goes into the workspace --workspace or CROMBOLO_WORKSPACE names, or with none makes a change with no workspace. Nothing on the site changes until that is published, with the line it ends with. Files the import leaves out, such as crombolo.config.ts, are named.',
    'Applying again is three-way: a change only the package made is taken, one made only here is kept, and one made in both needs --resolve. An unchanged package changes nothing.',
    '--dry-run says what it would do and changes nothing; with --save it writes the answers given into the package. --profile applies it to another site instead; a hosted one checks and applies it there.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> site apply --workspace "Spring"',
    '<%= config.bin %> site apply ./acme-bundle --dry-run',
    '<%= config.bin %> site apply --profile production --workspace "Spring" --new',
    '<%= config.bin %> site apply site.tgz --workspace "Deploy" --new --keep-edits',
  ]
  static override args = {
    bundle: Args.string({
      description: "a site package's directory or .tgz, or `.` for this site's content files",
    }),
  }
  static override flags = {
    accept: acceptFlag,
    ...transferFlags,
    label: Flags.string({ summary: 'a label for the run', helpValue: '<text>' }),
    'backup-taken': { ...backupTaken, hidden: true },
    'dry-run': dryRun,
    ...goneFlags('publish'),
    ...importWorkspaceFlags,
    'keep-edits': keepEditsFlag,
    'delete-file': deleteFileFlag,
    save: Flags.boolean({ summary: 'with --dry-run: write the answers into the package' }),
    ...profileFlags,
    structure: Flags.boolean({
      summary:
        'to a hosted site, from a site directory: send its schema, views, styles and code too, not its content alone',
    }),
  }
  static override audit = { category: 'content', action: 'Import', entityType: 'Bundle' } as const
  static override workspaceUse: WorkspaceUse = 'asks'
  static override access: CommandAccess = 'site'
  static override section: typeof BaseCommand.section = 'settings'
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'bundle', type: 'object', nullable: true },
      { name: 'counts', type: 'object' },
      { name: 'findings', type: 'array', items: { type: 'object' } },
      { name: 'outstanding', type: 'integer' },
      { name: 'saved', type: 'string', nullable: true },
      { name: 'remote', type: 'string', nullable: true },
      ...stagedFields,
      ...keepingFields,
      deletesField,
    ],
    errors: ['refused', 'auth', 'usage', 'not_found', 'unavailable'],
    outcomes: ['blocked'],
  } as const

  async run() {
    const { args, flags } = await this.parse(SiteApply)
    const into = importInto(flags, { command: this.id ?? '', argv: this.argv })
    this.workIn(into)
    flags.workspace = into.workspace
    const deleteFiles = filesNamed(flags)
    const keepEdits = keepsEdits(flags)
    const remote = hostedOrHere(flags)
    if (remote) {
      const sent = await applyToRemote(this, remote, args.bundle ?? '.', {
        ...flags,
        deleteFiles,
        keepEdits,
      })
      if (sent.dryRun) this.changedNothing = true
      if (sent.blocked) this.outcome = 'blocked'
      return sent.result
    }
    const config = await siteConfig()
    const source = args.bundle ?? '.'
    // This site's own directory is its content files, built first.
    if (resolve(source) === resolve(config.siteDir)) {
      const build = await buildSeed()
      refuseFindings(build)
      return withSeedPackage(build, (dir) =>
        this.#apply(config, dir, {
          ...flags,
          deleteFiles,
          keepEdits,
          local: true,
          'no-schema': true,
          'no-files': true,
          'replace-files': false,
          label: flags.label ?? 'content files',
        }),
      )
    }
    return this.#apply(config, source, { ...flags, deleteFiles, keepEdits })
  }

  async #apply(
    config: Awaited<ReturnType<typeof siteConfig>>,
    bundle: string,
    flags: Parameters<typeof transferInput>[1] & {
      label?: string
      'dry-run'?: boolean
      workspace?: string
      editable?: boolean
      save?: boolean
      deleteFiles: FileToDelete[]
      keepEdits: boolean
      /** The site's own content files, built here (story 060). */
      local?: boolean
    },
  ) {
    const input = {
      ...transferInput(bundle, flags),
      mayOpen: mayOpenHere,
      passphrase: await passphraseToOpen(bundle, config),
      aside: true,
      ...(flags.deleteFiles.length > 0 ? { deleteFiles: flags.deleteFiles } : {}),
      ...(flags.keepEdits ? { keepEdits: true } : {}),
    }
    const stager = localStager(config, { workspace: flags.workspace, editable: flags.editable })
    const vouch = flags.local ? ({ vouchedBy: 'site' } as const) : undefined
    if (flags['dry-run']) {
      this.changedNothing = true
      const result = await orStagingRefused(() =>
        ops.contentCheck(config, { ...input, stage: stager.stage }, vouch),
      ).finally(() => stager.close())
      for (const problem of result.problems) this.warning(`  ${problem}`)
      printSitePackage(this, result.sitePackage)
      describeBundle(this, result.bundle)
      this.say(`  signed   ${describeProvenance(result.provenance)}`)
      if (result.under) this.say(`  under    ${result.under}`)
      printSections(this, result.sections)
      printMediaReplaced(this, result.media.replaced)
      sayDeletes(this, result.deletes)
      printTransferFindings(this, result.check)
      sayCovered(this, result.covered, result.staging)
      let saved: string | null = null
      if (flags.save) {
        const target = join(result.payloadDir, RESOLUTIONS_FILE)
        await writeFile(
          target,
          writeResolutions({
            bundleId: result.bundle.id,
            under: flags.under ?? null,
            all: result.decisions.all,
            byNode: result.decisions.byNode,
          }),
        )
        saved = here(target)
        this.say(`  wrote    ${saved}`)
      }
      const c = result.check.counts
      this.say(
        `\n  would    ${c.create} create, ${c.update} update, ${c.unchanged} unchanged, ${c.skip} skip`,
      )
      // Story 877: staged whole, whatever the check finds, but for what stops any import.
      const staged = result.staging !== undefined && result.problems.length === 0
      if (result.staging && staged) sayWouldKeep(this, result.staging)
      else if (result.clean) this.say('  Nothing outstanding: it would apply cleanly.')
      else {
        this.say(
          result.check.outstanding.length > 0
            ? `  ${result.check.outstanding.length} finding(s) would stop it. Resolve them, or pass --resolve.`
            : '  It would be refused, for the reasons above.',
        )
        this.outcome = 'blocked'
      }
      return {
        bundle: result.bundle,
        counts: c,
        findings: findingsOf(result.check.findings),
        outstanding: result.check.outstanding.length,
        saved,
        remote: null,
        ...stagedResult(null),
        notes: result.staging?.notes ?? [],
        ...keepingResult(result.staging),
        deletes: result.deletes ?? null,
      }
    }

    const result = await orStagingRefused(() =>
      ops.contentImport(config, { ...input, label: flags.label, stage: stager.stage }, vouch),
    ).finally(() => stager.close())
    for (const problem of result.problems) this.warning(`  ${problem}`)
    describeBundle(this, result.bundle)
    if (result.provenance) this.say(`  signed   ${describeProvenance(result.provenance)}`)
    if (result.staged === undefined) {
      printTransferFindings(this, result.check)
      this.fail(
        'refused',
        `apply refused: ${result.check.outstanding.length || result.problems.length} finding(s) outstanding. Nothing was written.`,
        'Resolve them with --resolve, or see them with --dry-run.',
        findingsOf(result.check.outstanding),
      )
    }
    sayCovered(this, result.covered ?? [], result.edits)
    sayDeletes(this, result.deletes)
    const staged = {
      workspace: null,
      request: null,
      notes: result.notes,
      notStaged: result.notStaged,
      ...result.staged,
    }
    sayStaged(this, { ...staged, edits: result.edits })
    return {
      bundle: result.bundle,
      counts: result.check.counts,
      findings: findingsOf(result.check.findings),
      outstanding: 0,
      saved: null,
      remote: null,
      ...stagedResult(result.staged, result.notes, result.notStaged),
      ...keepingResult(result.edits),
      deletes: result.deletes ?? null,
    }
  }
}
