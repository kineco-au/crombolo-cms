import { basename } from 'node:path'
import { TransferRunRepository } from '@crombolo/data'
import { bootstrapDatabase, type FilesDeleted, type FileToDelete } from '@crombolo/server'
import type { RuleLeft, TakenDown } from '@crombolo/transfer'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import * as ops from '../../operations/commands.ts'
import { type HostedSite, hostedOrHere } from '../../profiles/choose.ts'
import { acceptFlag } from '../../support/accept.ts'
import { mayOpenHere } from '../../support/acting.ts'
import {
  counted,
  describeBundle,
  describePlaced,
  findingsOf,
  here,
  printTransferFindings,
  sayHeldChanges,
  sayRulesLeft,
  sayTakesDown,
} from '../../support/describe.ts'
import { backupTaken } from '../../support/flags.ts'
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
  orStagingRefused,
  sayCovered,
  sayDeletes,
  sayStaged,
  sharedServer,
  skipWorkflowsFlag,
  stagedFields,
  stagedResult,
  toMainFlag,
} from '../../support/import-staging.ts'
import { confirm, passphraseForPeople, passphraseToOpen } from '../../support/prompt.ts'
import { profileFlags } from '../../support/remote.ts'
import { applyToRemote } from '../../support/remote-apply.ts'
import { siteConfig } from '../../support/site.ts'

/**
 * Replace this site with a whole-site file (story 105). It always says first
 * what would be replaced, and changes nothing without `--replace` or
 * `--replace-all`.
 */
