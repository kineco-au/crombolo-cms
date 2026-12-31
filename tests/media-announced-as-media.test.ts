/** Story 1171: what a publish does to media and Library items is announced as a direct change of each is. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { type ElementEvent, type MediaEvent, systemActor } from '@crombolo/content'
import { createWebhookService } from '@crombolo/server'
import {
  createContentEventSink,
  createElementEventSink,
  createMediaEventSink,
} from '../packages/server/src/content-events.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const KINDS = ['document', 'media', 'element'] as const
type Kind = (typeof KINDS)[number]
const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

let s: OperationsSite
/** What the site's own handlers heard. */
const heard: Array<{ alias: string; key: string | undefined }> = []
const hears = (alias: string) => async (event: unknown) => {
  heard.push({ alias, key: (event as { key?: string }).key?.toLowerCase() })
}
const DID = [
  'Saved',
  'Save',
  'Publish',
  'Unpublish',
  'Delete',
  'Moved',
  'MovedToRecycleBin',
  'Sorted',
]
const EVENTS = {
  Content: DID.filter((did) => did !== 'Save'),
  Media: ['Save', 'Delete', 'Moved', 'MovedToRecycleBin', 'Sorted'],
  Element: ['Saved', 'Publish', 'Unpublish', 'Delete', 'Moved', 'MovedToRecycleBin'],
}
const ALIASES = Object.entries(EVENTS).flatMap(([of, dids]) =>
  dids.map((did) => `Crombolo.${of}${did}`),
)

interface Said {
  kind: string
  entityType: string
  key: string | null
  webhook: Record<string, unknown> & { alias: string; key: string }
}
const known = new Set<string>()
/** What waits to be announced since this was last asked. */
async function said(): Promise<Said[]> {
  const rows = await s.db.q.selectFrom('content_event').selectAll().orderBy('occurred_at').execute()
  const fresh = rows.filter((row) => !known.has(row.id))
  for (const row of fresh) known.add(row.id)
  return fresh.flatMap((row) => {
    const { webhook } = typeof row.facts === 'string' ? JSON.parse(row.facts) : row.facts
    if (!webhook || !ALIASES.includes(webhook.alias)) return []
    const key = row.entity_key?.toLowerCase() ?? null
    return [{ kind: row.kind, entityType: row.entity_type, key, webhook }]
  })
}
const aliases = (all: readonly Said[], key: string) =>
  all
    .filter((one) => one.webhook.key.toLowerCase() === key)
    .map((one) => one.webhook.alias)
    .sort()

/** What a direct change that did this says. */
async function direct(kind: Kind, event: { type: string; key: string }) {
  const options = { webhooks: createWebhookService({ db: s.db }) }
  const actor = systemActor('test')
  if (kind === 'media')
    await createMediaEventSink(options).record(s.db, event as MediaEvent, actor as never)
  else if (kind === 'element')
    await createElementEventSink(options).record(s.db, event as ElementEvent, actor)
  else await createContentEventSink(options).record(s.db, event as never, actor)
  const [one] = await said()
  return one
}
/** All of it but who did it, and that a page's was by a publish. */
const facts = ({ webhook, ...one }: Said) => {
  const { actor: _, via: __, ...rest } = webhook
  return { ...one, webhook: rest }
}

const SAID: Record<Kind, Record<string, string[]>> = {
  document: {
    made: ['Crombolo.ContentSaved', 'Crombolo.ContentPublish'],
    changed: ['Crombolo.ContentSaved', 'Crombolo.ContentPublish'],
    moved: ['Crombolo.ContentMoved'],
    binned: ['Crombolo.ContentMovedToRecycleBin'],
    deleted: ['Crombolo.ContentDelete'],
    down: ['Crombolo.ContentUnpublish'],
  },
  media: {
    made: ['Crombolo.MediaSave'],
    changed: ['Crombolo.MediaSave'],
    moved: ['Crombolo.MediaMoved'],
    binned: ['Crombolo.MediaMovedToRecycleBin'],
    deleted: ['Crombolo.MediaDelete'],
  },
  element: {
    made: ['Crombolo.ElementSaved', 'Crombolo.ElementPublish'],
    changed: ['Crombolo.ElementSaved', 'Crombolo.ElementPublish'],
    binned: ['Crombolo.ElementMovedToRecycleBin'],
    deleted: ['Crombolo.ElementDelete'],
    down: ['Crombolo.ElementUnpublish'],
  },
}
const TYPE_OF: Record<string, string> = {
  Saved: 'saved',
  Save: 'saved',
  Publish: 'published',
  Unpublish: 'unpublished',
  Moved: 'moved',
  MovedToRecycleBin: 'trashed',
  Delete: 'deleted',
}

