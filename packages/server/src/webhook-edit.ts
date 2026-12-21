/**
 * Changes to a webhook (story 251), as the command line asks them: its address, events,
 * content types, workflows, headers, payload and whether it is on. Pure; the rules every
 * webhook is held to are the server's.
 */
import type { WebhookDefinition, WebhookPayload } from './webhook-files.ts'

export type WebhookEditResult =
  | { ok: true; webhook: WebhookDefinition }
  | { ok: false; reason: string }

export interface WebhookChanges {
  name?: string
  description?: string
  url?: string
  enabled?: boolean
  addEvents?: readonly string[]
  removeEvents?: readonly string[]
  /** Content types by alias, as a file names them. */
  addContentTypes?: readonly string[]
  removeContentTypes?: readonly string[]
  addWorkflows?: readonly string[]
  removeWorkflows?: readonly string[]
  /** Header name to its value: `env:NAME`, or a secret. */
  setHeaders?: Readonly<Record<string, string>>
  removeHeaders?: readonly string[]
  payload?: WebhookPayload
}

const added = (list: readonly string[], more: readonly string[] = []) => [
  ...list,
  ...more.filter((item) => !list.includes(item)),
]
const without = (list: readonly string[], less: readonly string[] = []) =>
  list.filter((item) => !less.includes(item))

export function updateWebhook(
  webhook: WebhookDefinition,
  changes: WebhookChanges,
): WebhookEditResult {
  for (const event of changes.removeEvents ?? [])
    if (!webhook.events.includes(event))
      return { ok: false, reason: `it is not sent on "${event}"` }
  for (const type of changes.removeContentTypes ?? [])
    if (!webhook.contentTypeKeys.includes(type))
      return { ok: false, reason: `it is not limited to the content type "${type}"` }
  for (const workflow of changes.removeWorkflows ?? [])
    if (!(webhook.workflows ?? []).includes(workflow))
      return { ok: false, reason: `it does not name the workflow "${workflow}"` }
  for (const name of changes.removeHeaders ?? [])
    if (!(name in webhook.headers)) return { ok: false, reason: `it sends no header "${name}"` }
  const workflows = without(
    added(webhook.workflows ?? [], changes.addWorkflows),
    changes.removeWorkflows,
  )
  const headers = { ...webhook.headers, ...changes.setHeaders }
  for (const name of changes.removeHeaders ?? []) delete headers[name]
  return {
    ok: true,
    webhook: {
      ...webhook,
      ...(changes.name !== undefined ? { name: changes.name || null } : {}),
      ...(changes.description !== undefined ? { description: changes.description || null } : {}),
      ...(changes.url !== undefined ? { url: changes.url } : {}),
      ...(changes.enabled !== undefined ? { enabled: changes.enabled } : {}),
      events: without(added(webhook.events, changes.addEvents), changes.removeEvents),
      contentTypeKeys: without(
        added(webhook.contentTypeKeys, changes.addContentTypes),
        changes.removeContentTypes,
      ),
      workflows,
      headers,
      ...((changes.payload ?? webhook.payload)
        ? { payload: changes.payload ?? webhook.payload }
        : {}),
    },
  }
}
