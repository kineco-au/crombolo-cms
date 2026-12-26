/** What the `remote trust` commands share: a rule as the remote shows it, and the words for it. */
import { currentVerb, RENAMED_TRUST_WORDS } from '@crombolo/core'

export interface TrustRuleView {
  key: string
  name: string
  issuer: string
  repository: string
  refKind: 'branch' | 'tag' | 'environment'
  refValue: string
  permissions: string[]
  /** Story 655: the user groups it acts as, by alias; absent from a site before 0.105.0. */
  groups?: string[]
  /** Story 853: which of those hold what is for trusted people only; absent from a site before 0.114.0. */
  trusted?: Array<{ group: string; areas: string[] }>
  disabled: boolean
  createdBy: string | null
  createDate: string
  lastUsedDate: string | null
}

/** The verbs as the CLI names them, and the remote's own. */
export const MAY: Record<string, string> = {
  pull: 'Crombolo.Remote.Pull',
  push: 'Crombolo.Remote.Push',
  'push-protected': 'Crombolo.Remote.PushProtected',
  'apply-types': 'Crombolo.Remote.ApplyTypes',
  'install-code': 'Crombolo.Remote.InstallCode',
  'apply-changes': 'Crombolo.Remote.ApplyChanges',
  'import-members': 'Crombolo.Remote.ImportMembers',
}

const named = (verb: string) => {
  const current = currentVerb(verb)
  return Object.entries(MAY).find(([, v]) => v === current)?.[0] ?? verb
}

/** The arguments with each `--may` word from before story 663 as it is typed now. */
export function mayAsNow(argv: readonly string[]): string[] {
  const now = (word: string) =>
    Object.hasOwn(RENAMED_TRUST_WORDS, word) ? (RENAMED_TRUST_WORDS[word] as string) : word
  return argv.map((arg, i) =>
    arg.startsWith('--may=')
      ? `--may=${now(arg.slice('--may='.length))}`
      : argv[i - 1] === '--may'
        ? now(arg)
        : arg,
  )
}

/** A provider as typed: `github`, `gitlab`, or a self-managed GitLab's address. */
export function issuerFor(provider: string): string {
  if (provider === 'github') return 'https://token.actions.githubusercontent.com'
  if (provider === 'gitlab') return 'https://gitlab.com'
  return provider.replace(/\/+$/, '')
}

/** One line for a rule: what it matches, what it may do, whether it is on. */
export function describeRule(rule: TrustRuleView): string {
  const provider =
    rule.issuer === 'https://token.actions.githubusercontent.com'
      ? 'GitHub'
      : rule.issuer === 'https://gitlab.com'
        ? 'GitLab'
        : rule.issuer
  const used = rule.lastUsedDate ? `last used ${rule.lastUsedDate.slice(0, 10)}` : 'never used'
  const groups = rule.groups?.length ? `; as ${rule.groups.join(', ')}` : ''
  return `${rule.name}: ${provider} ${rule.repository} ${rule.refKind} ${rule.refValue}; may ${rule.permissions.map(named).join(', ')}${groups}; ${rule.disabled ? 'disabled' : used}`
}

/** A line for each of a rule's groups that holds what is for trusted people only (story 853). */
export const trustedLines = (rule: TrustRuleView): string[] =>
  (rule.trusted ?? []).map(
    ({ group, areas }) =>
      `${group} has ${new Intl.ListFormat('en-GB').format(areas)}, which ${areas.length === 1 ? 'is' : 'are'} for trusted people only.`,
  )
