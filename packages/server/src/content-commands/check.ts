/**
 * `content check` (stories 456, 940): what is stored that is damaged, or whose blocks its next save
 * would refuse, of what whoever asks may open; and the repairs with one right answer.
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { validationPath } from '@crombolo/core'
import {
  appendCacheInstructions,
  type DamagedType,
  type DamageKind,
  type Db,
  isWorkspaceMember,
  Locks,
  NodeRepository,
  planRepair,
  queueForSearch,
  type Repair,
  type RepairChange,
  type StoredDamage,
  storedBlockProblems,
  storedDamage,
  WorkspaceRepository,
  writeRepair,
} from '@crombolo/data'
import { BackupRequiredError, type BackupResult, backupBefore } from '../backup.ts'
import { CommandRefusal } from '../command-refusal.ts'
import type { CromboloConfig } from '../config.ts'
import { MediaFileStore, mediaStoreFor } from '../media-files.ts'
import type { ContentAsked } from './asked.ts'
import { opensEverything, reachOf } from './reach.ts'

export interface CheckedItem {
  kind: 'document' | 'element'
  key: string
  name: string
  problems: Array<{ property: string; culture: string | null; path: string; messages: string[] }>
}

export interface ContentFinding extends Omit<StoredDamage, 'kind'> {
  kind: DamageKind | 'blocks'
}

export interface ContentChecked {
  /** The pages and Library items whose blocks a save would refuse, with each problem's path. */
  items: CheckedItem[]
  /** Everything found, those items among it. */
  findings: ContentFinding[]
}

const SECTIONS: Readonly<Partial<Record<DamagedType, 'pages' | 'media' | 'library'>>> = {
  page: 'pages',
  media: 'media',
  'library-item': 'library',
  'library-folder': 'library',
}

const keysIn = ({ item, sharing = [] }: ContentFinding) => [item, ...sharing].map(({ key }) => key)

/** Of these, what a person may be told of: items they may open, in Main or a workspace of theirs. */
async function toldOf(
  db: Db,
  person: Principal | undefined,
  all: readonly ContentFinding[],
): Promise<ContentFinding[]> {
  if (!person || all.length === 0) return [...all]
  const theirs = new Map(
    (await new WorkspaceRepository(db).all()).flatMap((workspace) =>
      isWorkspaceMember(workspace, person.id, person.groupKeys)
        ? [[workspace.key, workspace.id] as const]
        : [],
    ),
  )
  const everything = opensEverything(person)
  const sectioned = all.filter(({ item, workspace }) => {
    if (workspace && !theirs.has(workspace.key)) return false
    if (item.type === 'type') return everything
    if (item.type === 'workspace') return workspace !== null || everything
    const section = SECTIONS[item.type]
    return section !== undefined && hasSection(person, section)
  })
  const open = new Set<string>()
  const placeOf = (each: ContentFinding) =>
    each.workspace ? theirs.get(each.workspace.key) : undefined
  const ofItems = sectioned.filter(({ item }) => SECTIONS[item.type] !== undefined)
  for (const at of new Set(ofItems.map(placeOf))) {
    const nodes = await new NodeRepository(db, { workspace: at }).byKeys([
      ...new Set(ofItems.filter((each) => placeOf(each) === at).flatMap(keysIn)),
    ])
    const among = await reachOf(db, person, at).among(nodes)
    for (const node of nodes) if (among.has(node.id)) open.add(`${at}|${node.key}`)
  }
  return sectioned.filter(
    (each) =>
      SECTIONS[each.item.type] === undefined ||
      keysIn(each).every((key) => open.has(`${placeOf(each)}|${key}`)),
  )
}

