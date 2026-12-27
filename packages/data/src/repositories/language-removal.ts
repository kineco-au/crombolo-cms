/** Everything held in a language, deleted with it (story 839). docs/data-model.md, "Deleting a language". */
import { FILE_VALUE_EDITORS, fileAddress } from '@crombolo/core'
import { withoutBlockLanguage } from '../block-languages.ts'
import { inboxChanged } from '../cluster.ts'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { keptWithout } from '../kept-bases.ts'
import { inChunks } from '../read-ahead.ts'
import { queueForSearch } from '../search.ts'
import { ApprovalRepository } from './approvals.ts'
import {
  BY_LANGUAGE,
  dictionaryWithout,
  entriesWithout,
  type LanguageHoldings,
  sameIso,
  sharedBlockRows,
  stagedWithout,
} from './language-use.ts'
import { dropLanguageComments } from './page-comments.ts'
import { WORKSPACE_DICTIONARY, WorkspaceFileRepository } from './workspace-files.ts'
import type { MainThen } from './workspace-go-live.ts'
import { stagedOf, WorkspaceRepository } from './workspaces.ts'

interface Gone {
  id: number
  isoCode: string
}

/** Deletes it from Main, its history, the recycle bin and every workspace, on the caller's transaction. */
export async function dropLanguage(
  tx: Db,
  language: Gone,
  held: LanguageHoldings,
): Promise<{ nodeIds: number[] }> {
  await takeDown(tx, language, held.liveAlone)
  const blocks = await dropFromBlocks(tx, language)
  for (const table of [
    'property_value',
    'document_culture_variation',
    'workspace_document_culture',
    'content_version_culture_variation',
    'content_version_language',
    'content_version_record_change',
    'content_schedule',
    'change_published_before',
    'domain',
    'dictionary_text',
    'user_group_language',
  ] as const)
    await tx.q.deleteFrom(table).where('language_id', '=', language.id).execute()
  await dropLanguageComments(tx, language.id)
  await dropFromWorkspaces(tx, language)
  await dropWaiting(tx, language)
  await dropFromSearch(tx, language)
  const nodeIds = [...new Set([...held.nodeIds, ...blocks])]
  await answerForOthers(tx, held)
  await tx.q.deleteFrom('language').where('id', '=', language.id).execute()
  await queueForSearch(tx, nodeIds)
  return { nodeIds }
}

/** What is live in it alone is live no more, as unpublishing it leaves an item. */
async function takeDown(tx: Db, language: Gone, liveAlone: readonly number[]): Promise<void> {
  const [yes, no] = [true, false].map((v) => tx.dialect.boolValue(v) as boolean)
  for (const ids of inChunks(liveAlone)) {
    await tx.q
      .updateTable('document_version')
      .set({ published: no as boolean })
      .where('id', 'in', (eb) =>
        eb
          .selectFrom('content_version')
          .select('id')
          .where('node_id', 'in', ids)
          .where('workspace_id', 'is', null),
      )
      .execute()
    await tx.q.updateTable('document').set({ published: no }).where('node_id', 'in', ids).execute()
    await tx.q
      .updateTable('workspace_document')
      .set({ base_published: no })
      .where('node_id', 'in', ids)
      .where('base_published', '=', yes as boolean)
      .execute()
  }
  const inWorkspaces = await tx.q
    .selectFrom('workspace_document_culture as c')
    .select(['c.workspace_id', 'c.node_id'])
    .where('c.language_id', '=', language.id)
    .where('c.published', '=', yes as boolean)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('workspace_document_culture as o')
            .select('o.node_id')
            .whereRef('o.workspace_id', '=', 'c.workspace_id')
            .whereRef('o.node_id', '=', 'c.node_id')
            .where('o.language_id', '<>', language.id)
            .where('o.published', '=', yes as boolean),
        ),
      ),
    )
    .where('c.node_id', 'in', (eb) =>
      eb
        .selectFrom('content as i')
        .innerJoin('content_type as t', 't.node_id', 'i.content_type_id')
        .select('i.node_id')
        .where('t.variations', 'in', BY_LANGUAGE),
    )
    .execute()
  for (const row of inWorkspaces)
    await tx.q
      .updateTable('workspace_document')
      .set({ published: no })
      .where('workspace_id', '=', Number(row.workspace_id))
      .where('node_id', '=', Number(row.node_id))
      .execute()
}

/** Its text goes from the blocks a value shares between languages; answers the items changed. */
async function dropFromBlocks(tx: Db, language: Gone): Promise<number[]> {
  const rows = await sharedBlockRows(tx, language.isoCode)
  for (const row of rows)
    await tx.q
      .updateTable('property_value')
      .set({ text_value: String(withoutBlockLanguage(row.text_value, language.isoCode)) })
      .where('id', '=', Number(row.id))
      .execute()
  return rows.map((row) => Number(row.node_id))
}

