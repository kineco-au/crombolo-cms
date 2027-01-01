import { basename } from 'node:path'
import type { ContentImportResult, FilesDeleted, FileToDelete, LeftHere } from '@crombolo/server'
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
  findingsOf,
  here,
  printTransferFindings,
  sayHeldChanges,
  sayLeft,
  sayRulesLeft,
  sayTakesDown,
} from '../../support/describe.ts'
import { backupTaken } from '../../support/flags.ts'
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
  stagedFields,
  stagedResult,
} from '../../support/import-staging.ts'
import { passphraseForPeople, passphraseToOpen } from '../../support/prompt.ts'
import { profileFlags } from '../../support/remote.ts'
import { applyToRemote } from '../../support/remote-apply.ts'
import { siteConfig } from '../../support/site.ts'

/** A whole-site file staged to replace this site (story 105); it always says first what it would replace. */
export default class SiteImport extends BaseCommand {
  static override summary =
    'bring a whole-site package into a workspace, to replace this site once it is published; says what first'
  static override description = [
    "Makes nothing without a mode. With --replace, what the site has and the file lacks goes to the recycle bin when it is published. This site's members and users aren't touched: they move with `members import` and `users import`.",
    'It goes into the workspace --workspace or CROMBOLO_WORKSPACE names, or with none makes a change with no workspace. Nothing on the site changes until that is published, with the line it ends with.',
    'With --workspace and --delete-file or --keep-edits it replaces nothing: only the files named are deleted there. That alone can go to another site, with --profile.',
    "Domains, the secret key and settings always stay. The site's own data in the file is not brought: `start --from` makes a site with it.",
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> site import site.tgz',
    '<%= config.bin %> site import site.tgz --replace',
    '<%= config.bin %> site import site.tgz --replace --workspace "New site" --new',
    '<%= config.bin %> site import site.tgz --workspace "Deploy" --delete-file components/routes/old.ts',
    '<%= config.bin %> site import site.tgz --workspace "Deploy" --new --keep-edits',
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
      summary: 'replace this site once published: what it loses is recycled',
    }),
    'replace-all': Flags.boolean({ summary: 'the same as --replace' }),
    yes: Flags.boolean({ summary: 'nothing is asked any more', hidden: true }),
    'allow-missing-media': Flags.boolean({
      summary: 'import media items whose files the file does not carry',
    }),
    'backup-taken': { ...backupTaken, hidden: true },
    ...goneFlags('publish'),
    ...importWorkspaceFlags,
    'delete-file': deleteFileFlag,
    'keep-edits': keepEditsFlag,
    ...profileFlags,
  }
  static override audit = { category: 'content', action: 'Import', entityType: 'Bundle' } as const
  static override workspaceUse = 'asks' as const
  static override access = 'site' as const
  static override section = 'settings' as const
  static override adminOnly = true
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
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
      {
        name: 'left',
        type: 'array',
        items: { type: 'object' },
        description:
          'the member types, user groups and workflows left as they are, which the file has otherwise',
      },
      { name: 'filesRemoved', type: 'array', items: { type: 'string' } },
      ...stagedFields,
      ...keepingFields,
      deletesField,
    ],
    errors: ['usage', 'refused', 'auth', 'not_found', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(SiteImport)
    if (args.file === 'umbraco')
      this.fail(
        'usage',
        'The Umbraco importer has left the CMS.',
        'Older releases keep `crombolo import umbraco`.',
      )
    const into = importInto(flags, { command: this.id ?? '', argv: this.argv })
    this.workIn(into)
    flags.workspace = into.workspace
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
    const replaces = flags.replace || flags['replace-all']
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
      replace: 'replace',
      mayOpen: mayOpenHere,
      allowMissingBlobs,
    })
    describeBundle(this, check.bundle)
    sayHeldChanges(this, check.bundle)
    const c = check.check.counts
    this.say(`  brings   ${c.create} new, ${c.update} changed, ${c.unchanged} unchanged`)
    if (Object.keys(summary.leaving).length > 0)
      this.say(`  recycled ${counted(summary.leaving)} not in the file`)
    const restoring = summary.restoring ?? {}
    if (Object.keys(restoring).length > 0)
      this.say(`  restores ${counted(restoring)} from the recycle bin`)
    sayTakesDown(this, summary)
    sayRulesLeft(this, summary)
    sayLeft(this, check.left)
    const schema = summary.schema
    if (schema?.refused) this.say(`  schema   not applied: ${schema.refused}`)
    else if (schema && (schema.from !== schema.to || schema.retiredTypes.length > 0))
      this.say(
        `  schema   ${schema.from === schema.to ? `stays at ${schema.to}` : `goes from ${schema.from} to ${schema.to}`}${schema.retiredTypes.length > 0 ? `, retiring ${schema.retiredTypes.join(', ')}` : ''}`,
      )
    if (summary.filesRemoved.length > 0) {
      this.say(`  removes  ${summary.filesRemoved.length} file(s) not in the file:`)
      for (const path of summary.filesRemoved.slice(0, 20)) this.say(`    ${here(path)}`)
      if (summary.filesRemoved.length > 20)
        this.say(`    … and ${summary.filesRemoved.length - 20} more`)
    }
    this.say("  keeps    members, users, domains, the secret key and this environment's settings")
    for (const problem of check.problems) this.warning(`  ${problem}`)
    sayCovered(this, check.covered)
    const result = {
      bundle: check.bundle,
      brings: c,
      leaving: summary.leaving,
      restoring,
      takesDown: summary.takesDown,
      staysLive: summary.staysLive ?? [],
      rulesLeft: summary.rulesLeft,
      left: check.left ?? [],
      filesRemoved: summary.filesRemoved.map(here),
      ...stagedResult(null),
      ...keepingResult(null),
      deletes: null as FilesDeleted | null,
    }

    if (!replaces)
      this.fail(
        'usage',
        'Nothing was made: a mode says how to replace this site.',
        'Pass --replace: what it loses goes to the recycle bin once it is published.',
      )

    const stager = localStager(config, { workspace: flags.workspace, editable: flags.editable })
    const imported = await orStagingRefused(() =>
      ops.contentImport(config, {
        bundle: dir,
        passphrase,
        replace: 'replace',
        allowMissingBlobs,
        mayOpen: mayOpenHere,
        aside: true,
        label: basename(args.file),
        ...(keepEdits ? { keepEdits } : {}),
        stage: stager.stage,
      }),
    ).finally(() => stager.close())
    return { ...result, ...this.#staged(imported) }
  }

  /** Where the import went, or why it was refused. */
  #staged(imported: ContentImportResult) {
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
    const staged = {
      workspace: null,
      request: null,
      notes: imported.notes,
      notStaged: imported.notStaged,
      ...imported.staged,
    }
    sayDeletes(this, imported.deletes)
    sayStaged(this, { ...staged, edits: imported.edits })
    return {
      ...stagedResult(imported.staged, imported.notes, imported.notStaged),
      ...keepingResult(imported.edits),
      deletes: imported.deletes ?? null,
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
      left: [] as LeftHere[],
      filesRemoved: [] as string[],
    })
    if (hosted) {
      if (flags['allow-missing-media'])
        this.fail('usage', `--allow-missing-media can't be used with ${hosted.name}.`)
      const { result } = await applyToRemote(this, hosted, file, {
        resolve: [],
        'allow-missing-blobs': false,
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
    const stager = localStager(config, { workspace: flags.workspace, editable: flags.editable })
    const passphrase = await passphraseToOpen(dir, config)
    const imported = await orStagingRefused(() =>
      ops.contentImport(config, {
        bundle: dir,
        expects: 'site',
        mayOpen: mayOpenHere,
        passphrase,
        allowMissingBlobs: flags['allow-missing-media'],
        aside: true,
        label: basename(file),
        deleteFiles: flags.deleteFiles,
        ...(flags.keepEdits ? { keepEdits: true } : {}),
        stage: stager.stage,
      }),
    ).finally(() => stager.close())
    describeBundle(this, imported.bundle)
    sayCovered(this, imported.covered ?? [], imported.edits)
    return {
      ...answer(imported.bundle, imported.check.counts),
      ...this.#staged(imported),
    }
  }
}
