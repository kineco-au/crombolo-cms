/**
 * Migration 165 — a workspace is published, not merged (story 794): each group, CI rule and
 * webhook holding a name from before is given the new one beside it. The old one is what the
 * release before reads while it still runs, and is read here as the new one.
 * docs/packaging-and-upgrades.md, "Names renamed while two releases run".
 *
 * The names are written out here, not read from `@crombolo/core`. Statements only, never a
 * read, so an upgrade can be planned before it runs.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_WORKSPACE_NOW_LIVE } from './workspace-now-live.ts'

export const STATE_PUBLISHED_NAMES = '{8c3e5a17-0165-4d2b-b6f4-2e9a7c4d0165}'

/** Each verb as a group or a CI rule stored it, and as it is stored now. */
export const VERBS_RENAMED_IN_165: ReadonlyArray<readonly [string, string]> = [
  ['Crombolo.Workspace.Merge', 'Crombolo.Workspace.Publish'],
]

/** Each event as a webhook named it, and its name now. */
export const EVENTS_RENAMED_IN_165: ReadonlyArray<readonly [string, string]> = [
  ['Crombolo.WorkspaceMerged', 'Crombolo.WorkspacePublished'],
  ['Crombolo.MergedWithoutApproval', 'Crombolo.PublishedWithoutApproval'],
]

/** An event as it is named now; anything else unchanged. */
export const currentEvent = (alias: string): string =>
  EVENTS_RENAMED_IN_165.find(([was]) => was === alias)?.[1] ?? alias

/** Events as a webhook stores them: a renamed one with its name before, for the release before. */
export const eventsStored = (events: readonly string[]): string[] => {
  const before = EVENTS_RENAMED_IN_165.filter(([, now]) => events.includes(now)).map(([was]) => was)
  return [...new Set([...events, ...before])]
}

export const publishedNamesMigration: Migration = {
  from: STATE_WORKSPACE_NOW_LIVE,
  to: STATE_PUBLISHED_NAMES,
  name: 'AddPublishedNames',
  kind: 'expand',
  release: '0.111.0',
  async up(db: Db) {
    for (const [was, now] of VERBS_RENAMED_IN_165) {
      await db.q
        .insertInto('user_group_permission')
        .columns(['user_group_key', 'permission'])
        .expression((eb) =>
          eb
            .selectFrom('user_group_permission as g')
            .select(['g.user_group_key', sql.lit(now).as('permission')])
            .distinct()
            .where('g.permission', '=', was)
            .where('g.user_group_key', 'not in', (held) =>
              held
                .selectFrom('user_group_permission')
                .select('user_group_key')
                .where('permission', '=', now),
            ),
        )
        .execute()
      await db.q
        .insertInto('user_group_granular_permission')
        .columns(['user_group_key', 'unique_id', 'permission', 'context'])
        .expression((eb) =>
          eb
            .selectFrom('user_group_granular_permission as g')
            .select(['g.user_group_key', 'g.unique_id', sql.lit(now).as('permission'), 'g.context'])
            .distinct()
            .where('g.permission', '=', was)
            .where((where) =>
              where.not(
                where.exists(
                  where
                    .selectFrom('user_group_granular_permission as h')
                    .select('h.id')
                    .whereRef('h.user_group_key', '=', 'g.user_group_key')
                    .whereRef('h.context', '=', 'g.context')
                    .where('h.permission', '=', now)
                    .where((same) =>
                      same.or([
                        same('h.unique_id', '=', same.ref('g.unique_id')),
                        same.and([
                          same('h.unique_id', 'is', null),
                          same('g.unique_id', 'is', null),
                        ]),
                      ]),
                    ),
                ),
              ),
            ),
        )
        .execute()
    }
    // A JSON list in text, each name quoted whole in it.
    const beside = (column: 'permissions' | 'events', was: string, now: string) =>
      sql<string>`replace(${sql.ref(column)}, ${JSON.stringify(was)}, ${`${JSON.stringify(was)},${JSON.stringify(now)}`})`
    for (const [was, now] of VERBS_RENAMED_IN_165)
      await db.q
        .updateTable('remote_trust_rule')
        .set({ permissions: beside('permissions', was, now) })
        .where('permissions', 'like', `%${JSON.stringify(was)}%`)
        .where('permissions', 'not like', `%${JSON.stringify(now)}%`)
        .execute()
    for (const [was, now] of EVENTS_RENAMED_IN_165)
      await db.q
        .updateTable('webhook')
        .set({ events: beside('events', was, now) })
        .where('events', 'like', `%${JSON.stringify(was)}%`)
        .where('events', 'not like', `%${JSON.stringify(now)}%`)
        .execute()
  },
}

/** Each webhook the upgrade moves to an event's new name, for `upgrade check` to say. */
export async function webhooksOfEventsBefore(
  db: Db,
): Promise<Array<{ webhook: string; was: string; now: string }>> {
  const rows = await db.q
    .selectFrom('webhook')
    .select(['name', 'url', 'events'])
    .orderBy('create_date')
    .orderBy('key')
    .execute()
  return rows.flatMap((row) => {
    const events = JSON.parse(String(row.events ?? '[]')) as string[]
    return EVENTS_RENAMED_IN_165.filter(
      ([was, now]) => events.includes(was) && !events.includes(now),
    ).map(([was, now]) => ({ webhook: String(row.name || row.url), was, now }))
  })
}
