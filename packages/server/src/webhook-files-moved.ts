/**
 * Story 708: the upgrade step that moves each `schema/webhooks/*.ts` into the environment's
 * database as it is, keeping its key, and the files it leaves behind, which nothing reads.
 * A file holds only `env:` headers, so the move never needs the key. docs/webhooks.md.
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  type Db,
  deleteKeyValue,
  readKeyValue,
  WEBHOOK_FILES_TO_MOVE,
  WebhookRepository,
} from '@crombolo/data'
import { loadSchemaDirectory, typeKeyFor } from '@crombolo/schema'
import { logger } from './logging.ts'
import { isWebhookFile, readWebhookFile } from './webhook-files.ts'

const log = logger('webhooks')

const KEY = /^[0-9a-f-]{36}$/i

/** Each file left in `schema/webhooks/`, as `schema/webhooks/<name>`. */
export function webhookFilesLeft(schemaDir: string): string[] {
  const dir = join(schemaDir, 'webhooks')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter(isWebhookFile)
    .sort()
    .map((name) => `schema/webhooks/${name}`)
}

/** What is said of a file left in `schema/webhooks/`. Pure. */
export const webhookFileLeftSays = (file: string) =>
  `${file} is no longer read: webhooks are kept in each environment's database, where the upgrade put it. Delete the file from the repository.`

/**
 * Moves the files in once, after the step that asks for it: each into a row of its own under
 * its key, unless the database has one under that key already. A file that does not read is
 * named in the log and left. Answers the files moved.
 */
export async function moveWebhookFiles(
  db: Db,
  dirs: { schemaDir: string; componentsDir?: string },
): Promise<string[]> {
  if ((await readKeyValue(db, WEBHOOK_FILES_TO_MOVE)) === undefined) return []
  const dir = join(dirs.schemaDir, 'webhooks')
  const names = existsSync(dir) ? readdirSync(dir).filter(isWebhookFile).sort() : []
  let declared: Map<string, string> | undefined
  const fromFiles = () => {
    if (!declared)
      try {
        const loaded = loadSchemaDirectory(dirs.schemaDir, {
          ...(dirs.componentsDir ? { componentsDir: dirs.componentsDir } : {}),
        })
        declared = new Map(
          loaded.set.contentTypes.map((t) => [t.alias, t.key ?? typeKeyFor('document', t.alias)]),
        )
      } catch {
        declared = new Map()
      }
    return declared
  }
  return db.transaction(async (tx) => {
    const rows = new WebhookRepository(tx)
    const types = new ContentTypeRepository(tx)
    const moved: string[] = []
    for (const name of names) {
      const file = `schema/webhooks/${name}`
      const read = readWebhookFile(dir, name)
      if (!read.webhook) {
        log.warning('{file} was not moved into the database: {problems}', {
          file,
          problems: read.problems,
        })
        continue
      }
      const webhook = read.webhook
      if (await rows.byKey(webhook.key)) continue
      const contentTypeKeys: string[] = []
      for (const value of webhook.contentTypeKeys) {
        if (KEY.test(value)) {
          contentTypeKeys.push(value.toLowerCase())
          continue
        }
        const key = (await types.byAlias(value))?.key ?? fromFiles().get(value)
        if (key) contentTypeKeys.push(key.toLowerCase())
        else {
          // A filter nothing matches, so a webhook meant for some types never widens to all.
          log.warning('{file} names a content type {alias} this site has not got', {
            file,
            alias: value,
          })
          contentTypeKeys.push(`unknown:${value}`)
        }
      }
      await rows.save({
        key: webhook.key,
        name: webhook.name ?? webhook.alias ?? null,
        description: webhook.description,
        url: webhook.url,
        enabled: webhook.enabled,
        events: webhook.events,
        contentTypeKeys,
        workflows: webhook.workflows ?? [],
        payload: webhook.payload === 'crombolo' ? 'crombolo' : null,
        headerReferences: webhook.headers,
        sealedHeaders: null,
      })
      moved.push(file)
      log.info('{file} was moved into the database: delete it from the repository', { file })
    }
    await deleteKeyValue(tx, WEBHOOK_FILES_TO_MOVE)
    return moved
  })
}
