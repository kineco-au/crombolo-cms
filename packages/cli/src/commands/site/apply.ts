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
  describePlaced,
  findingsOf,
  here,
  printMediaReplaced,
  printSections,
  printSitePackage,
  printTransferFindings,
} from '../../support/describe.ts'
import { backupTaken, dryRun, transferFlags, transferInput } from '../../support/flags.ts'
import {
  deleteFileFlag,
  deletesField,
  filesNamed,
  importWorkspaceFlags,
  keepEditsFlag,
  keepingFields,
  keepingResult,
  keepsEdits,
  localStager,
  maySkipWorkflows,
  orStagingRefused,
  sayCovered,
  sayDeletes,
  sayStaged,
  sayWouldKeep,
  sharedServer,
  skipWorkflowsFlag,
  stagedFields,
  stagedResult,
  toMainFlag,
} from '../../support/import-staging.ts'
import { passphraseToOpen } from '../../support/prompt.ts'
import { profileFlags } from '../../support/remote.ts'
import { applyToRemote } from '../../support/remote-apply.ts'
import { buildSeed, refuseFindings, withSeedPackage } from '../../support/seed.ts'
import { siteConfig } from '../../support/site.ts'

export default class SiteApply extends BaseCommand {
  static override summary =
    'apply a site package here or to another site: checked, backed up, one transaction'
  static override description = [
    "The site package is a package directory or a .tgz. It replaces what it carries: this site's code, config and dependencies among them, which the check lists first. This site's own directory, the default, means its content files: content/pages, content/library and content/media, built first. An extension is installed with `crombolo extension install`, not applied.",
    'Applying again is three-way: a change only the package made is taken, one made only here is kept, and one made in both needs --resolve. An unchanged package changes nothing. `site revert <run>` puts it back.',
    '--dry-run says what it would do and changes nothing; with --save it writes the answers given into the package. --profile applies it to another site instead; a hosted one checks and applies it there.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> site apply --publish',
    '<%= config.bin %> site apply ./acme-bundle --dry-run',
    '<%= config.bin %> site apply --profile production --publish',
    '<%= config.bin %> site apply site.tgz --workspace "Deploy" --keep-edits',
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
    'backup-taken': backupTaken,
    'dry-run': dryRun,
    'skip-workflows': skipWorkflowsFlag,
    ...importWorkspaceFlags,
    'keep-edits': keepEditsFlag,
    'delete-file': deleteFileFlag,
    'to-main': toMainFlag,
    save: Flags.boolean({ summary: 'with --dry-run: write the answers into the package' }),
    ...profileFlags,
    structure: Flags.boolean({
      summary:
        'to a hosted site, from a site directory: send its schema, views, styles and code too, not its content alone',
    }),
  }
  static override audit = { category: 'content', action: 'Import', entityType: 'Bundle' } as const
  static override access: CommandAccess = 'site'
  static override section: typeof BaseCommand.section = 'settings'
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'runId', type: 'string', nullable: true },
      { name: 'bundle', type: 'object', nullable: true },
      { name: 'counts', type: 'object' },
      { name: 'findings', type: 'array', items: { type: 'object' } },
      { name: 'outstanding', type: 'integer' },
      { name: 'backup', type: 'string', nullable: true },
      { name: 'published', type: 'integer' },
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
    const deleteFiles = filesNamed(flags)
    const keepEdits = keepsEdits(flags)
    const remote = hostedOrHere(flags)
    if (!remote) maySkipWorkflows(flags['skip-workflows'])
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
      'backup-taken'?: boolean
      'dry-run'?: boolean
      'skip-workflows'?: boolean
      workspace?: string
      editable?: boolean
      'to-main'?: boolean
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
      ...(flags.deleteFiles.length > 0 ? { deleteFiles: flags.deleteFiles } : {}),
      ...(flags.keepEdits ? { keepEdits: true } : {}),
    }
    const stager = localStager(config, {
      workspace: flags.workspace,
      editable: flags.editable,
      toMain: flags['to-main'],
    })
    const vouch = flags.local ? ({ vouchedBy: 'site' } as const) : undefined
    if (flags['dry-run']) {
      this.changedNothing = true
      const result = await orStagingRefused(() =>
        ops.contentCheck(
          config,
          { ...input, skipWorkflows: flags['skip-workflows'] === true, stage: stager.stage },
          vouch,
        ),
      ).finally(() => stager.close())
      for (const problem of result.problems) this.warning(`  ${problem}`)
      printSitePackage(this, result.sitePackage)
      describeBundle(this, result.bundle)
      this.say(`  signed   ${describeProvenance(result.provenance)}`)
      if (result.under) this.say(`  under    ${result.under}`)
      printSections(this, result.sections)
      printMediaReplaced(this, result.media.replaced)
      if (result.code.length > 0)
        this.say(
          `  code     ${result.code.length} file(s) would change; live after \`crombolo restart\``,
        )
      sayDeletes(this, result.deletes)
      printTransferFindings(this, result.check)
      for (const refusal of result.publishRefusals)
        this.say(`  would not publish  ${refusal.key}: ${refusal.reason}`)
      const skip = flags['skip-workflows'] === true
      sayCovered(this, result.covered, skip, result.staging)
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
        runId: null,
        bundle: result.bundle,
        counts: c,
        findings: findingsOf(result.check.findings),
        outstanding: result.check.outstanding.length,
        backup: null,
        published: 0,
        saved,
        remote: null,
        ...stagedResult(null),
        notes: result.staging?.notes ?? [],
        ...keepingResult(result.staging),
        deletes: result.deletes ?? null,
      }
    }

    const result = await orStagingRefused(async () =>
      ops.contentImport(
        config,
        {
          ...input,
          ...(await sharedServer(config, stager)),
          publish: flags.publish,
          label: flags.label,
          backupTaken: flags['backup-taken'],
          skipWorkflows: flags['skip-workflows'] === true,
          stage: stager.stage,
        },
        vouch,
      ),
    ).finally(() => stager.close())
    for (const problem of result.problems) this.warning(`  ${problem}`)
    // Story 695: staged into a workspace and sent for approval; nothing here changed.
    if (result.staged !== undefined) {
      describeBundle(this, result.bundle)
      sayCovered(this, result.covered ?? [], false, result.edits)
      sayDeletes(this, result.deletes)
      sayStaged(this, {
        workspace: result.staged?.workspace ?? null,
        request: result.staged?.request ?? null,
        notSent: result.staged?.notSent,
        notStaged: result.staged?.notStaged,
        notes: result.staged?.notes ?? result.notes,
        publishedToMain: result.staged?.publishedToMain,
        edits: result.edits,
      })
      return {
        runId: null,
        bundle: result.bundle,
        counts: result.check.counts,
        findings: [],
        outstanding: 0,
        backup: null,
        published: 0,
        saved: null,
        remote: null,
        ...stagedResult(result.staged, result.notes),
        ...keepingResult(result.edits),
        deletes: result.deletes ?? null,
      }
    }
    if (result.backup.path) this.progress(`  backup   ${result.backup.path}`)
    describeBundle(this, result.bundle)
    if (result.provenance) this.say(`  signed   ${describeProvenance(result.provenance)}`)
    if (!result.runId) {
      printTransferFindings(this, result.check)
      // Staged, then applied in one transaction: a refusal leaves nothing behind.
      this.fail(
        'refused',
        `apply refused: ${result.check.outstanding.length || result.problems.length} finding(s) outstanding. Nothing was written.`,
        'Resolve them with --resolve, or see them with --dry-run.',
        findingsOf(result.check.outstanding),
      )
    }
    const c = result.check.counts
    this.say(`  run      ${result.runId}`)
    this.say(
      `  applied  ${c.create} created, ${c.update} updated, ${c.unchanged} unchanged, ${c.skip} skipped`,
    )
    const placed = describePlaced(result.blobs)
    if (placed) this.say(`  blobs    ${placed}`)
    if (result.sections) {
      this.say(
        `  files    ${result.sections.written.length} written` +
          (result.sections.replaced.length > 0
            ? `, ${result.sections.replaced.length} replaced`
            : ''),
      )
      if (result.sections.schema) this.say(`  schema   ${result.sections.schema.action}`)
      if (result.sections.dictionary)
        this.say(`  dict     ${result.sections.dictionary.imported} imported`)
      printMediaReplaced(this, result.mediaReplaced)
      if (result.replacedFilesKept)
        this.say(`  kept     ${here(result.replacedFilesKept)}  (the files it replaced)`)
    }
    if (result.code)
      this.say(
        `  code     ${result.code.written.length} file(s) installed${result.code.installed ? ', dependencies installed' : ''}; live after \`crombolo restart\``,
      )
    if (result.published > 0) this.say(`  published ${result.published} node(s)`)
    for (const failure of result.publishFailures)
      this.warning(`  not published  ${failure.key}: ${failure.reason}`)
    for (const says of result.timesLeft ?? []) this.warning(`  left out  ${says}`)
    for (const finding of result.check.findings.filter((f) => f.kind === 'auto'))
      this.say(`  [auto    ] ${finding.message}`)
    sayCovered(this, result.withoutApproval ?? [], true)
    this.say(`\nDone. \`crombolo site revert ${result.runId}\` puts it back.`)
    return {
      runId: result.runId,
      bundle: result.bundle,
      counts: c,
      findings: findingsOf(result.check.findings),
      outstanding: 0,
      backup: result.backup.path ?? null,
      published: result.published,
      saved: null,
      remote: null,
      ...stagedResult(null),
      ...keepingResult(null),
      deletes: null,
    }
  }
}
