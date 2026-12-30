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
    'deploy a site directory to a hosted site: build, check, apply its structure, content and code, restart'
  static override description = [
    'Refuses a directory with changes git has not committed, so a hosted site only ever runs what the repository holds. Builds the site with its schema, views, styles and code, checks it there, applies it, then restarts it and waits for the new server to be healthy.',
    'Anything outstanding in the check stops it before anything is written. Off a terminal, --yes is needed to go on. A restart that fails leaves it serving as it was, and prints the `site revert` that undoes the apply.',
    'It does not install or wire bundles: `crombolo extension install <name> --wire`, a commit, then `crombolo site deploy`.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> site deploy --profile production',
    '<%= config.bin %> site deploy --yes --publish',
  ]
  static override args = {
    dir: Args.string({ description: 'the site directory; this one when left out' }),
  }
  static override flags = {
    accept: acceptFlag,
    ...hostedFlags,
    env: Flags.string({ summary: "the hosted site's environment", helpValue: '<id>' }),
    publish: Flags.boolean({ summary: 'publish what it applies' }),
    label: Flags.string({ summary: 'a label for the run', helpValue: '<text>' }),
    yes: Flags.boolean({ summary: "don't ask before applying" }),
    'no-restart': Flags.boolean({ summary: 'apply it and stop: `crombolo restart` makes it live' }),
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
  static override access = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      { name: 'runId', type: 'string', nullable: true },
      { name: 'remote', type: 'string' },
      { name: 'restarted', type: 'boolean' },
      { name: 'counts', type: 'object' },
    ],
    errors: ['usage', 'auth', 'refused', 'not_found', 'unavailable', 'confirmation_required'],
    outcomes: ['blocked'],
  } as const

  async run() {
    const { args, flags } = await this.parse(SiteDeploy)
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
      publish: flags.publish,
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
      return { runId: null, remote: to, restarted: false, counts: checked.result.counts }
    }
    if (!flags.yes)
      await confirm(`\nApply it to ${to}${flags['no-restart'] ? '' : ' and restart'}? [y/N] `, {
        bypass: '--yes',
      })

    this.say(`\nApplying…`)
    const applied = await applyToRemote(this, remote, dir, base, bytes)
    const runId = applied.result.runId
    if (flags['no-restart'] || !runId)
      return { runId, remote: to, restarted: false, counts: applied.result.counts }

    this.say(`\nRestarting ${to}…`)
    const restart = await restartRemote(this, remote)
    if (!restart.ok)
      throw new CliError(
        'unavailable',
        `${to} did not restart: ${restart.reason ?? 'its new server did not start'}. It is still serving as before the restart, with run ${runId} applied but its code not running.`,
        { hint: `\`crombolo site revert ${runId}${profileArg(remote)}\` undoes the apply.` },
      )
    this.say(`\nDeployed: run ${runId} is live on ${to}.`)
    return { runId, remote: to, restarted: true, counts: applied.result.counts }
  }
}
