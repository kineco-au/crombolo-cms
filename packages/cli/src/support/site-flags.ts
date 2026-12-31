/**
 * The flags and fields the workspace commands share (story 386), apart from what
 * reaches a site, so a plugin's command can declare them loading nothing more.
 */
import { Args, Flags } from '@oclif/core'

export const siteFlags = {
  profile: Flags.string({
    summary: 'a hosted site, by its profile, rather than this folder’s',
    helpValue: '<name>',
  }),
  env: Flags.string({
    summary: 'the hosted site’s environment, named whenever --profile is',
    helpValue: '<id>',
  }),
  'include-private': Flags.boolean({
    summary: 'an administrator: read a workspace you are not in, a person’s own included',
  }),
}

/**
 * For a command that changes a definition here or on a hosted site (story 1256). Only the flag
 * names the site: CROMBOLO_PROFILE never moves a change that is otherwise made here.
 */
export const thereFlags = {
  profile: Flags.string({
    summary: 'on this hosted site alone, by its profile, and nothing here',
    helpValue: '<name>',
  }),
  env: Flags.string({ summary: 'the environment of the hosted site named', helpValue: '<id>' }),
}

export const workspaceArg = Args.string({
  required: true,
  description: 'the workspace, by its name or key, or main for what the site holds',
})

/** An argument the environment fills in where it is left out (story 1120). */
export const orEnvironment = (description: string) =>
  Object.assign(Args.string({ description: `${description}; CROMBOLO_WORKSPACE when left out` }), {
    fromEnvironment: true as const,
  })

/** The same, for a command that names a workspace and nothing else. */
export const workspaceOrEnvironmentArg = orEnvironment(
  'the workspace, by its name or key, or main for what the site holds',
)

/** The `where` every command's JSON carries. */
export const whereField = { name: 'where', type: 'string' } as const

/** What can't be opened with the site's secret key (story 1267). */
export const unopenedField = {
  name: 'unopened',
  type: 'array' as const,
  description: "what can't be opened with the site's secret key, and what a person does about it",
  items: {
    type: 'object' as const,
    fields: [
      { name: 'kind', type: 'string' as const },
      { name: 'name', type: 'string' as const },
      { name: 'mend', type: 'string' as const },
    ],
  },
}
