import { updateWebhook, type WebhookDefinition } from '@crombolo/server'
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

const many = (summary: string, helpValue: string) =>
  Flags.string({ summary, helpValue, multiple: true })

/** A running site's webhook changed: its address, events, content types, headers, payload (stories 251, 708). */
export default class WebhooksUpdate extends BaseCommand {
  static override summary = "change a webhook's address, events, content types or headers"
  static override description =
    'The site uses the change from its next delivery. A header given as env:NAME is read from the server; a secret is never an argument: --secret-header reads it from stdin, --secret-env from a variable here.'
  static override examples = [
    '<%= config.bin %> webhooks update "Search index" --event content-unpublished --header Authorization=env:CROMBOLO_WEBHOOK_SEARCH_TOKEN',
    '<%= config.bin %> webhooks update "Search index" --no-enabled --profile production',
  ]
  static override args = {
    webhook: Args.string({ required: true, description: 'the webhook, by its name or key' }),
  }
  static override flags = {
    name: Flags.string({ summary: 'its name; "" for none', helpValue: '<name>' }),
    description: Flags.string({ summary: 'its description; "" for none', helpValue: '<text>' }),
    url: Flags.string({ summary: 'where it is sent', helpValue: '<url>' }),
    enabled: Flags.boolean({ summary: 'it is sent; --no-enabled turns it off', allowNo: true }),
    event: many('an event that sends it too', '<event>'),
    'remove-event': many('an event that no longer sends it', '<event>'),
    'content-type': many('send it for pages of this type too', '<type>'),
    'remove-content-type': many('stop sending it for pages of this type', '<type>'),
    workflow: many('send it for approvals by this workflow too', '<alias>'),
    'remove-workflow': many('stop sending it for approvals by this workflow', '<alias>'),
    header: many('a header sent with it, as Name=env:VARIABLE', '<name=env:VAR>'),
    'secret-header': many('a header holding a secret, read from stdin, one line each', '<name>'),
    'secret-env': many('a header holding a secret, read from a variable here', '<name=VARIABLE>'),
    'remove-header': many('a header no longer sent', '<name>'),
    payload: Flags.string({
      summary: "what it sends: the item's key, or crombolo's, with its type and ancestors",
      options: ['minimal', 'crombolo'],
    }),
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
    ...webhookFlags,
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'webhook', type: 'string' },
      { name: 'key', type: 'string' },
      { name: 'changed', type: 'boolean' },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WebhooksUpdate)
    const headers = {
      ...headersOf(flags.header),
      ...(await secretHeadersOf(flags['secret-header'], flags['secret-env'])),
    }
    return withWebhooks(flags, async (site) => {
      const found = await site.find(args.webhook)
      const label = webhookLabel(found)
      const before: WebhookDefinition = {
        key: found.key,
        name: found.name,
        description: found.description,
        url: found.url,
        enabled: found.enabled,
        events: found.events,
        contentTypeKeys: found.contentTypes,
        workflows: found.workflows,
        headers: found.headers,
        payload: found.payload,
      }
      const result = updateWebhook(before, {
        name: flags.name,
        description: flags.description,
        url: flags.url,
        enabled: flags.enabled,
        addEvents: eventAliases(flags.event),
        removeEvents: eventAliases(flags['remove-event']),
        addContentTypes: flags['content-type'],
        removeContentTypes: flags['remove-content-type'],
        addWorkflows: flags.workflow,
        removeWorkflows: flags['remove-workflow'],
        setHeaders: headers,
        removeHeaders: flags['remove-header'],
        ...(flags.payload ? { payload: flags.payload as 'minimal' | 'crombolo' } : {}),
      })
      if (!result.ok) this.fail('refused', `Nothing was changed: ${result.reason}.`)
      const next = result.webhook
      const same =
        JSON.stringify({ ...before, workflows: before.workflows ?? [] }) ===
          JSON.stringify({ ...next, workflows: next.workflows ?? [] }) &&
        Object.keys(headers).every((name) => found.headers[name] === headers[name])
      this.say(`  ${site.where}`)
      if (same) {
        this.say(`  "${label}" is already so: nothing to change.`)
        this.changedNothing = true
        return { where: site.where, webhook: label, key: found.key, changed: false }
      }
      this.say(`  The webhook "${label}":`)
      for (const [flag, value] of Object.entries(flags))
        if (
          value !== undefined &&
          !['dry-run', 'json', 'output', 'profile', 'env'].includes(flag) &&
          !flag.startsWith('secret-')
        )
          this.say(`    ${flag} ${Array.isArray(value) ? value.join(', ') : String(value)}`)
      for (const name of [...(flags['secret-header'] ?? []), ...(flags['secret-env'] ?? [])])
        this.say(`    secret header ${name.split('=')[0]}`)
      if (flags['dry-run']) {
        this.say('\nNothing was changed (--dry-run).')
        return { where: site.where, webhook: label, key: found.key, changed: false }
      }
      await site.ask<SiteWebhook>('PUT', `/${found.key}`, {
        name: next.name,
        description: next.description,
        url: next.url,
        enabled: next.enabled,
        events: next.events,
        contentTypes: next.contentTypeKeys,
        workflows: next.workflows ?? [],
        headers: next.headers,
        payload: next.payload ?? 'minimal',
      })
      this.say('\nThe site uses it from its next delivery.')
      return { where: site.where, webhook: label, key: found.key, changed: true }
    })
  }
}