/** Everything found of a site, whoever may be told. */
export async function damageOf(
  db: Db,
  config: Pick<CromboloConfig, 'mediaStore' | 'mediaDir' | 'liveSite'>,
): Promise<ContentChecked> {
  const files = new MediaFileStore(await mediaStoreFor(config))
  const damage = await storedDamage(db, {
    holdsFile: (address) => files.holds(address),
    membersElsewhere: Boolean(config.liveSite),
  })
  const items = (await storedBlockProblems(db)).map(
    ({ kind, key, name, errors }): CheckedItem => ({
      kind,
      key,
      name,
      problems: errors.map((e) => ({
        property: e.alias,
        culture: e.culture,
        path: validationPath(e),
        messages: e.messages,
      })),
    }),
  )
  const blocks = items.map(
    ({ kind, key, name, problems }): ContentFinding => ({
      kind: 'blocks',
      item: { type: kind === 'element' ? 'library-item' : 'page', key, name },
      culture: null,
      workspace: null,
      problem: `Its next save would be refused: ${problems.map((p) => `${p.path}: ${p.messages.join(' ')}`).join('; ')}`,
      todo: 'Put its blocks right and save it.',
      repair: null,
    }),
  )
  return { items, findings: [...damage, ...blocks] }
}

export const checkContent = (asked: ContentAsked): Promise<ContentChecked> =>
  asked.withSite(async ({ db, config }) => {
    const { items, findings } = await damageOf(db, config)
    const told = await toldOf(db, asked.person, findings)
    const keys = new Set(told.flatMap(({ kind, item }) => (kind === 'blocks' ? [item.key] : [])))
    return { items: items.filter(({ key }) => keys.has(key)), findings: told }
  })

export interface RepairAsked {
  repair: Repair
  dryRun?: boolean
  /** The operator has taken a backup themselves. */
  backupTaken?: boolean
  /** What was shown: refused where it would change anything else by now. */
  shown?: readonly string[]
}

export interface ContentRepaired {
  repair: Repair
  changes: RepairChange[]
  /** The backup taken first: its file, or null where the operator's own or none was. */
  backup: string | null
  changed: boolean
}

async function backedUp(config: CromboloConfig, asked: ContentAsked, backupTaken?: boolean) {
  let taken: BackupResult
  try {
    taken = await backupBefore(config, { reason: 'content-repair', backupTaken })
  } catch (error) {
    if (!(error instanceof BackupRequiredError)) throw error
    throw new CommandRefusal(
      'refused',
      `No backup could be taken first, so nothing was repaired.${error.detail ? ` ${error.detail}` : ''}`,
      asked.hosted
        ? 'Whoever runs the site can repair it in its folder, with --backup-taken once they have a backup.'
        : 'Pass --backup-taken once you have a backup.',
    )
  }
  if (taken.kind === 'none')
    throw new CommandRefusal('refused', 'No backup could be taken first, so nothing was repaired.')
  return taken.path ?? null
}

/** Writes a repair's changes, or says with `dryRun` what they would be. */
export const repairContent = (asked: ContentAsked, input: RepairAsked): Promise<ContentRepaired> =>
  asked.withSite(async ({ db, config }) => {
    if (asked.person && !asked.person.isAdmin)
      throw new CommandRefusal('refused', 'Only an administrator may repair what is stored.')
    const { repair } = input
    const { changes } = await planRepair(db, repair)
    if (input.dryRun || changes.length === 0)
      return { repair, changes, backup: null, changed: false }
    const shown = input.shown && new Set(input.shown)
    const asShown = (now: readonly RepairChange[]) => {
      if (shown && now.some(({ item }) => !shown.has(item.key)))
        throw new CommandRefusal(
          'refused',
          'More is damaged than was shown. Nothing was repaired.',
          'Run it again to see what it would change now.',
        )
    }
    asShown(changes)
    const backup = await backedUp(config, asked, input.backupTaken)
    const done = await db.locks.withLock(Locks.MediaTree, () =>
      db.locks.withLock(Locks.ContentTree, () =>
        db.transaction(async (tx) => {
          const plan = await planRepair(tx, repair)
          asShown(plan.changes)
          await writeRepair(tx, plan)
          await queueForSearch(tx, plan.writes.keys())
          await appendCacheInstructions(
            tx,
            'content',
            plan.changes.map(({ item }) =>
              item.type === 'media' ? { media: [item.key] } : { key: item.key },
            ),
          )
          return plan.changes
        }),
      ),
    )
    return { repair, changes: done, backup, changed: done.length > 0 }
  })
