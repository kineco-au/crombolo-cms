/**
 * Document operations for a process that is not serving requests — the command
 * line (story 170). The same rules and the same announcements as the server's:
 * approvals, redirect tracking, the audit log, webhooks and change notifications.
 * What it cannot do is refresh an open backoffice; its cache instructions tell
 * the running nodes instead.
 */

import type {
  DocumentOperations,
  ElementOperations,
  EventSink,
  MediaOperations,
} from '@crombolo/content'
import {
  type AuditEntryInput,
  currentSchemaState,
  type Db,
  type Workspace,
  WorkspaceRepository,
} from '@crombolo/data'
import { PublishedCache } from '@crombolo/render'
import { recordAudit } from './adapters/audit.ts'
import { createPublishedContentSource } from './adapters/documents.ts'
import { backOfficeUrl } from './back-office-url.ts'
import type { CromboloConfig } from './config.ts'
import { createContentEventSink } from './content-events.ts'
import { createContentNotifier } from './content-notifications.ts'
import { emailReady } from './email.ts'
import { siteEmail } from './email-settings.ts'
import { MediaFileStore, mediaStoreFor } from './media-files.ts'
import {
  createNodeOperations,
  type TriedOperations,
  type UnopenedOperations,
} from './node-operations.ts'
import { createWebhookService } from './webhooks.ts'
import { tellApprovers } from './without-approval.ts'
import { createWorkspaceSchema } from './workspace-schema.ts'

export interface SiteOperations {
  operations: DocumentOperations
  /** The sink they announce through, for a caller that adds its own steps. */
  events: EventSink
}

/**
 * Story 669: a named workspace opened for a change made outside the back office, as the
 * back office opens one: its copy of the schema files taken, and the opening audited.
 */
export async function openWorkspaceFor(
  db: Db,
  config: CromboloConfig,
  name: string,
  owner: { key: string; name: string },
  from: Pick<AuditEntryInput, 'source' | 'ipAddress' | 'forwardedFor'> = { source: 'cli' },
): Promise<Workspace> {
  const opened = await new WorkspaceRepository(db).open({ name, ownerKey: owner.key })
  const state = await currentSchemaState(db)
  await createWorkspaceSchema(db, config, {
    nodeId: config.nodeId ?? 'cli',
    nodeState: { version: state.version, revision: state.revision },
  }).snapshot(opened.id)
  await recordAudit(db, {
    category: 'content',
    action: 'Open',
    ...from,
    userKey: owner.key,
    userName: owner.name,
    entityType: 'Workspace',
    entityKey: opened.key,
    entityName: opened.name,
    detail: `Opened "${opened.name}"`,
  })
  return opened
}

export async function siteDocumentOperations(
  db: Db,
  config: CromboloConfig,
  options: {
    /** Story 575: the change goes into this workspace, whoever's it is. */
    workspace?: Workspace
  } = {},
): Promise<SiteOperations> {
  const state = await currentSchemaState(db)
  const nodeState = { version: state.version, revision: state.revision }
  const email = await siteEmail(db, config)
  const notifier = createContentNotifier(db, { canSend: () => emailReady(email) })
  const webhooks = createWebhookService({
    db,
    secretKey: config.secretKey,
    bundles: config.bundles,
  })
  // Recorded only: a running server's dispatcher sends what this records (story 171).
  const events = createContentEventSink({
    webhooks,
    notifier,
    // Story 672: the approvers an administrator's publish without approval passed over.
    tell: (tx, told) => tellApprovers(tx, { email, backOfficeUrl: backOfficeUrl(config) }, told),
  })
  const cache = new PublishedCache(createPublishedContentSource(db, { nodeState }))
  // The routes a redirect is tracked from are read from this cache once a change
  // has committed, so the change drops it first.
  const nodeOperations = createNodeOperations({
    db,
    config,
    cache,
    nodeState,
    nodeId: config.nodeId,
    instructedBy: `cli:${config.nodeId}`,
    mediaFiles: new MediaFileStore(await mediaStoreFor(config)),
    email,
    notifier,
    contentEvents: events,
    webhooks,
    backOfficeUrl: backOfficeUrl(config),
  })
  if (options.workspace && config.workspaces)
    return { operations: nodeOperations.documentsIn(options.workspace), events }
  return { operations: nodeOperations.documents, events }
}

/**
 * Media operations for a process that is not serving requests (story 165): the
 * same rules, audit entries and webhook events as the server's, with the site's
 * media store for the files a delete removes.
 */
export async function siteMediaOperations(
  db: Db,
  config: CromboloConfig,
  options: {
    /** Story 684: the change goes into this workspace, as `--workspace` asks. */
    workspace?: Workspace
    /** Whoever calls has asked what covers media in Main. */
    asked?: boolean
  } = {},
): Promise<MediaOperations> {
  const state = await currentSchemaState(db)
  const files = new MediaFileStore(await mediaStoreFor(config))
  const webhooks = createWebhookService({
    db,
    secretKey: config.secretKey,
    bundles: config.bundles,
  })
  const made = createNodeOperations({
    db,
    config,
    nodeState: { version: state.version, revision: state.revision },
    nodeId: config.nodeId,
    mediaFiles: files,
    webhooks,
    deletionsRecorded: 'deletions',
    ...(options.asked ? { mediaAsked: true } : {}),
  })
  return options.workspace && config.workspaces ? made.mediaIn(options.workspace) : made.media
}

/** Story 831: what a change into a workspace that is still to be opened is checked by. */
export async function siteUnopenedOperations(
  db: Db,
  config: CromboloConfig,
  name: string,
): Promise<UnopenedOperations> {
  const state = await currentSchemaState(db)
  return createNodeOperations({
    db,
    config,
    nodeState: { version: state.version, revision: state.revision },
    nodeId: config.nodeId,
    instructedBy: `cli:${config.nodeId}`,
    mediaFiles: new MediaFileStore(await mediaStoreFor(config)),
  }).unopened(name)
}

/** Story 1019: what a dry run asks, in Main or a workspace. */
export async function siteTriedOperations(
  db: Db,
  config: CromboloConfig,
  workspace?: Workspace,
): Promise<TriedOperations> {
  const state = await currentSchemaState(db)
  return createNodeOperations({
    db,
    config,
    nodeState: { version: state.version, revision: state.revision },
    nodeId: config.nodeId,
    instructedBy: `cli:${config.nodeId}`,
    mediaFiles: new MediaFileStore(await mediaStoreFor(config)),
  }).tried(config.workspaces ? workspace : undefined)
}

/**
 * Library operations for a process that is not serving requests (story 361): the
 * same rules and audit entries as the back office's. Its cache instructions are
 * the command line's, so a running server refreshes its pages and menus.
 */
export async function siteElementOperations(
  db: Db,
  config: CromboloConfig,
  options: {
    /** Story 684: the change goes into this workspace, as `--workspace` asks. */
    workspace?: Workspace
  } = {},
): Promise<ElementOperations> {
  const state = await currentSchemaState(db)
  const made = createNodeOperations({
    db,
    config,
    nodeState: { version: state.version, revision: state.revision },
    nodeId: config.nodeId,
    instructedBy: `cli:${config.nodeId}`,
    mediaFiles: new MediaFileStore(await mediaStoreFor(config)),
  })
  return options.workspace && config.workspaces ? made.elementsIn(options.workspace) : made.elements
}
