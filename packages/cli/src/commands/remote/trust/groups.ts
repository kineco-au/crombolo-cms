import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { CliError } from '../../../errors.ts'
import { chooseSite, refuseNamed } from '../../../profiles/choose.ts'
import { describeRule, type TrustRuleView, trustedLines } from '../../../remote/trust.ts'
import { connectSite, hostedFlags } from '../../../support/remote.ts'

export default class RemoteTrustGroups extends BaseCommand {
  static override summary = 'set the user groups a trusted CI job acts as'
  static override description =
    "A change it applies asks what the same change published by someone in those groups asks: their areas, start places and languages. The groups given replace the rule's own; its tokens stop working, and the job signs in again."
  static override examples = [
    '<%= config.bin %> remote trust groups 4b19 --profile production --group deploys',
  ]
  static override args = {
    rule: Args.string({ required: true, description: "the rule's key, or the start of it" }),
    remote: Args.string({ description: 'gone: --profile names the site', hidden: true }),
  }
  static override flags = {
    ...hostedFlags,
    group: Flags.string({
      required: true,
      multiple: true,
      summary: 'a user group it acts as, by alias; repeat for each',
    }),
  }
  static override access = 'site' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'key', type: 'string' },
      { name: 'name', type: 'string' },
      { name: 'groups', type: 'array', items: { type: 'string' } },
    ],
    errors: ['usage', 'not_found', 'auth', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(RemoteTrustGroups)
    refuseNamed(args.remote)
    const { client } = await connectSite(chooseSite(flags, { mayDefault: true }))
    const { items } = await client.json<{ items: TrustRuleView[] }>('trust')
    const found = items.filter((rule) => rule.key.startsWith(args.rule))
    if (found.length !== 1)
      throw new CliError(
        found.length === 0 ? 'not_found' : 'usage',
        found.length === 0
          ? `No rule starts ${args.rule}.`
          : `More than one rule starts ${args.rule}.`,
        { hint: "`crombolo remote trust list` shows each rule's key." },
      )
    const rule = found[0] as TrustRuleView
    const changed = await client.json<TrustRuleView>(`trust/${rule.key}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: rule.name,
        issuer: rule.issuer,
        repository: rule.repository,
        refKind: rule.refKind,
        refValue: rule.refValue,
        permissions: rule.permissions,
        groups: flags.group,
      }),
    })
    this.say(`  changed  ${describeRule(changed)}`)
    for (const line of trustedLines(changed)) this.say(`  ${line}`)
    return {
      key: changed.key,
      name: changed.name,
      groups: changed.groups ?? [],
      ...(changed.trusted ? { trusted: changed.trusted } : {}),
    }
  }
}