export default class SiteImport extends BaseCommand {
  static override summary = 'replace this site with a whole-site package; says what first'
  static override description = [
    "Changes nothing without a mode. --replace recycles the content and media the file lacks; --replace-all deletes them (typed confirmation, or --yes). Neither touches this site's members or users: they move with `members import` and `users import`.",
    'With --workspace and --delete-file or --keep-edits it replaces nothing: the file goes into the workspace, and only the files named are deleted there. That alone can go to another site, with --profile.',
    'Domains, the secret key and settings always stay. Undone with `site revert --last`.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> site import site.tgz',
    '<%= config.bin %> site import site.tgz --replace',
    '<%= config.bin %> site import site.tgz --workspace "Deploy" --delete-file components/routes/old.ts',
    '<%= config.bin %> site import site.tgz --workspace "Deploy" --keep-edits',
  ]
  static override args = {
    file: Args.string({
      required: true,
      description: 'a whole-site file (crombolo site export)',
    }),
  }
  static override flags = {
    accept: acceptFlag,
    replace: Flags.boolean({
      summary: 'replace this site: what it loses is recycled',
    }),
    'replace-all': Flags.boolean({
      summary: 'make it exactly the file: what it loses is deleted',
    }),
    yes: Flags.boolean({ summary: "with --replace-all: don't ask" }),
    'allow-missing-media': Flags.boolean({
      summary: 'import media items whose files the file does not carry',
    }),
    'backup-taken': backupTaken,
    'skip-workflows': skipWorkflowsFlag,
    ...importWorkspaceFlags,
    'to-main': toMainFlag,
    'delete-file': deleteFileFlag,
    'keep-edits': keepEditsFlag,
    ...profileFlags,
  }
  static override audit = { category: 'content', action: 'Import', entityType: 'Bundle' } as const
  static override access = 'site' as const
  static override section = 'settings' as const
  static override adminOnly = true
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      { name: 'bundle', type: 'object' },
      { name: 'brings', type: 'object' },
      { name: 'leaving', type: 'object' },
      { name: 'restoring', type: 'object' },
      {
        name: 'takesDown',
        type: 'array',
        items: { type: 'object' },
        description:
          'the pages and Library items live here that the file has unpublished, with the languages where it is some of them',
      },
      {
        name: 'staysLive',
        type: 'array',
        items: { type: 'object' },
        description:
          'those left live, as the file is of drafts and from a release that did not say what was live',
      },
      {
        name: 'rulesLeft',
        type: 'array',
        items: { type: 'object' },
        description:
          "the pages and media items that stay for the people they are for here, as the file doesn't say who may see them",
      },
      { name: 'filesRemoved', type: 'array', items: { type: 'string' } },
      { name: 'runId', type: 'string', nullable: true },
      { name: 'backup', type: 'string', nullable: true },
      {
        name: 'siteData',
        type: 'object',
        nullable: true,
        description:
          "the site's own data the file carried: tables and rows written, what was skipped",
      },
      ...stagedFields,
      ...keepingFields,
      deletesField,
    ],
    errors: ['usage', 'confirmation_required', 'refused', 'auth', 'not_found'],
  } as const

  async run() {
    const { args, flags } = await this.parse(SiteImport)
    if (args.file === 'umbraco')
      this.fail(
        'usage',
        'The Umbraco importer has left the CMS.',
        'Older releases keep `crombolo import umbraco`.',
      )
    const deleteFiles = filesNamed(flags)
    const keepEdits = keepsEdits(flags)
    const hosted = hostedOrHere(flags)
    if (deleteFiles.length > 0) {
      if (flags.replace || flags['replace-all'])
        this.fail(
          'usage',
          '--delete-file is for an import that replaces nothing.',
          'A replace deletes everything the file lacks: leave out one or the other.',
        )
      return this.#intoWorkspace(args.file, hosted, { ...flags, deleteFiles, keepEdits })
    }
    if (keepEdits && !flags.replace && !flags['replace-all'])
      return this.#intoWorkspace(args.file, hosted, { ...flags, deleteFiles, keepEdits })
    if (hosted)
      this.fail(
        'usage',
        `Only an import with --delete-file or --keep-edits goes to ${hosted.name}, and it replaces nothing.`,
        `Send a package there with \`crombolo site apply ${args.file} --profile ${hosted.name}\`.`,
      )
    const config = await siteConfig()
    const replace: ops.ReplaceMode | undefined = flags['replace-all']
      ? 'replace-all'
      : flags.replace
        ? 'replace'
        : undefined
    const dir = await ops.unpackBundle(args.file, config.siteDir)
    const manifest = ops.readBundle(dir, config.siteDir).set.manifest
    const passphrase =
      manifest.siteData !== undefined
        ? await passphraseForPeople()
        : await passphraseToOpen(dir, config)
    const allowMissingBlobs = flags['allow-missing-media']

    const { check, summary } = await ops.siteReplaceCheck(config, {
      bundle: dir,
      passphrase,
      replace: replace ?? 'replace',
      mayOpen: mayOpenHere,
      allowMissingBlobs,
    })
    describeBundle(this, check.bundle)
    const c = check.check.counts
    this.say(`  brings   ${c.create} new, ${c.update} changed, ${c.unchanged} unchanged`)
    const fate = replace === 'replace-all' ? 'deleted' : 'recycled'
    if (Object.keys(summary.leaving).length > 0)
      this.say(`  ${fate.padEnd(8)} ${counted(summary.leaving)} not in the file`)
    const restoring = summary.restoring ?? {}
    if (Object.keys(restoring).length > 0)
      this.say(`  restores ${counted(restoring)} from the recycle bin`)
    sayTakesDown(this, summary)
    sayRulesLeft(this, summary)
    const schema = summary.schema
    if (schema?.refused) this.say(`  schema   not applied: ${schema.refused}`)
    else if (schema && (schema.from !== schema.to || schema.retiredTypes.length > 0))
      this.say(
        `  schema   ${schema.from === schema.to ? `stays at ${schema.to}` : `goes from ${schema.from} to ${schema.to}`}${schema.retiredTypes.length > 0 ? `, retiring ${schema.retiredTypes.join(', ')}` : ''}`,
      )
    if (summary.filesRemoved.length > 0) {
      this.say(
        `  removes  ${summary.filesRemoved.length} file(s) not in the file, kept for a revert:`,
      )
      for (const path of summary.filesRemoved.slice(0, 20)) this.say(`    ${here(path)}`)
      if (summary.filesRemoved.length > 20)
        this.say(`    … and ${summary.filesRemoved.length - 20} more`)
    }
    this.say("  keeps    members, users, domains, the secret key and this environment's settings")
    for (const problem of check.problems) this.warning(`  ${problem}`)
    const skip = flags['skip-workflows'] === true
    sayCovered(this, check.covered, skip)
    const result = {
      bundle: check.bundle,
      brings: c,
      leaving: summary.leaving,
      restoring,
      takesDown: summary.takesDown,
      staysLive: summary.staysLive ?? [],
      rulesLeft: summary.rulesLeft,
      filesRemoved: summary.filesRemoved.map(here),
      runId: null as string | null,
      backup: null as string | null,
      ...stagedResult(null),
      ...keepingResult(null),
      deletes: null as FilesDeleted | null,
    }

    if (!replace)
      this.fail(
        'usage',
        'Nothing was changed: a mode says how to replace this site.',
        'Pass --replace (what it loses is recycled), or --replace-all to make it exactly the file (deleted).',
      )
    if (replace === 'replace-all' && !flags.yes)
      await confirm(
        `  This deletes for good. Type the site's name (${config.siteName}) to go on:`,
        {
          bypass: '--yes',
          answer: config.siteName,
        },
      )

    const stager = localStager(config, {
      workspace: flags.workspace,
      editable: flags.editable,
      toMain: flags['to-main'],
    })
    const imported = await orStagingRefused(async () =>
      ops.contentImport(config, {
        ...(await sharedServer(config, stager)),
        bundle: dir,
        passphrase,
        replace,
        allowMissingBlobs,
        mayOpen: mayOpenHere,
        label: `${replace} from ${basename(args.file)}`,
        backupTaken: flags['backup-taken'],
        skipWorkflows: skip,
        ...(keepEdits ? { keepEdits } : {}),
        stage: stager.stage,
      }),
    ).finally(() => stager.close())
    for (const problem of imported.problems) this.warning(`  ${problem}`)
    // Story 695: staged into a workspace and sent for approval; nothing here changed.
    if (imported.staged !== undefined) {
      sayStaged(this, {
        workspace: imported.staged?.workspace ?? null,
        request: imported.staged?.request ?? null,
        notSent: imported.staged?.notSent,
        notStaged: imported.staged?.notStaged,
        notes: imported.staged?.notes ?? imported.notes,
        publishedToMain: imported.staged?.publishedToMain,
        edits: imported.edits,
      })
      return {
        ...result,
        ...stagedResult(imported.staged, imported.notes),
        ...keepingResult(imported.edits),
      }
    }
    if (imported.backup.path) this.progress(`  backup   ${imported.backup.path}`)
    if (!imported.runId) {
      printTransferFindings(this, imported.check)
      this.fail(
        'refused',
        'replace refused. Nothing was changed.',
        undefined,
        findingsOf(imported.check.outstanding),
      )
    }
    const counts = imported.check.counts
    this.say(`  run      ${imported.runId}`)
    this.say(
      `  applied  ${counts.create} created, ${counts.update} updated, ${counts.unchanged} unchanged`,
    )
    const placed = describePlaced(imported.blobs)
    if (placed) this.say(`  media    ${placed}`)
    if (imported.sections?.schema) this.say(`  schema   ${imported.sections.schema.action}`)
    if (imported.published > 0) this.say(`  published ${imported.published} page(s)`)
    sayHeldChanges(this, imported.bundle)
    for (const failure of imported.publishFailures)
      this.warning(`  not published  ${failure.key}: ${failure.reason}`)
    for (const says of imported.timesLeft ?? []) this.warning(`  left out  ${says}`)
    if (imported.siteData) {
      this.say(
        `  site data  ${imported.siteData.tables} table(s), ${imported.siteData.rows} row(s) replaced; a revert leaves them, the backup has what was here`,
      )
      for (const skipped of imported.siteData.skipped)
        this.warning(`  skipped  ${skipped}: this site has no place for it`)
    }
    const { db } = await bootstrapDatabase(config)
    const newest = await new TransferRunRepository(db).lastStanding().finally(() => db.close())
    const undo = `\`crombolo site revert ${newest?.id === imported.runId ? '--last' : imported.runId}\``
    this.say(
      replace === 'replace-all'
        ? `\nDone. ${undo} puts the files and the pages it changed back; what was deleted is in the backup.`
        : `\nDone. ${undo} puts it back.`,
    )
    return {
      ...result,
      runId: imported.runId,
      backup: imported.backup.path ?? null,
      siteData: imported.siteData ?? null,
    }
  }

  /** Story 837: into a workspace here or at another site, replacing nothing, with the files it deletes. */
  async #intoWorkspace(
    file: string,
    hosted: HostedSite | undefined,
    flags: {
      deleteFiles: FileToDelete[]
      keepEdits: boolean
      workspace?: string
      editable?: boolean
      'to-main'?: boolean
      'allow-missing-media'?: boolean
    },
  ) {
    const answer = <C, B>(bundle: B, brings: C) => ({
      bundle,
      brings,
      leaving: {},
      restoring: {},
      takesDown: [] as TakenDown[],
      staysLive: [] as TakenDown[],
      rulesLeft: [] as RuleLeft[],
      filesRemoved: [] as string[],
      runId: null as string | null,
      backup: null as string | null,
      siteData: null,
    })
    if (hosted) {
      if (flags['allow-missing-media'])
        this.fail('usage', `--allow-missing-media can't be used with ${hosted.name}.`)
      const { result } = await applyToRemote(this, hosted, file, {
        resolve: [],
        'allow-missing-blobs': false,
        publish: false,
        'no-schema': false,
        'no-files': false,
        'replace-files': false,
        ...flags,
      })
      return {
        ...answer(result.bundle, result.counts),
        ...stagedResult(result),
        opened: result.opened,
        replaced: result.replaced,
        kept: result.kept,
        backToMain: result.backToMain,
        deletes: result.deletes,
      }
    }
    const config = await siteConfig()
    const dir = await ops.unpackBundle(file, config.siteDir)
    const stager = localStager(config, {
      workspace: flags.workspace,
      editable: flags.editable,
      toMain: flags['to-main'],
    })
    const imported = await orStagingRefused(async () =>
      ops.contentImport(config, {
        ...(await sharedServer(config, stager)),
        bundle: dir,
        expects: 'site',
        mayOpen: mayOpenHere,
        passphrase: await passphraseToOpen(dir, config),
        allowMissingBlobs: flags['allow-missing-media'],
        label: basename(file),
        deleteFiles: flags.deleteFiles,
        ...(flags.keepEdits ? { keepEdits: true } : {}),
        stage: stager.stage,
      }),
    ).finally(() => stager.close())
    for (const problem of imported.problems) this.warning(`  ${problem}`)
    if (imported.staged === undefined) {
      printTransferFindings(this, imported.check)
      this.fail(
        'refused',
        'import refused. Nothing was changed.',
        undefined,
        findingsOf(imported.check.outstanding),
      )
    }
    describeBundle(this, imported.bundle)
    sayCovered(this, imported.covered ?? [], false, imported.edits)
    sayDeletes(this, imported.deletes)
    sayStaged(this, {
      workspace: null,
      request: null,
      notes: imported.notes,
      ...imported.staged,
      edits: imported.edits,
    })
    return {
      ...answer(imported.bundle, imported.check.counts),
      ...stagedResult(imported.staged, imported.notes),
      ...keepingResult(imported.edits),
      deletes: imported.deletes ?? null,
    }
  }
}
