/** Everything kept that names a member group follows its new name (story 850). docs/data-model.md, "Public access". */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { MemberGroupStatus } from '@crombolo/api-management/domain'
import { previewWorkspaceMerge, REMOVED_PAGE_PREFIX, valueHash } from '@crombolo/content'
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import {
  ACCESS_PREFIX,
  accessRenamed,
  answersHeld,
  appendCacheInstruction,
  asMainWriter,
  ChangeRepository,
  type Db,
  groupsRenamed,
  Locks,
  limitsRenamed,
  MEDIA_ACCESS_PREFIX,
  type MediaAccessGroup,
  MediaAccessRepository,
  mediaGroupsRenamed,
  NodeRepository,
  type OwnMediaLimits,
  type PageAccess,
  PublicAccessRepository,
  type RemovedTop,
  readKeyValue,
  SETTINGS_MEDIA_ACCESS_FILE,
  SiteFileRepository,
  stagedOf,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
  workspaceHolds,
  writeKeyValue,
} from '@crombolo/data'
import { databaseFileText, mergeDatabaseFile } from './database-files.ts'
import { readKeyedLines, writeKeyedLines } from './keyed-lines.ts'
import { workspaceCoverage } from './workspace-requests.ts'

export interface GroupRename {
  from: string
  to: string
}

type Renamer = (name: string) => string

const folded = (name: string) => name.toLowerCase()

/**
 * What a name becomes. Access is matched in any case, so a rule follows in any case, but for a
 * name another group, among `kept`, has in another case. Pure.
 */
export function renamerOf(renames: readonly GroupRename[], kept: readonly string[]): Renamer {
  const others = new Set(kept.map(folded))
  const exactly = new Map(renames.map((r) => [r.from, r.to]))
  const anyCase = new Map(
    renames.filter((r) => !others.has(folded(r.from))).map((r) => [folded(r.from), r.to]),
  )
  return (name) => exactly.get(name) ?? anyCase.get(folded(name)) ?? name
}

/** The media access file naming its groups as `now` does. Pure. */
export function mediaFileRenamed(text: string, now: Renamer): string {
  const lines = readKeyedLines(text)
  let changed = false
  for (const [key, line] of lines) {
    const groups = Array.isArray(line.groups) ? (line.groups as MediaAccessGroup[]) : []
    if (groups.every((g) => now(g.name) === g.name)) continue
    changed = true
    lines.set(key, {
      ...line,
      groups: mediaGroupsRenamed(groups, now).sort((a, b) => a.name.localeCompare(b.name)),
    })
  }
  return changed ? writeKeyedLines(lines.values()) : text
}

const parsedAccess = (text: string, now: Renamer): string => {
  const rule = JSON.parse(text) as PageAccess | null
  const after = rule && accessRenamed(rule, now)
  return after === rule ? text : JSON.stringify(after)
}

/** Who might see a media item, as an import's change keeps it (story 955). */
const ownLimitsRenamed = (text: string, now: Renamer): string => {
  const held = JSON.parse(text) as OwnMediaLimits | null
  if (!held?.rule || held.rule.groups.every((g) => now(g.name) === g.name)) return text
  const groups = mediaGroupsRenamed(held.rule.groups, now).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  )
  return JSON.stringify({ ...held, rule: { ...held.rule, groups } })
}

/** Who might see an item a change deleted, as it kept that (story 931). */
const removedRenamed = (text: string, now: Renamer): string => {
  if (!text.includes('"limits":')) return text
  const was = JSON.parse(text) as RemovedTop | null
  if (!was?.limits) return text
  const after = JSON.stringify({ ...was, limits: limitsRenamed(was.limits, now) })
  return after === JSON.stringify(was) ? text : after
}

/** What an approval, a time or a rejection remembers of a workspace, as it stands. */
interface Standing {
  holds: string
  versions: ReadonlyMap<string, string>
}

async function standingOf(tx: Db, workspace: Workspace): Promise<Standing> {
  const plan = await previewWorkspaceMerge(tx, undefined, workspace)
  const { workflows, uncovered } = await workspaceCoverage(tx, workspace, plan)
  return {
    holds: await workspaceHolds(tx, workspace.id),
    versions: new Map(
      [...workflows.flatMap((w) => w.items), ...uncovered].map((i) => [
        `${i.kind}:${i.key}`,
        i.version,
      ]),
    ),
  }
}

