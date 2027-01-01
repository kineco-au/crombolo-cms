import { recordInLedger, type TransferRun, TransferRunRepository } from '@crombolo/data'
import { backupBefore, bootstrapDatabase } from '@crombolo/server'
import {
  isRevertResolution,
  REVERT_RESOLUTIONS,
  type RevertResolution,
  revertResolutionsFor,
} from '@crombolo/transfer'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import * as ops from '../../operations/commands.ts'
import { hostedOrHere } from '../../profiles/choose.ts'
import { acceptFlag } from '../../support/accept.ts'
import { here } from '../../support/describe.ts'
import { backupTaken, many } from '../../support/flags.ts'
import { connectSite, needEnvironment, profileFlags } from '../../support/remote.ts'
import { siteConfig } from '../../support/site.ts'

export default class SiteRevert extends BaseCommand {
  static override summary = 'put an import back, restoring what the site served'
  static override description = [
    'Values and published state are restored; nodes the run created are unpublished and recycled.',
    'A revert is itself a run, so it can be reverted in turn.',
    'One that was cut short is finished when the site next starts, or by running it again.',
  ].join('\n\n')
  static override args = {
    run: Args.string({
      description: 'the run id: `crombolo site runs` lists them',
    }),
  }
  static override flags = {
    accept: acceptFlag,
    last: Flags.boolean({ summary: 'revert the newest import not yet reverted' }),
    resolve: many(
      `answer a finding, by its item’s key or its file’s path: <key>=${REVERT_RESOLUTIONS.join('|')}`,
      '<answer>',
    ),
    'resolve-all': Flags.string({
      summary: 'answer every finding the same way',
      options: [...REVERT_RESOLUTIONS],
    }),
    force: Flags.boolean({ summary: 'revert over changes made since the run' }),
    'backup-taken': backupTaken,
    ...profileFlags,
  }
  static override audit = { category: 'content', action: 'Revert', entityType: 'Document' } as const
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'runId', type: 'string', nullable: true },
      { name: 'reverted', type: 'string', nullable: true },
      { name: 'restored', type: 'array', items: { type: 'string' } },
      { name: 'recycled', type: 'array', items: { type: 'string' } },
      {
        name: 'asDrafts',
        type: 'array',
        items: { type: 'string' },
        description: 'the pages back as drafts, as who could see them can’t be put back',
      },
      {
        name: 'rulesLeft',
        type: 'array',
        items: { type: 'string' },
        description: 'the pages and media whose access was changed since, and stays as it is',
      },
      {
        name: 'placesLeft',
        type: 'array',
        items: { type: 'string' },
        description: 'what stays where it is, as what it was in is gone, and why',
      },
      { name: 'files', type: 'object' },
      { name: 'backup', type: 'string', nullable: true },
      {
        name: 'finished',
        type: 'boolean',
        description: 'whether this finished a revert that had been cut short',
      },
    ],
    errors: ['usage', 'refused', 'not_found'],
  } as const

  async run() {
    const { args, flags } = await this.parse(SiteRevert)
    if (args.run && flags.last) this.fail('usage', 'Name a run or pass --last, not both.')
    if (!args.run && !flags.last)
      this.fail(
        'usage',
        'Which run? Name one, or pass --last for the newest.',
        '`crombolo site runs` lists them. Pass --help to see what it takes.',
      )
    const resolutions: Record<string, RevertResolution> = {}
    for (const pair of flags.resolve) {
      const eq = pair.lastIndexOf('=')
      const choice = eq >= 0 ? pair.slice(eq + 1) : ''
      if (eq < 0 || !isRevertResolution(choice))
        this.fail('usage', `--resolve wants <key>=${REVERT_RESOLUTIONS.join('|')}, not "${pair}".`)
      resolutions[pair.slice(0, eq)] = choice
    }
    const resolveAll = flags['resolve-all'] as RevertResolution | undefined
    const remote = hostedOrHere(flags)
    if (remote) {
      const { site, client, discovery, environment } = await connectSite(remote)
      const env = needEnvironment(environment, discovery)
      let runId = args.run as string
      if (flags.last) {
        const { items } = await client.json<{
          items: Array<{ id: string; direction: string; status: string }>
        }>(`environments/${env}/runs?limit=100&offset=0`)
        const last = items.find((run) => run.direction === 'import' && run.status === 'applied')
        if (!last) return this.nothingToRevert()
        runId = last.id
        this.say(`Reverting run ${runId}.`)
      }
      this.auditKey = runId
      const result = await client.post<{
        runId: string
        reverted: string
        restored: string[]
        recycled: string[]
        /** Absent on a site from before 0.116.0. */
        asDrafts?: string[]
        /** Absent on a site from before 0.117.0. */
        rulesLeft?: string[]
        placesLeft?: string[]
        finished?: boolean
        files: Record<string, unknown>
      }>(`environments/${env}/runs/${runId}/revert`, {
        force: flags.force,
        resolutions,
        ...(resolveAll ? { resolveAll } : {}),
      })
      for (const key of result.restored) this.say(`  restored ${key}`)
      for (const key of result.recycled) this.say(`  recycled ${key}  (created by that run)`)
      this.#kept(result.files)
      this.#left(result)
      this.say(
        result.finished
          ? `\nFinished the revert of ${runId} on ${site.name}, which was cut short. It is run ${result.runId}.`
          : `\nReverted ${runId} on ${site.name} as run ${result.runId}.`,
      )
      return {
        ...result,
        asDrafts: result.asDrafts ?? [],
        rulesLeft: result.rulesLeft ?? [],
        placesLeft: result.placesLeft ?? [],
        finished: result.finished === true,
        backup: null,
      }
    }
    const config = await siteConfig()
    let runId = args.run as string
    {
      // An extension's content is put back by uninstalling it (story 306).
      const { db } = await bootstrapDatabase(config)
      const repository = new TransferRunRepository(db)
      let finished: ops.FinishedRevert[] = []
      let run: TransferRun | undefined
      try {
        finished = await ops.finishReverts(db, config)
        run = await (flags.last ? repository.lastStanding() : repository.byId(runId))
      } finally {
        await db.close()
      }
      for (const { run, of, files } of finished) {
        this.say(`Finished the revert of ${of}, which was cut short. It is run ${run}.`)
        this.#kept(files)
      }
      // The newest one still standing is then another import, which nobody asked to undo.
      const same = flags.last ? finished.at(-1) : finished.find(({ of }) => of === runId)
      if (same) {
        this.auditKey = same.of
        return {
          ...this.nothing(),
          runId: same.run,
          reverted: same.of,
          files: this.#files(same.files),
          finished: true,
        }
      }
      if (flags.last) {
        if (!run) return this.nothingToRevert()
        runId = run.id
        this.say(`Reverting run ${runId}${run.bundleLabel ? ` (${run.bundleLabel})` : ''}.`)
      }
      this.auditKey = runId
      if (run?.changeKind === 'members' || run?.changeKind === 'users')
        this.fail(
          'refused',
          `${runId} imported a ${run.changeKind} file, which is undone on its own.`,
          `\`crombolo ${run.changeKind} revert ${runId}\``,
        )
      if (run?.bundleType === 'extension')
        this.fail(
          'refused',
          `${runId} brought ${run.packageName ?? 'an extension'}'s content, which is put back by uninstalling it.`,
          `\`crombolo extension uninstall ${run.packageName ?? '<name>'} --drop-content\``,
        )
    }
    const backup = await backupBefore(config, {
      reason: 'content-revert',
      backupTaken: flags['backup-taken'],
    })
    if (backup.path) this.progress(`  backup   ${backup.path}`)

    const { db } = await bootstrapDatabase(config)
    try {
      const started = performance.now()
      const answer = { resolutions, resolveAll }
      const result = await ops.revertImport(
        db,
        config,
        runId,
        {
          ...answer,
          force: flags.force,
          nodeId: config.nodeId,
          backOfficePath: config.backOfficePath,
          mayOpen: 'everyone',
        },
        answer,
      )
      const { files } = result

      if (!result.runId || !files)
        this.fail(
          'refused',
          'revert refused. Nothing was changed.',
          'Answer the findings with --resolve, or pass --force.',
          result.check.findings.map((f) => ({
            kind: f.kind,
            code: f.code,
            message: f.message,
            answers: revertResolutionsFor(f.code),
          })),
        )

      // The files an install replaced come back from the run's own copies, not
      // from git: these files are editable in the backoffice, so a site need not
      // be a checkout at all.
      for (const file of files.restored) this.say(`  restored ${here(file)}`)
      for (const key of files.media ?? []) this.say(`  restored media/${key}`)
      for (const file of files.removed) this.say(`  removed  ${here(file)}  (created by that run)`)
      if (files.schema) this.say(`  schema   ${files.schema}`)
      if (files.dictionary) this.say('  restored the dictionary')
      this.#kept(files)

      for (const key of result.restored) this.say(`  restored ${key}`)
      for (const key of result.recycled) this.say(`  recycled ${key}  (created by that run)`)
      for (const entry of result.check.plan.filter((p) => p.action === 'skip'))
        this.say(`  left     ${entry.name}`)
      this.#left(result)
      await recordInLedger(db, {
        name: `site revert ${runId}`,
        kind: 'revert',
        durationMs: Math.round(performance.now() - started),
        appliedBy: config.nodeId,
        note: `run ${result.runId}`,
      })
      this.say(
        `\nReverted ${runId} as run ${result.runId}. ` +
          `\`crombolo site revert ${result.runId}\` would put it back again.`,
      )
      return {
        runId: result.runId,
        reverted: runId,
        restored: result.restored,
        recycled: result.recycled,
        asDrafts: result.asDrafts,
        rulesLeft: result.rulesLeft,
        placesLeft: result.placesLeft,
        files: this.#files(files),
        finished: false,
        backup: backup.path ?? null,
      }
    } finally {
      await db.close()
    }
  }

  #files(files: ops.RevertedSections) {
    return {
      restored: files.restored.map(here),
      removed: files.removed.map(here),
      schema: files.schema ?? null,
      dictionary: Boolean(files.dictionary),
      wordsKept: files.wordsKept ?? [],
      mediaKept: files.mediaKept ?? [],
      filesKept: files.filesKept ?? [],
      typesKept: files.typesKept ?? null,
      filesMissing: files.filesMissing ?? null,
    }
  }

  /** What was changed since, or was told to stay. */
  #kept({
    wordsKept = [],
    mediaKept = [],
    filesKept = [],
    typesKept,
    filesMissing,
  }: {
    wordsKept?: string[]
    mediaKept?: string[]
    filesKept?: string[]
    typesKept?: string
    filesMissing?: string
  }) {
    for (const name of wordsKept) this.say(`  left     "${name}" in the dictionary`)
    for (const key of mediaKept) this.say(`  left     media/${key}`)
    for (const path of filesKept) this.say(`  left     ${path}`)
    if (typesKept) this.say(`  ${typesKept}`)
    if (filesMissing) this.say(`  ${filesMissing}`)
  }

  #left({
    asDrafts = [],
    rulesLeft = [],
    placesLeft = [],
  }: {
    asDrafts?: string[]
    rulesLeft?: string[]
    placesLeft?: string[]
  }) {
    for (const name of asDrafts)
      this.say(`  "${name}": back as a draft, as who could see it can’t be put back`)
    for (const name of rulesLeft)
      this.say(`  "${name}": who may see it was changed since, and stays as it is`)
    for (const says of placesLeft) this.say(`  ${says}`)
  }

  private nothingToRevert() {
    this.say('Nothing to revert.')
    return this.nothing()
  }

  private nothing() {
    return {
      runId: null,
      reverted: null,
      restored: [],
      recycled: [],
      asDrafts: [],
      rulesLeft: [],
      placesLeft: [],
      files: {},
      finished: false,
      backup: null,
    }
  }
}