const scheduleWithout = (text: string, iso: string): string | null => {
  const kept = entriesWithout(JSON.parse(text) as Array<{ culture: string | null }>, iso)
  return kept.length > 0 ? JSON.stringify(kept) : null
}

/** What open workspaces keep outside their items: schedules, staged changes and their dictionary. */
async function dropFromWorkspaces(tx: Db, language: Gone): Promise<void> {
  const iso = language.isoCode
  for (const row of await tx.q.selectFrom('workspace_schedule').selectAll().execute()) {
    const base = JSON.parse(row.base) as Array<{ culture: string | null }>
    const kept = entriesWithout(base, iso)
    if (kept.length < base.length)
      await tx.q
        .updateTable('workspace_schedule')
        .set({ base: JSON.stringify(kept) })
        .where('workspace_id', '=', Number(row.workspace_id))
        .where('node_id', '=', Number(row.node_id))
        .execute()
  }
  for (const row of await tx.q
    .selectFrom('workspace_document')
    .select(['workspace_id', 'node_id', 'kept_bases'])
    .where('kept_bases', 'is not', null)
    .execute()) {
    const kept = keptWithout(row.kept_bases as string, iso)
    if (kept !== row.kept_bases)
      await tx.q
        .updateTable('workspace_document')
        .set({ kept_bases: kept })
        .where('workspace_id', '=', Number(row.workspace_id))
        .where('node_id', '=', Number(row.node_id))
        .execute()
  }
  const files = new WorkspaceFileRepository(tx)
  const sent = new Set(
    (await new WorkspaceRepository(tx).all()).filter((w) => w.sent).map((w) => w.id),
  )
  for (const row of await tx.q
    .selectFrom('workspace')
    .select(['id', 'staged_changes', 'go_live_main'])
    .where('state', '=', 'open')
    .execute()) {
    const id = Number(row.id)
    const { stagedChanges, stagedReadOnly } = stagedOf(row.staged_changes)
    const changes = stagedChanges?.map((change) => stagedWithout(change, iso))
    const set = {
      // One sent holds nothing of it, or it would have refused the delete: it stays as approved.
      ...(changes && !sent.has(id) && JSON.stringify(changes) !== JSON.stringify(stagedChanges)
        ? { staged_changes: JSON.stringify({ readOnly: stagedReadOnly, changes }) }
        : {}),
      ...(row.go_live_main ? { go_live_main: mainWithout(row.go_live_main, language) } : {}),
    }
    if (Object.keys(set).length > 0)
      await tx.q.updateTable('workspace').set(set).where('id', '=', id).execute()
    // One sent changes none of its words, and stays as it was approved: its merge drops them.
    if (sent.has(id)) continue
    const [dictionary] = await files.changes(id, WORKSPACE_DICTIONARY)
    if (!dictionary || dictionary.lost || !dictionary.now) continue
    const kept = dictionaryWithout(dictionary.now, iso)
    if (kept !== dictionary.now) await files.write(id, WORKSPACE_DICTIONARY, kept, dictionary.class)
  }
}

/** Main as a scheduled workspace rests on it: the language going is no reason to hold it back. */
function mainWithout(text: string, language: Gone): string {
  const main = JSON.parse(text) as MainThen
  for (const item of Object.values(main.items ?? {})) {
    if (item.cultures) item.cultures = item.cultures.filter((c) => !sameIso(c, language.isoCode))
    if (!item.schedule) continue
    const times = (JSON.parse(item.schedule) as Array<[number | null, ...unknown[]]>).filter(
      ([id]) => id !== language.id,
    )
    item.schedule = times.length > 0 ? JSON.stringify(times) : null
  }
  return JSON.stringify(main)
}