/** The open workspaces something remembers the contents of: approved, scheduled or marked. */
async function remembered(tx: Db): Promise<Workspace[]> {
  const rows = await tx.q
    .selectFrom('workspace as w')
    .select('w.id')
    .where('w.state', '=', 'open')
    .where((eb) =>
      eb.or([
        eb('w.go_live_holds', 'is not', null),
        eb.exists(
          eb
            .selectFrom('workspace_request as r')
            .select('r.id')
            .whereRef('r.workspace_id', '=', 'w.id')
            .where('r.approved_holds', 'is not', null),
        ),
        eb.exists(
          eb
            .selectFrom('workspace_mark as m')
            .select('m.id')
            .whereRef('m.workspace_id', '=', 'w.id'),
        ),
      ]),
    )
    .execute()
  return new WorkspaceRepository(tx).byIds(rows.map((r) => Number(r.id)))
}

/** What was true of a workspace as it was stays true of it: only a group's name has moved. */
async function stillStands(tx: Db, id: number, before: Standing, after: Standing): Promise<void> {
  if (before.holds !== after.holds) {
    await tx.q
      .updateTable('workspace')
      .set({ go_live_holds: after.holds })
      .where('id', '=', id)
      .where('go_live_holds', '=', before.holds)
      .execute()
    await tx.q
      .updateTable('workspace_request')
      .set({ approved_holds: after.holds })
      .where('workspace_id', '=', id)
      .where('approved_holds', '=', before.holds)
      .execute()
  }
  for (const mark of await tx.q
    .selectFrom('workspace_mark')
    .select(['id', 'item_kind', 'item_key', 'version'])
    .where('workspace_id', '=', id)
    .execute()) {
    const item = `${mark.item_kind}:${mark.item_key}`
    const now = after.versions.get(item)
    if (now && now !== mark.version && before.versions.get(item) === mark.version)
      await tx.q
        .updateTable('workspace_mark')
        .set({ version: now })
        .where('id', '=', Number(mark.id))
        .execute()
  }
}

/** Main's media access, and each workspace's as it is and as its publish would leave it. */
async function mediaTexts(tx: Db): Promise<Array<string | null>> {
  const main = await databaseFileText(tx, SETTINGS_MEDIA_ACCESS_FILE)
  const files = new WorkspaceFileRepository(tx)
  const out = [main]
  for (const { id } of (await new WorkspaceRepository(tx).all()).filter(
    (w) => w.state === 'open',
  )) {
    const [own] = await files.changes(id, SETTINGS_MEDIA_ACCESS_FILE)
    if (own?.lost) {
      out.push(null, null)
      continue
    }
    out.push(
      own?.now ?? null,
      own
        ? (mergeDatabaseFile(SETTINGS_MEDIA_ACCESS_FILE, own.base, own.now, main)?.text ?? null)
        : null,
    )
  }
  return out
}

/** What a workspace holds beside its pages: the values its changes found, and its answers. */
async function renameInWorkspaces(
  tx: Db,
  now: Renamer,
  hashes: ReadonlyMap<string, string>,
): Promise<void> {
  for (const row of await tx.q
    .selectFrom('workspace')
    .select(['id', 'staged_changes', 'go_live_answers'])
    .where('state', '=', 'open')
    .execute()) {
    const id = Number(row.id)
    const { stagedChanges, stagedReadOnly } = stagedOf(row.staged_changes)
    const changes = stagedChanges?.map((change) => ({
      ...change,
      ...(change.bases
        ? {
            bases: Object.fromEntries(
              Object.entries(change.bases).map(([page, fields]) => [
                page,
                fields['@access']
                  ? { ...fields, '@access': accessRenamed(fields['@access'] as PageAccess, now) }
                  : fields,
              ]),
            ),
          }
        : {}),
    }))
    if (changes && JSON.stringify(changes) !== JSON.stringify(stagedChanges))
      await new WorkspaceRepository(tx).setStaged(id, changes, stagedReadOnly)
    const answers = answersHeld(row)
    if (answers.some((a) => hashes.has(a.theirs)))
      await tx.q
        .updateTable('workspace')
        .set({
          go_live_answers: JSON.stringify(
            answers.map((a) => ({ ...a, theirs: hashes.get(a.theirs) ?? a.theirs })),
          ),
        })
        .where('id', '=', id)
        .execute()
  }
}

