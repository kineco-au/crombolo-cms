import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { eventAliases } from '../../support/names.ts'
import { whereField } from '../../support/site-flags.ts'
import {
  headersOf,
  type SiteWebhook,
  secretHeadersOf,
  webhookFlags,
  webhookLabel,
  withWebhooks,
} from '../../support/webhooks.ts'

/** A webhook made on the running site, the environment's own (stories 251, 708). */
export default class WebhooksNew extends BaseCommand {
  static override summary = 'make a webhook on the running site'
  static override description =
    "It is this environment's own: nothing copies it to another, so each environment makes its own. A header given as env:NAME is read from the server's NAME when it is sent. A secret is never an argument: --secret-header reads it from stdin, --secret-env from a variable here, and the site needs CROMBOLO_SECRET_KEY to keep it."
  static override examples = [
    '<%= config.bin %> webhooks new "Search index" --url https://search.example/hook --event content-published --content-type article --header Authorization=env:CROMBOLO_WEBHOOK_SEARCH_TOKEN',
    'printf "%s\\n" "$TOKEN" | <%= config.bin %> webhooks new Purge --url https://cdn.example/purge --event content-published --secret-header Authorization --profile production',
  ]
  static override args = {
    name: Args.string({ required: true, description: "the webhook's name" }),
  }
  static override flags = {
    url: Flags.string({ required: true, summary: 'where it is sent', helpValue: '<url>' }),
    event: Flags.string({
      required: true,
      summary: 'an event that sends it, such as content-published',
      helpValue: '<event>',
      multiple: true,
    }),
    'content-type': Flags.string({
      summary: 'only for pages of this type',
      helpValue: '<alias>',
      multiple: true,
    }),
    workflow: Flags.string({
      summary: 'only for approvals by this workflow',
      helpValue: '<alias>',
      multiple: true,
    }),
    description: Flags.string({ summary: 'what it is for', helpValue: '<text>' }),
    header: Flags.string({
      summary: 'a header sent with it, as Name=env:VARIABLE',
      helpValue: '<name=env:VAR>',
      multiple: true,
    }),
    'secret-header': Flags.string({
      summary: 'a header holding a secret, read from stdin, one line each',
      helpValue: '<name>',
      multiple: true,
    }),
    'secret-env': Flags.string({
      summary: 'a header holding a secret, read from a variable here',
      helpValue: '<name=VARIABLE>',
      multiple: true,
    }),
    payload: Flags.string({
      summary: "what it sends: the item's key, or crombolo's, with its type and ancestors",
      options: ['minimal', 'crombolo'],
    }),
    disabled: Flags.boolean({ summary: 'made turned off' }),
    ...webhookFlags,
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'key', type: 'string' },
      { name: 'name', type: 'string', nullable: true },
      { name: 'url', type: 'string' },
    ],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WebhooksNew)
    const headers = {
      ...headersOf(flags.header),
      ...(await secretHeadersOf(flags['secret-header'], flags['secret-env'])),
    }
    return withWebhooks(flags, async (site) => {
      const taken = (await site.list()).find(
        (w) => w.name?.toLowerCase() === args.name.toLowerCase(),
      )
      if (taken) this.fail('conflict', `${site.where} has a webhook called "${args.name}" already.`)
      const made = await site.ask<SiteWebhook>('POST', '', {
        name: args.name,
        description: flags.description ?? null,
        url: flags.url,
        enabled: !flags.disabled,
        events: eventAliases(flags.event) ?? [],
        contentTypes: flags['content-type'] ?? [],
        workflows: flags.workflow ?? [],
        headers,
        payload: flags.payload ?? 'minimal',
      })
      this.say(`  ${site.where}`)
      this.say(`  added    the webhook "${webhookLabel(made)}", sent to ${made.url}`)
      return { where: site.where, key: made.key, name: made.name, url: made.url }
    })
  }
}
