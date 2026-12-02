import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  addProfile,
  expandHome,
  HOST,
  isFolder,
  PROFILE_NAME,
  type Profile,
  profilesFile,
  readProfiles,
} from '../../profiles/profiles-file.ts'
import { type Discovery, discover, RemoteAnswersAs } from '../../remote/client.ts'
import { confirm, interactive } from '../../support/prompt.ts'
import { answersAsRefusal } from '../../support/remote.ts'

const described = (profile: Profile) =>
  isFolder(profile)
    ? profile.path
    : `${profile.url}${profile.environment ? ` (env ${profile.environment})` : ''}${profile.answersAs ? ` (answers as ${profile.answersAs})` : ''}`

export default class ProfileAdd extends BaseCommand {
  static override summary =
    'name a site, hosted or in a folder here, for --profile to choose: kept in ~/.crombolo/profiles'
  static override description = [
    'A hosted site by its address, checked to answer as a crombolo site, on that address alone: one that answers as another host is confirmed once, or named with --answers-as, and only that host is taken from then on; a site folder with --path, checked to hold one. Addresses and folders only: sign-ins are kept in your keychain.',
    'Adding the same profile again changes nothing; a different one under a name already taken needs --force. The rest of the file is left as it was, comments included. CROMBOLO_PROFILES_FILE keeps it somewhere else.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> profile add riverside https://riverside.example',
    '<%= config.bin %> profile add riverside-copy --path ~/dev/riverside-copy',
  ]
  static override args = {
    name: Args.string({
      required: true,
      description: 'a name for it: lower case letters, digits and dashes',
    }),
    url: Args.string({ description: "a hosted site's address" }),
  }
  static override flags = {
    path: Flags.string({
      summary: 'a site folder on this machine, instead of an address',
      helpValue: '<dir>',
    }),
    env: Flags.string({ summary: 'gone: each command names its environment', hidden: true }),
    'answers-as': Flags.string({
      summary: 'the other host this address answers as, which you have checked is this site',
      helpValue: '<host>',
    }),
    force: Flags.boolean({ summary: 'replace a profile of the same name' }),
  }
  static override access = 'none' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'name', type: 'string' },
      { name: 'url', type: 'string', nullable: true },
      { name: 'path', type: 'string', nullable: true },
      { name: 'site', type: 'string', nullable: true },
      { name: 'changed', type: 'boolean' },
      {
        name: 'environments',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'id', type: 'string' },
            { name: 'protected', type: 'boolean' },
          ],
        },
      },
    ],
    errors: ['usage', 'conflict', 'unavailable', 'not_found'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ProfileAdd)
    if ((args.url === undefined) === (flags.path === undefined))
      this.fail(
        'usage',
        'A profile is a hosted site or a site folder: give its address, or --path, and not both.',
      )
    if (
      flags['answers-as'] !== undefined &&
      (flags.path !== undefined || !HOST.test(flags['answers-as']))
    )
      this.fail(
        'usage',
        flags.path !== undefined
          ? '--answers-as is for a hosted site, not a site folder.'
          : `"${flags['answers-as']}" is not a host: give its name alone, such as www.example.com.`,
      )
    if (flags.env !== undefined)
      this.fail(
        'usage',
        'A profile names a site, and each command its environment: leave out --env here, and pass it to the commands that go there.',
      )
    if (!PROFILE_NAME.test(args.name))
      this.fail(
        'usage',
        `"${args.name}" is not a profile name: lower case letters, digits and dashes, starting with a letter.`,
      )
    const file = profilesFile()
    const profile: Profile =
      flags.path !== undefined
        ? {
            name: args.name,
            path: flags.path.startsWith('~') ? flags.path : resolve(flags.path),
          }
        : {
            name: args.name,
            url: new URL(args.url as string).origin,
            ...(flags['answers-as'] ? { answersAs: flags['answers-as'] } : {}),
          }
    const existing = readProfiles(file).find((p) => p.name === args.name)
    const same = existing !== undefined && described(existing) === described(profile)
    if (existing && !same && !flags.force)
      this.fail(
        'conflict',
        `There is already a profile "${args.name}": ${described(existing)}.`,
        'Pass --force to replace it, or choose another name.',
      )

    let site: string | null = null
    let confirmed = false
    let environments: { id: string; protected: boolean }[] = []
    if (isFolder(profile)) {
      const dir = expandHome(profile.path)
      if (!existsSync(join(dir, 'crombolo.config.ts')))
        this.fail('not_found', `${dir} holds no site.`, 'A site folder has a crombolo.config.ts.')
    } else {
      let discovery: Discovery
      try {
        discovery = await discover(profile.url, fetch, profile.answersAs)
      } catch (error) {
        if (!(error instanceof RemoteAnswersAs) || profile.answersAs) throw error
        // Story 484: another host is a person's to confirm, here or with --answers-as.
        if (!interactive())
          throw answersAsRefusal(
            { name: profile.name, url: profile.url, profile: true },
            error.host,
          )
        await confirm(
          `${new URL(profile.url).host} answers as ${error.host}, which is another host. Your sign-in for this site would be sent there. Is ${error.host} this site? [y/N]`,
          { bypass: `--answers-as ${error.host}`, declined: 'No profile was added.' },
        )
        profile.answersAs = error.host
        confirmed = true
        discovery = await discover(profile.url, fetch, error.host)
      }
      site = discovery.name
      environments = discovery.environments.map((env) => ({
        id: env.id,
        protected: env.protected === true,
      }))
    }
    if (!same || confirmed) addProfile(profile, file)
    this.say(
      `  ${same && !confirmed ? 'exists ' : 'added  '}  ${args.name}  ${site ? `${site} (${described(profile)})` : described(profile)}`,
    )
    for (const env of environments)
      this.say(`  env      ${env.id}${env.protected ? '  protected' : ''}`)
    if (!isFolder(profile)) this.say(`\n\`crombolo login --profile ${args.name}\` signs in.`)
    return {
      name: args.name,
      url: isFolder(profile) ? null : profile.url,
      path: isFolder(profile) ? profile.path : null,
      site,
      changed: !same || confirmed,
      environments,
    }
  }
}