/** The groups a member sign-in service gives, as an administrator set them. */
async function renameForSignIn(tx: Db, now: Renamer): Promise<void> {
  for (const row of await tx.q
    .selectFrom('key_value')
    .select(['key', 'value'])
    .where('key', 'like', 'crombolo:identity-provider:member:%')
    .execute()) {
    if (!row.value) continue
    let held: { groupMap?: Record<string, string>; defaultGroups?: string[] }
    try {
      held = JSON.parse(row.value)
    } catch {
      continue
    }
    const value = JSON.stringify({
      ...held,
      ...(held.groupMap
        ? {
            groupMap: Object.fromEntries(
              Object.entries(held.groupMap).map(([claim, name]) => [claim, now(name)]),
            ),
          }
        : {}),
      ...(held.defaultGroups ? { defaultGroups: groupsRenamed(held.defaultGroups, now) } : {}),
    })
    if (value !== JSON.stringify(held)) await writeKeyValue(tx, row.key, value)
  }
}

/** The members a preview made, whose groups are kept by name while its visit lasts. */
async function renameForTesters(tx: Db, now: Renamer): Promise<void> {
  for (const row of await tx.q
    .selectFrom('scratch_record')
    .select(['id', 'data'])
    .where('kind', '=', 'member')
    .execute()) {
    const held = JSON.parse(row.data) as { groups?: string[] }
    if (!held.groups?.some((name) => now(name) !== name)) continue
    await tx.q
      .updateTable('scratch_record')
      .set({ data: JSON.stringify({ ...held, groups: groupsRenamed(held.groups, now) }) })
      .where('id', '=', Number(row.id))
      .execute()
  }
}

/**
 * Renames groups wherever this site names them, on the caller's transaction, which holds the
 * content lock. Nothing is made to look changed: what a workspace was approved as, scheduled
 * with or turned down for is the same, by its new name. `kept` are the other groups' names.
 */
export async function followGroupRenames(
  tx: Db,
  renames: readonly GroupRename[],
  kept: readonly string[],
): Promise<void> {
  const now = renamerOf(renames, kept)
  const workspaces = await remembered(tx)
  const before = new Map<number, Standing>()
  for (const w of workspaces) before.set(w.id, await standingOf(tx, w))
  const mediaBefore = await mediaTexts(tx)

  const rules = await new PublicAccessRepository(tx).renameGroups(now)
  await new MediaAccessRepository(tx).renameGroups(now)
  const media = (text: string) => mediaFileRenamed(text, now)
  await new WorkspaceFileRepository(tx).reword(SETTINGS_MEDIA_ACCESS_FILE, media)
  const listed = new SiteFileRepository(tx)
  const hash = (await listed.list()).get(SETTINGS_MEDIA_ACCESS_FILE)
  const text = hash && (await listed.texts([hash])).get(hash)
  if (text && media(text) !== text) await listed.set([[SETTINGS_MEDIA_ACCESS_FILE, media(text)]])

  const changes = new ChangeRepository(tx)
  await changes.reword(ACCESS_PREFIX, (rule) => parsedAccess(rule, now))
  await changes.reword(MEDIA_ACCESS_PREFIX, (item) => ownLimitsRenamed(item, now))
  await changes.reword(REMOVED_PAGE_PREFIX, (item) => removedRenamed(item, now))
  await changes.reword(SETTINGS_MEDIA_ACCESS_FILE, media)
  await renameForSignIn(tx, now)
  await renameForTesters(tx, now)

  const mediaAfter = await mediaTexts(tx)
  const hashes = new Map<string, string>()
  const moved = (was: unknown, is: unknown) => {
    if (valueHash(was) !== valueHash(is)) hashes.set(valueHash(was), valueHash(is))
  }
  for (const rule of rules) moved(rule.before, rule.after)
  for (const [n, was] of mediaBefore.entries()) moved(was, mediaAfter[n])
  await renameInWorkspaces(tx, now, hashes)
  for (const w of workspaces)
    await stillStands(tx, w.id, before.get(w.id) as Standing, await standingOf(tx, w))

  // A page's snapshot and each media item's rule are held by every server, this one too.
  await appendCacheInstruction(tx, {
    kind: 'content',
    payload: { publicAccess: true, media: true },
  })
}

/**
 * Runs `write` in one transaction that no other change to the site's content runs beside. What
 * scheduled workspaces change of Main follows the names with it, so none is asked about.
 */
export const renamingGroups = <T>(db: Db, write: (tx: Db) => Promise<T>): Promise<T> =>
  asMainWriter({ goesAhead: true, silent: true, since: new Date() }, () =>
    db.locks.withLock(Locks.ContentTree, () => db.transaction(write)),
  )

