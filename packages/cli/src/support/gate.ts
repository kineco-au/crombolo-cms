/**
 * The sign-in a command needs before it runs (story 350): none for a `none`
 * command, the site's `cliAccess` for a `site` one, and always for a `person`
 * one. A signed-in person is checked against the section and the administrator
 * rule the command declares, as the back office checks its screen, and the
 * command acts as them. Refused before anything is opened for writing.
 */

import type { Principal } from '@crombolo/api-management/domain'
import { hasSection } from '@crombolo/api-management/domain'
import { CLI_TOKEN_REFUSALS } from '@crombolo/auth'
import { type AppAlias, normaliseUuid } from '@crombolo/core'
import { setProcessAuditContext } from '@crombolo/data'
import { setting } from '@crombolo/server/settings'
import type { BaseCommand } from '../base.ts'
import { CliError } from '../errors.ts'
import { chooseSite, type ProfileFlagValues, siteFolder } from '../profiles/choose.ts'
import { actAs } from './acting.ts'
import { readSiteSignIn, resolveSiteSignIn, resolveSiteToken } from './local-sign-in.ts'
import { hostedFlags } from './remote.ts'
import { cwd, restoreSays, siteConfigAt } from './site.ts'
import { thereFlags } from './site-flags.ts'

type CommandClass = typeof BaseCommand

const UNKNOWN = { refused: 'unknown' } as const

/**
 * The site folders a command acts on: this one, or the one a folder profile
 * names. None when it acts on a hosted site, or only ever does.
 */
export async function sitesFor(
  command: CommandClass,
  flags: () => Promise<ProfileFlagValues>,
): Promise<string[]> {
  const declared = command.flags as Record<string, unknown> | undefined
  if (!declared || !('profile' in declared)) return [cwd()]
  if (declared.profile === hostedFlags.profile) return []
  // A site that cannot be chosen, or flags that do not parse, are the command's to
  // refuse in its own words: it chooses the same way before it does anything.
  try {
    const given = await flags()
    if (declared.profile === thereFlags.profile && given.profile === undefined) return [cwd()]
    const site = chooseSite(given, { mayDefault: false })
    if (site?.kind === 'hosted') return []
    return [site ? siteFolder(site) : cwd()]
  } catch {
    return []
  }
}

export const namedCommand = (command: CommandClass, id: string | undefined) =>
  `\`crombolo ${(id ?? command.id ?? '').replaceAll(':', ' ')}\``

/** Refused for want of a section: said here, and of a hosted site that says the same. */
export const needsSection = (what: string, sections: readonly AppAlias[]) =>
  new CliError(
    'refused',
    `${what} needs the ${sections.map((section) => SECTIONS[section]).join(' or ')} section, which your groups don't give you.`,
  )

const SECTIONS: Record<AppAlias, string> = {
  site: 'Site',
  pages: 'Pages',
  code: 'Code',
  media: 'Media',
  settings: 'Settings',
  users: 'Users',
  members: 'Members',
  translation: 'Translation',
  library: 'Library',
  insights: 'Insights',
  releases: 'Releases',
  tables: 'Custom tables',
}

/**
 * Checks each site's sign-in for the command, and has it act as the person found. `access` is what
 * it needs, where what it was asked needs more than it declares.
 */
export async function gate(
  command: BaseCommand,
  dirs: readonly string[],
  access = (command.constructor as CommandClass).access ?? 'site',
): Promise<void> {
  const declared = command.constructor as CommandClass
  if (access === 'none') return
  const what = namedCommand(declared, command.id)
  const token = setting('CROMBOLO_TOKEN')?.trim() || undefined
  for (const dir of dirs) {
    const { partlyRestored } = declared
    const config = await siteConfigAt(dir, { partlyRestored })
    // Checked without writing, and without what a half-restored database can't say (story 1230).
    const restoring = partlyRestored ? await restoreSays(config) : undefined
    if (token) {
      const found = await (restoring
        ? resolveSiteToken(config, token, { readOnly: true }).catch(() => UNKNOWN)
        : resolveSiteToken(config, token))
      if ('refused' in found)
        throw new CliError('auth', `CROMBOLO_TOKEN: ${CLI_TOKEN_REFUSALS[found.refused]}`, {
          hint:
            restoring ?? 'Make a new token with `crombolo tokens new`, or unset CROMBOLO_TOKEN.',
        })
      check(declared, what, found.person)
      actAs(found.person)
      const userKey = normaliseUuid(found.person.id)
      setProcessAuditContext(
        found.agent !== undefined
          ? { agent: { userKey, name: found.agent } }
          : { token: { userKey, name: found.person.viaToken?.name ?? '' } },
      )
      continue
    }
    const stored = await readSiteSignIn(config)
    if (!stored) {
      if (access === 'site' && config.cliAccess === 'open') continue
      throw new CliError(
        'auth',
        access === 'person'
          ? `${what} acts as a person, so it needs you signed in to this site.`
          : `This site needs you signed in to run ${what}.`,
        { hint: restoring ?? 'Sign in with `crombolo login` while the site is running.' },
      )
    }
    const resolved = await (restoring
      ? resolveSiteSignIn(config, stored, { readOnly: true }).catch(() => 'ended' as const)
      : resolveSiteSignIn(config, stored))
    if (restoring && resolved === 'ended' && access === 'site' && config.cliAccess === 'open')
      continue
    if (resolved === 'ended')
      throw new CliError('auth', 'Your sign-in to this site has ended.', {
        hint:
          restoring ??
          'Sign in again with `crombolo login` while the site is running, or sign out with `crombolo logout`.',
      })
    check(declared, what, resolved.person)
    actAs(resolved.person)
    // Story 643: a call `crombolo mcp` made for an agent, which named itself.
    const agent = process.env.CROMBOLO_MCP_AGENT?.trim()
    if (agent)
      setProcessAuditContext({ agent: { userKey: normaliseUuid(resolved.person.id), name: agent } })
  }
}

/** The section and administrator rules the command declares, for the person found. */
function check(declared: CommandClass, what: string, person: Principal): void {
  if (declared.adminOnly && !person.isAdmin)
    throw new CliError('refused', `${what} is for administrators.`)
  const sections = declared.section === undefined ? [] : [declared.section].flat()
  if (sections.length > 0 && !sections.some((section) => hasSection(person, section)))
    throw needsSection(what, sections)
}