/** Everything waiting is handed to the site's handlers. */
async function delivered() {
  while ((await s.h.server.jobs.runWebhooks()).claimed > 0);
  while ((await s.h.server.backgroundJobs.runDue()) > 0);
}

/** One of each thing a publish does to a kind, published; their keys. */
async function publishedOfEach(kind: Kind) {
  const parent = await s.make(kind === 'element' ? 'document' : kind, s.fresh('Parent'))
  const [changed, moved, binned, deleted, down] = [
    await s.make(kind, s.fresh('Changed')),
    await s.make(kind, s.fresh('Moved')),
    await s.make(kind, s.fresh('Binned')),
    await s.make(kind, s.fresh('Deleted')),
    await s.make(kind, s.fresh('Down')),
  ]
  const w = await s.opened()
  await s.change(kind, changed, 'Changed again', w)
  if (kind !== 'element') await s.ok('PUT', `/${kind}/${moved}/move`, { target: { id: parent } }, w)
  await s.ok('PUT', `/${kind}/${binned}/move-to-recycle-bin`, undefined, w)
  await s.ok('DELETE', `/${kind}/${deleted}`, undefined, w)
  if (kind !== 'media') await s.ok('PUT', `/${kind}/${down}/unpublish`, { cultures: null }, w)
  const made = await s.make(kind, s.fresh('Made'), null, w)
  await said()
  await delivered()
  heard.length = 0
  await s.publishing(w)
  return { made, changed, moved, binned, deleted, down }
}

describe(`what a publish announces (${dialectUnderTest}, story 1171)`, () => {
  beforeAll(async () => {
    const events = Object.fromEntries(ALIASES.map((alias) => [alias, hears(alias)]))
    s = await operationsSite({ config: { events } })
  })
  afterAll(() => s.close())

  for (const kind of KINDS)
    test(`${kind}: each thing done is said once, as a direct change says it, and the site’s handlers hear it`, async () => {
      const keys = await publishedOfEach(kind)
      const now = await said()
      for (const [what, expected] of Object.entries(SAID[kind])) {
        const key = keys[what as keyof typeof keys].toLowerCase()
        expect(aliases(now, key), what).toEqual([...expected].sort())
        for (const one of now.filter((each) => each.webhook.key.toLowerCase() === key)) {
          const did = one.webhook.alias.replace(/^Crombolo\.(Content|Media|Element)/, '')
          const type = what === 'made' && did.startsWith('Save') ? 'created' : TYPE_OF[did]
          const same = await direct(kind, { type: type as string, key, name: null } as never)
          expect(facts(one), `${what}: ${did}`).toEqual(facts(same as Said))
        }
      }
      await delivered()
      for (const [what, expected] of Object.entries(SAID[kind])) {
        const key = keys[what as keyof typeof keys].toLowerCase()
        const names = new Set(heard.filter((one) => one.key === key).map((one) => one.alias))
        expect([...names].sort(), what).toEqual([...expected].sort())
      }
    })

  test('media brought back by an undo is said to be media, in a workspace and straight in Main', async () => {
    for (const inWorkspace of [true, false]) {
      const [binned, changed] = [await s.make('media', 'Binned'), await s.make('media', 'Changed')]
      const w = await s.opened()
      await s.ok('PUT', `/media/${binned}/move-to-recycle-bin`, undefined, w)
      await s.change('media', changed, 'Changed again', w)
      await s.publishing(w)
      const { items } = await s.read<{ items: Array<{ id: string }> }>(CHANGES)
      await said()
      const undone = (await (
        await s.ok('POST', `${CHANGES}/${items[0]?.id}/revert`, inWorkspace ? { inWorkspace } : {})
      ).json()) as { undoWorkspace?: { key: string } }
      if (undone.undoWorkspace) await s.publishing(undone.undoWorkspace.key)
      const now = await said()
      expect(now.filter((one) => one.webhook.alias.startsWith('Crombolo.Content'))).toEqual([])
      if (inWorkspace) {
        expect(aliases(now, binned)).toEqual(['Crombolo.MediaMoved'])
        expect(aliases(now, changed)).toEqual(['Crombolo.MediaSave'])
      }
    }
  })
})