/** Translations and approvals still waiting on it end; those finished stay as they were. */
async function dropWaiting(tx: Db, language: Gone): Promise<void> {
  const iso = language.isoCode.toLowerCase()
  for (const column of ['language', 'source_language'] as const) {
    await tx.q
      .deleteFrom('translation_source')
      .where((eb) => eb(eb.fn<string>('lower', [column]), '=', iso))
      .execute()
    await tx.q
      .updateTable('translation_job')
      .set({ state: 'cancelled', closed_at: DbDate.toDb(new Date()), next_try_at: null })
      .where('state', 'in', ['sent', 'review'])
      .where((eb) => eb(eb.fn<string>('lower', [column]), '=', iso))
      .execute()
  }
  const approvals = new ApprovalRepository(tx)
  for (const row of await tx.q
    .selectFrom('approval_request')
    .select(['id', 'cultures', 'schedule'])
    .where('state', 'in', ['waiting', 'scheduled'])
    .where('cultures', 'is not', null)
    .execute()) {
    const cultures = JSON.parse(String(row.cultures)) as string[]
    const kept = cultures.filter((c) => !sameIso(c, language.isoCode))
    if (kept.length === cultures.length) continue
    if (kept.length === 0) await approvals.setState(Number(row.id), 'withdrawn')
    else
      await tx.q
        .updateTable('approval_request')
        .set({
          cultures: JSON.stringify(kept),
          ...(row.schedule ? { schedule: scheduleWithout(row.schedule, language.isoCode) } : {}),
        })
        .where('id', '=', Number(row.id))
        .execute()
  }
  await inboxChanged(tx)
}

/** Found in it no more, at once: what is found in the others is as it was. */
async function dropFromSearch(tx: Db, language: Gone): Promise<void> {
  const iso = language.isoCode.toLowerCase()
  await tx.q
    .deleteFrom('site_search_tag')
    .where('document_id', 'in', (eb) =>
      eb
        .selectFrom('site_search_document')
        .select('id')
        .where((e) => e(e.fn<string>('lower', ['culture']), '=', iso)),
    )
    .execute()
  for (const table of ['site_search_document', 'search_document'] as const)
    await tx.q
      .deleteFrom(table)
      .where((eb) => eb(eb.fn<string>('lower', ['culture']), '=', iso))
      .execute()
  // Addresses it had, kept by themselves as its pages moved; one a person wrote is theirs.
  await tx.q
    .deleteFrom('redirect_url')
    .where('source', '=', 'tracked')
    .where((eb) => eb(eb.fn<string>('lower', ['culture']), '=', iso))
    .execute()
}

/** An item whose address was a file of the language's answers for the file it has now. */
async function answerForOthers(tx: Db, held: LanguageHoldings): Promise<void> {
  if (held.named.length === 0) return
  for (const urls of inChunks(held.files))
    await tx.q.deleteFrom('media_file').where('url', 'in', urls).execute()
  const named = new Set(held.named)
  const main = await tx.q
    .selectFrom('language')
    .select('id')
    .where('is_default', '=', tx.dialect.boolValue(true) as boolean)
    .executeTakeFirst()
  for (const ids of inChunks(held.nodeIds)) {
    const now = new Map<number, Array<{ src: string; language: number | null; alias: string }>>()
    for (const row of await tx.q
      .selectFrom('property_value as v')
      .innerJoin('node as n', 'n.id', 'v.node_id')
      .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
      .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
      .select(['v.node_id', 'v.language_id', 'v.varchar_value', 'v.text_value', 'p.alias'])
      .where('v.node_id', 'in', ids)
      .where('v.is_current', '=', tx.dialect.boolValue(true) as boolean)
      .where('d.editor_alias', 'in', [...FILE_VALUE_EDITORS])
      .where((eb) =>
        eb.or([
          eb('v.workspace_id', 'is', null),
          eb('v.workspace_id', '=', eb.ref('n.workspace_id')),
        ]),
      )
      .orderBy('v.id')
      .execute()) {
      const src = fileAddress(row.varchar_value ?? row.text_value)
      if (!src) continue
      const language = row.language_id === null ? null : Number(row.language_id)
      const own = now.get(Number(row.node_id)) ?? []
      now.set(Number(row.node_id), [...own, { src, language, alias: String(row.alias) }])
    }
    for (const row of await tx.q
      .selectFrom('content')
      .select(['node_id', 'file_url'])
      .where('node_id', 'in', ids)
      .where('file_url', 'is not', null)
      .execute()) {
      const own = (now.get(Number(row.node_id)) ?? []).filter((f) => f.alias === 'umbracoFile')
      if (!named.has(String(row.file_url)) || own.some((f) => f.src === row.file_url)) continue
      const next =
        own.find((f) => f.language === null) ??
        own.find((f) => f.language === Number(main?.id)) ??
        own[0]
      await tx.q
        .updateTable('content')
        .set({ file_url: next?.src ?? null })
        .where('node_id', '=', Number(row.node_id))
        .execute()
    }
    for (const row of await tx.q
      .selectFrom('node_file')
      .selectAll()
      .where('node_id', 'in', ids)
      .execute())
      if (
        named.has(row.url) &&
        !(now.get(Number(row.node_id)) ?? []).some((f) => f.src === row.url)
      )
        await tx.q
          .deleteFrom('node_file')
          .where('node_id', '=', Number(row.node_id))
          .where('url', '=', row.url)
          .execute()
  }
}
