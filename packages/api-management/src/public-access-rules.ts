/**
 * The public access dialog's two rules, for every caller that writes one: a
 * rule names member groups or members, never both and at least one, and has
 * both a sign-in page and a no-access page.
 */

export type PublicAccessRuleBreak = 'no-login-page' | 'no-error-page' | 'no-one' | 'ambiguous'

export function publicAccessRuleBreak(input: {
  loginDocumentKey: string | null | undefined
  errorDocumentKey: string | null | undefined
  memberGroupNames: readonly string[]
  memberUserNames: readonly string[]
}): PublicAccessRuleBreak | undefined {
  if (!input.loginDocumentKey) return 'no-login-page'
  if (!input.errorDocumentKey) return 'no-error-page'
  if (input.memberGroupNames.length === 0 && input.memberUserNames.length === 0) return 'no-one'
  if (input.memberGroupNames.length > 0 && input.memberUserNames.length > 0) return 'ambiguous'
  return undefined
}

/** The member groups and members a rule names that don't exist, in words; undefined when all do. Pure. */
export function absentFromRule(absent: {
  groups: readonly string[]
  members: readonly string[]
}): string | undefined {
  const said = (one: string, names: readonly string[]) => {
    const quoted = names.map((name) => `"${name}"`)
    if (quoted.length <= 1) return quoted.map((name) => `There is no ${one} ${name}.`)
    return [`There are no ${one}s ${quoted.slice(0, -1).join(', ')} and ${quoted.at(-1)}.`]
  }
  const words = [...said('member group', absent.groups), ...said('member', absent.members)]
  return words.length > 0 ? words.join(' ') : undefined
}
