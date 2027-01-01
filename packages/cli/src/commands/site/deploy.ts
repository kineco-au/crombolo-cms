import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { describeProvenance, signPath } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { chooseSite, hostedSite, profileArg } from '../../profiles/choose.ts'
import { acceptFlag } from '../../support/accept.ts'
import { gonePublish } from '../../support/gone-flags.ts'
import { importInto } from '../../support/import-staging.ts'
import { changeFlags } from '../../support/in-workspace.ts'
import { confirm } from '../../support/prompt.ts'
import { hostedFlags } from '../../support/remote.ts'
import { applyToRemote, packed } from '../../support/remote-apply.ts'
import { restartRemote } from '../../support/restart.ts'
import { signBuilt } from '../../support/signing.ts'
import { siteConfig } from '../../support/site.ts'
import { raiseVersionIfChanged } from '../../support/types.ts'

/** What git says is not committed under `dir`, or undefined when it is not a git checkout. */
function uncommitted(dir: string): string[] | undefined {
  if (!Bun.which('git'))
    throw new CliError('refused', 'git is not installed, so what is committed cannot be checked.', {
      hint: 'A deploy sends what the repository holds: run it where git is installed.',
    })
  const run = Bun.spawnSync(['git', 'status', '--porcelain', '--', '.'], {
    cwd: dir,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  if (run.exitCode !== 0) return undefined
  return run.stdout
    .toString()
    .split('\n')
    .filter((line) => line.trim() !== '')
}

/** A site directory, as committed, built and applied to a hosted site, which then restarts (story 241). */
export default class SiteDeploy extends BaseCommand {
  static override summary =
    'deploy a site directory to a hosted site: build, check, publish its content, types and code, restart'
  static override description = [
    'Refuses a directory with changes git has not committed, so a hosted site only ever runs what the repository holds. Builds the site with its schema, views, styles and code, checks it there, makes a change of it, publishes that, then restarts the site and waits for the new server to be healthy. `crombolo revert` takes the change back.',
    'With --workspace, or CROMBOLO_WORKSPACE, it goes into that workspace and stops: `crombolo workspace publish` publishes it, and nothing is restarted.',
    'Anything outstanding in the check stops it before anything is written. Where a workflow covers it, or it cannot be published, the change waits, nothing is live or restarted, and it exits with an error. Off a terminal, --yes is needed to go on. A restart that fails leaves the site serving as it was.',
    'It does not install or wire bundles: `crombolo extension install <name> --wire`, a commit, then `crombolo site deploy`.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> site deploy --profile production',
    '<%= config.bin %> site deploy --yes',
  ]
  static override args = {
    dir: Args.string({ description: 'the site directory; this one when left out' }),
  }
  static override flags = {
    accept: acceptFlag,
    ...hostedFlags,
    env: Flags.string({ summary: "the hosted site's environment", helpValue: '<id>' }),
    ...changeFlags,
    ...gonePublish({ says: 'A deploy publishes what it makes.', hint: 'Leave it out.' }),
    label: Flags.string({ summary: 'a label for the run', helpValue: '<text>' }),
    yes: Flags.boolean({ summary: "don't ask before publishing" }),
    'no-restart': Flags.boolean({
      summary: 'publish it and stop: `crombolo restart` starts its code',
    }),
    'public-log': Flags.boolean({
      summary:
        "sign from a private repository anyway: Sigstore's public log records its name, workflow, ref and commit",
    }),
    'sign-with': Flags.string({
      summary: "sign it with this user key, rather than the site's own",
      helpValue: '<key>',
    }),
    sign: Flags.boolean({
      summary:
        'sign it before sending, in GitHub Actions, for a remote that takes only signed bundles',
    }),
  }
  static override audit = { category: 'content', action: 'Deploy', entityType: 'Bundle' } as const
  static override workspaceUse = 'asks' as const
  static override access = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      {
        name: 'change',
        type: 'string',
        nullable: true,
        description: 'the id of the change it published, or that waits in a workspace',
      },
      {
        name: 'runId',
        type: 'string',
        nullable: true,
        description: 'the run that wrote what no change holds, for `site revert`',
      },
      { name: 'workspace', type: 'string', nullable: true },
      { name: 'remote', type: 'string' },
      { name: 'restarted', type: 'boolean' },
      {
        name: 'notStaged',
        type: 'array',
        items: { type: 'string' },
        description: 'the files of the site’s code it left out, by their path in the package',
      },
      {
        name: 'notes',
        type: 'array',
        items: { type: 'string' },
        description: 'why, and what else it says of the deploy',
      },
      { name: 'counts', type: 'object' },
      {
        name: 'findings',
        type: 'array',
        items: { type: 'object' },
        description: 'what its check found, each with its kind, code and message',
      },
      {
        name: 'problems',
        type: 'array',
        items: { type: 'string' },
        description: 'why the site can’t be taken as it is',
      },
    ],
    errors: ['usage', 'auth', 'refused', 'not_found', 'unavailable', 'confirmation_required'],
    outcomes: ['blocked'],
  } as const

  async run() {
    const { args, flags } = await this.parse(SiteDeploy)
    const into = importInto(flags, { command: this.id ?? '', argv: this.argv })
    this.workIn(into)
    const dir = resolve(args.dir ?? '.')
    const shown = relative(process.cwd(), dir) || '.'
    if (!existsSync(join(dir, 'schema')))
      throw new CliError('not_found', `${shown} has no schema/ directory, so it is not a site.`)
    const changes = uncommitted(dir)
    if (changes === undefined)
      throw new CliError('refused', `${shown} is not in a git repository.`, {
        hint: 'A deploy sends what is committed: commit the site, then deploy it.',
      })
    if (changes.length > 0)
      throw new CliError('refused', `${shown} has ${changes.length} change(s) not committed.`, {
        hint: 'Commit them, or set them aside, so the remote runs what the repository holds.',
        details: changes.slice(0, 20),
      })
    // The site itself, committed: a new version when its definitions changed under
    // this one (story 256), which is then a change to commit before deploying
    if (dir === resolve(process.cwd())) {
      const config = await siteConfig()
      const raised =
        resolve(config.schemaDir) === join(dir, 'schema')
          ? await raiseVersionIfChanged(this, config)
          : undefined
      if (raised)
        throw new CliError(
          'refused',
          `The definitions are now at ${raised.version}, not yet committed.`,
          {
            hint: 'Commit that, then deploy again.',
            ...(raised.servers.length > 0 ? { details: { servers: raised.servers } } : {}),
          },
        )
    }

    const remote = hostedSite(chooseSite(flags, { mayDefault: true }))
    const to = remote.name
    const base = {
      structure: true,
      deploys: true,
      ...(into.workspace === undefined ? {} : { workspace: into.workspace }),
      label: flags.label ?? 'deploy',
      resolve: [],
      'allow-missing-blobs': false,
      'no-schema': false,
      'no-files': false,
      'replace-files': true,
    }
    let bytes = await packed(dir, true)
    {
      // Signed with a key, so the remote can tell it came from a site it trusts (story 316).
      const work = await mkdtemp(join(tmpdir(), 'crombolo-deploy-'))
      try {
        const file = join(work, 'bundle.tgz')
        await writeFile(file, bytes)
        this.say(`  ${await signBuilt(file, flags['sign-with'])}`)
        bytes = new Uint8Array(await readFile(file))
      } finally {
        await rm(work, { recursive: true, force: true })
      }
    }
    if (flags.sign) {
      const work = await mkdtemp(join(tmpdir(), 'crombolo-deploy-'))
      try {
        const file = join(work, 'bundle.tgz')
        await writeFile(file, bytes)
        const signed = await signPath(file, { publicLog: flags['public-log'] })
        this.say(`  ${describeProvenance({ state: 'signed', source: signed.source })}`)
        bytes = new Uint8Array(await readFile(file))
      } finally {
        await rm(work, { recursive: true, force: true })
      }
    }
    this.say(`Checking ${shown} on ${to}…`)
    const checked = await applyToRemote(this, remote, dir, { ...base, 'dry-run': true }, bytes)
    if (checked.blocked) {
      this.outcome = 'blocked'
      this.changedNothing = true
      return {
        change: null,
        runId: null,
        workspace: null,
        remote: to,
        restarted: false,
        counts: checked.result.counts,
        findings: checked.result.findings,
        problems: checked.problems,
        notStaged: checked.result.notStaged,
        notes: checked.result.notes,
      }
    }
    if (!flags.yes)
      await confirm(
        into.workspace !== undefined
          ? `\nSend it to "${into.workspace}" on ${to}? [y/N] `
          : `\nPublish it on ${to}${flags['no-restart'] ? '' : ' and restart'}? [y/N] `,
        {
          bypass: '--yes',
        },
      )

    this.say(into.workspace !== undefined ? '\nSending…' : '\nPublishing…')
    const applied = await applyToRemote(this, remote, dir, base, bytes)
    const { result, published, unwritten, notInstalled, codeLeft } = applied
    const { counts, findings, runId, notStaged, notes } = result
    const said = {
      change: published,
      runId,
      workspace: null,
      remote: to,
      counts,
      findings,
      problems: applied.problems,
      notStaged,
      notes,
    }
    if (into.workspace !== undefined)
      return { ...said, workspace: result.workspace?.name ?? null, restarted: false }
    const waiting = result.change ?? result.workspace
    if (!published && waiting) {
      const id = result.change?.id ?? result.workspace?.key
      throw new CliError(
        'refused',
        result.request
          ? `It needs approval, so nothing is live on ${to} and it was not restarted. The change ${id} waits for ${result.request.workflows.join(', ')}.`
          : `It could not be published, so nothing is live on ${to} and it was not restarted. The change ${id} holds it.`,
        {
          hint: result.request
            ? `Once it is approved: \`crombolo changes publish ${id}${profileArg(remote)}\`, then \`crombolo restart${profileArg(remote)}\`.`
            : `\`crombolo changes ${id}${profileArg(remote)}\` shows it.`,
          ...(result.notSent ? { details: [result.notSent.message, ...result.notSent.items] } : {}),
        },
      )
    }
    if (unwritten.length > 0)
      throw new CliError(
        'refused',
        `${published ? `The change ${published} is live on ${to}` : `Nothing is live on ${to}`}, but what no change holds could not be written, so it was not restarted.`,
        { details: unwritten },
      )
    if (notInstalled)
      throw new CliError(
        'refused',
        `${published ? `The change ${published} is live on ${to}` : `Nothing is live on ${to}`}, but it was not restarted. ${notInstalled}`,
        published
          ? { hint: `\`crombolo revert ${published}${profileArg(remote)}\` takes it back.` }
          : {},
      )
    if (flags['no-restart']) return { ...said, restarted: false }

    this.say(`\nRestarting ${to}…`)
    const undo = published
      ? `\`crombolo revert ${published}${profileArg(remote)}\` takes it back.`
      : runId
        ? `\`crombolo site revert ${runId}${profileArg(remote)}\` takes it back.`
        : undefined
    const restart = await restartRemote(this, remote)
    if (!restart.ok)
      throw new CliError(
        'unavailable',
        `${to} did not restart: ${restart.reason ?? 'its new server did not start'}. It is still running the code it had.`,
        undo ? { hint: undo } : undefined,
      )
    const what = published ? `the change ${published}` : runId ? `run ${runId}` : 'nothing new'
    const without = codeLeft
      ? `, without ${codeLeft === 1 ? 'one file' : `${codeLeft} files`} of the site’s code`
      : ''
    this.say(`\nDeployed: ${what} is live on ${to}${without}.${undo ? ` ${undo}` : ''}`)
    return { ...said, restarted: true }
  }
}