/** Renames a group of this site's own, on the caller's transaction and under the content lock. */
export async function renameGroupIn(tx: Db, key: string, name: string): Promise<MemberGroupStatus> {
  const groups = await tx.q
    .selectFrom('node')
    .select(['id', 'unique_id', 'text'])
    .where('node_object_type', '=', ObjectTypes.MemberGroup)
    .execute()
  const here = groups.find((g) => normaliseUuid(String(g.unique_id)) === normaliseUuid(key))
  if (!here) return 'not-found'
  const from = String(here.text ?? '')
  const to = name.trim()
  const others = groups.filter((g) => g !== here).map((g) => String(g.text ?? ''))
  if (others.some((other) => folded(other) === folded(to))) return 'duplicate-name'
  if (from === to) return 'ok'
  await new NodeRepository(tx).rename(Number(here.id), to)
  await followGroupRenames(tx, [{ from, to }], others)
  return 'ok'
}

export const renameGroup = (db: Db, key: string, name: string): Promise<MemberGroupStatus> =>
  renamingGroups(db, (tx) => renameGroupIn(tx, key, name))

const LIVE_GROUPS = 'crombolo:live-member-groups'

/** The live site's groups as this site's rules last named them, by key; undefined before any. */
async function groupsFollowed(db: Db): Promise<Map<string, string> | undefined> {
  const text = await readKeyValue(db, LIVE_GROUPS)
  return text ? new Map(Object.entries(JSON.parse(text) as Record<string, string>)) : undefined
}

const renamedSince = (
  followed: ReadonlyMap<string, string>,
  groups: ReadonlyArray<{ key: string; name: string }>,
): GroupRename[] =>
  groups.flatMap(({ key, name }) => {
    const from = followed.get(normaliseUuid(key))
    return from !== undefined && from !== name ? [{ from, to: name }] : []
  })

/**
 * The live site's groups as it has just listed them: any renamed there since they were last
 * followed are renamed in what this site names them in. Answers whether any was.
 */
export async function followLiveGroups(
  db: Db,
  groups: ReadonlyArray<{ key: string; name: string }>,
): Promise<boolean> {
  const listed = JSON.stringify(
    Object.fromEntries(
      groups
        .map((g) => [normaliseUuid(g.key), g.name] as const)
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    ),
  )
  if ((await readKeyValue(db, LIVE_GROUPS)) === listed) return false
  return renamingGroups(db, async (tx) => {
    const followed = await groupsFollowed(tx)
    const renames = followed ? renamedSince(followed, groups) : []
    if (followed && renames.length > 0) {
      const going = new Set(renames.map((r) => r.from))
      await followGroupRenames(
        tx,
        renames,
        [...followed.values()].filter((name) => !going.has(name)),
      )
    }
    await writeKeyValue(tx, LIVE_GROUPS, listed)
    return renames.length > 0
  })
}

/**
 * Follows the live site's groups each time they are listed, beside the request that listed them
 * and outside any transaction of its own.
 */
export function liveGroupsFollowed(
  db: Db,
  failed: (error: unknown) => void,
): (groups: ReadonlyArray<{ key: string; name: string }>) => void {
  const outside = AsyncLocalStorage.snapshot()
  return (groups) => outside(() => void followLiveGroups(db, groups).catch(failed))
}

/** A group of the live site's renamed from here. */
export const followLiveRename = (db: Db, key: string, { from, to }: GroupRename): Promise<void> =>
  renamingGroups(db, async (tx) => {
    const followed = await groupsFollowed(tx)
    // Followed already, by a server that listed the live site's groups in between.
    if (followed?.get(normaliseUuid(key)) === to) return
    const kept = [...(followed ?? [])].filter(([k]) => k !== normaliseUuid(key)).map(([, n]) => n)
    // Renamed there too, before this and unseen: what still has that name follows as well.
    const was = followed?.get(normaliseUuid(key)) ?? from
    await followGroupRenames(tx, [{ from, to }, ...(was === from ? [] : [{ from: was, to }])], kept)
    if (followed)
      await writeKeyValue(
        tx,
        LIVE_GROUPS,
        JSON.stringify(
          Object.fromEntries(
            [...followed.set(normaliseUuid(key), to)].sort(([a], [b]) => (a < b ? -1 : 1)),
          ),
        ),
      )
  })
